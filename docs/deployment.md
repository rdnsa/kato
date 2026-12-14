# Deployment

Production is one Cloudflare Worker with a D1 database, an R2 bucket and a cron trigger. The free Workers plan covers it.

Current production:

| What | Value |
|---|---|
| Cloudflare account | rdnsa (`account_id` in `app/wrangler.jsonc`) |
| Worker | `kato`, at https://kato.yvrtz.workers.dev |
| D1 database | `kato-upi` |
| R2 bucket | `kato-upi-photos` |
| Cron | every minute |

All commands below run from `app/`.

## What you need

- A Cloudflare account. `npx wrangler login` once on your machine.
- One or more Gemini API keys from Google AI Studio.
- A Telegram bot (free, see step 6). Staff and supervisors need the Telegram app.
- For the monthly e-mail: a [Resend](https://resend.com) account.

## 1. Resources

Skip this on the current account; the resources exist.

```sh
npx wrangler d1 create kato-upi --location apac
npx wrangler r2 bucket create kato-upi-photos --location apac
```

Put the printed `database_id` and your `account_id` in `wrangler.jsonc`. The free plan allows 10 D1 databases per account; `npx wrangler d1 list` shows what is taking the slots.

## 2. Secrets

```sh
openssl rand -base64 48 | npx wrangler secret put APP_SECRET
npx wrangler secret put GEMINI_API_KEYS          # comma-separated, in fallback order
npx wrangler secret put SUPERVISOR_SIGNUP_CODE   # a one-off code for the first supervisor accounts
```

`APP_SECRET` signs every staff task link. Changing it later invalidates links already sent. The Telegram and Resend secrets come in steps 6 and 7.

Keep `"compatibility_flags": ["nodejs_compat"]` in `wrangler.jsonc`: the API is an Express app and runs on Cloudflare's Node compatibility layer ([ADR 9](decisions/0009-express-on-workers.md)).

Plain settings (`PUBLIC_BASE_URL`, `GEMINI_MODEL`, `TELEGRAM_BOT_USERNAME`) are `vars` in `wrangler.jsonc`. `PUBLIC_BASE_URL` goes into Telegram links and QR codes, so it must be the address people open.

## 3. Deploy

```sh
npm run deploy
```

This builds the web app, applies new D1 migrations and uploads the Worker. Check that `https://kato.yvrtz.workers.dev/api/ready` returns `ready`.

Later releases can deploy from CI on `v*` tags when the repository has `CLOUDFLARE_API_TOKEN` (Workers, D1 and R2 edit permissions) and `CLOUDFLARE_ACCOUNT_ID` secrets.

## 4. Campus data

```sh
npx wrangler d1 execute kato-upi --remote --file database/seeds/campus.sql
cp database/seeds/staff.example.sql database/seeds/staff.sql   # fill in the phone numbers
npx wrangler d1 execute kato-upi --remote --file database/seeds/staff.sql
```

`campus.sql` creates the 14 areas (one per building floor) and 46 toilets, `staff.sql` the 10 cleaning staff and their areas (several may share one number while testing). Both are safe to re-run. `staff.sql` is git-ignored because it holds phone numbers. Later changes go through **Manajemen** in the app.

## 5. First supervisor

1. Open `/admin/register` and create the supervisor accounts with the signup code.
2. Close registration: `npx wrangler secret delete SUPERVISOR_SIGNUP_CODE`. The register page then refuses new accounts.
3. In **Manajemen → Toilet & QR**, rename the `WC 1`/`WC 2` labels to where each toilet actually is if that helps staff, then **Cetak semua** prints one A5 sticker per toilet.

## 6. Telegram

1. In Telegram, message **@BotFather**, send `/newbot` and keep the token private. Put the bot's username (without `@`) in `TELEGRAM_BOT_USERNAME` in `wrangler.jsonc`.
2. Store the secrets. The webhook secret is any random string; keep both in `.dev.vars` too, the next step reads them.

   ```sh
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET   # openssl rand -hex 24
   ```

3. After deploying, tell Telegram where to send updates. Repeat this when the address, the token or the secret changes.

   ```sh
   (. ./.dev.vars; curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
     --data-urlencode "url=https://kato.yvrtz.workers.dev/api/v1/webhooks/telegram" \
     --data-urlencode "secret_token=$TELEGRAM_WEBHOOK_SECRET" \
     --data-urlencode 'allowed_updates=["message","callback_query"]')
   ```

4. Each supervisor: **Manajemen → Pengaturan → Hubungkan Telegram**, then Start.
5. Each staff member: **Manajemen → Petugas → Salin link**, send them the link, they press Start. Links are personal.

Staff who are not connected are skipped. When nobody in an area is connected, the ticket escalates to the supervisor and shows on the dashboard. `getWebhookInfo` on the same API shows delivery errors.

## 7. Monthly e-mail

1. Resend → Domains → add a domain you control and create the DNS records it shows.
2. `npx wrangler secret put RESEND_API_KEY` with a key that can send.
3. `npx wrangler secret put MAIL_FROM`, for example `KATO <laporan@kato.example.ac.id>`, on the verified domain.

The recap for the previous month goes to every supervisor, each in a separate e-mail, on the day and hour set in **Pengaturan** (WIB).

## 8. Own domain (optional)

Add `"routes": [{ "pattern": "kato.example.ac.id", "custom_domain": true }]` to `wrangler.jsonc` (the domain's DNS must be on Cloudflare), set `PUBLIC_BASE_URL` to `https://kato.example.ac.id` and deploy again. QR stickers printed earlier point at the old address, so print them again after the switch.

## Operations

- **Logs:** `npx wrangler tail`, or Workers → kato → Logs in the dashboard.
- **Health:** `/api/health` answers without touching anything; `/api/ready` also queries D1.
- **Jobs:** `npx wrangler d1 execute kato-upi --remote --command "SELECT id, kind, attempts, last_error FROM jobs WHERE completed_at IS NULL"` lists pending and failing work.
- **Backups:** D1 Time Travel restores the database to any minute of the last 7 days on the free plan (`npx wrangler d1 time-travel restore kato-upi --timestamp=<ISO time>`). For a copy off Cloudflare, `npx wrangler d1 export kato-upi --remote --output kato-$(date +%F).sql`. Photos stay in R2.
- **Gemini keys:** `npx wrangler secret put GEMINI_API_KEYS` with the new list. A key that is rate limited is skipped until it cools down.
- **Limits:** the free plan gives each request 10 ms of CPU. If logins start failing with error 1102, upgrade the account to Workers Paid (US$5 a month).
