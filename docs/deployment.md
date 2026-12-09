# Deployment

Production is one small VPS running `deploy/docker-compose.yml`, reachable only through a Cloudflare Tunnel, plus a Cloudflare Worker that serves the web app on your domain. All Cloudflare parts fit in the free plan.

The examples use `kato.example.ac.id` for the app and `origin.kato.example.ac.id` for the API origin. Replace both with your own.

## What you need

- A VPS with Ubuntu 24.04 and at least 2 GB RAM. An Oracle Cloud Always Free Ampere A1 (arm64) works, and so does any amd64 machine.
- A domain whose DNS is on Cloudflare.
- A [Resend](https://resend.com) account to send the monthly recap e-mail.
- One or more Gemini API keys from Google AI Studio.
- A phone with a WhatsApp number used only for KATO. It sends tasks to staff and escalations to supervisors.
- This repository on GitHub, so CI can publish the API image.

## 1. Publish the API image

Push to `main`. CI builds `ghcr.io/<owner>/kato-api` for amd64 and arm64 and tags it `latest` and with the commit SHA. A `v1.2.3` tag also publishes `1.2.3`.

If the GHCR package is private, log in on the VPS once: `docker login ghcr.io -u <github-user>` with a token that has `read:packages`.

## 2. Cloudflare Tunnel

1. Zero Trust → Networks → Tunnels → **Create a tunnel** → Cloudflared. Copy the token: it becomes `CLOUDFLARE_TUNNEL_TOKEN`.
2. Add a public hostname: `origin.kato.example.ac.id`, service `HTTP`, URL `api:8080`.

## 3. Cloudflare Access for the origin

The origin hostname must accept only the Worker.

1. Zero Trust → Access → Service credentials → **Service Tokens** → Create. Save the client ID and secret.
2. Access → Applications → **Self-hosted**, domain `origin.kato.example.ac.id`. Add a policy with action **Service Auth** that includes that service token. Add no other policy.

## 4. The VPS

```sh
git clone <this repository> kato && cd kato
sudo deploy/bootstrap.sh
```

The first run installs Docker, creates `/opt/kato/.env` with generated internal secrets, and lists what is still missing. Fill these in `/opt/kato/.env`:

| Variable | Value |
|---|---|
| `PUBLIC_BASE_URL` | `https://kato.example.ac.id` (the Worker domain, used in WhatsApp links and QR codes) |
| `KATO_API_IMAGE` | `ghcr.io/<owner>/kato-api:<version>` |
| `GEMINI_API_KEYS` | Comma-separated keys in fallback order |
| `RESEND_API_KEY`, `MAIL_FROM` | See step 6 |
| `SUPERVISOR_SIGNUP_CODE` | A one-off code for creating the first supervisor accounts |
| `CLOUDFLARE_TUNNEL_TOKEN` | From step 2 |

Run `sudo deploy/bootstrap.sh` again. It pulls the images and starts everything. Check with `docker compose -f /opt/kato/docker-compose.yml ps`. The tunnel should show as Healthy in Zero Trust.

`APP_SECRET` signs every staff task link. Changing it later invalidates links already sent.

## 5. The Worker

In `frontend/wrangler.jsonc`:

- set `vars.API_ORIGIN` to `https://origin.kato.example.ac.id`;
- add your app domain: `"routes": [{ "pattern": "kato.example.ac.id", "custom_domain": true }]`.

Then, from `frontend/`:

```sh
npx wrangler login
npx wrangler secret put CF_ACCESS_CLIENT_ID      # from step 3
npx wrangler secret put CF_ACCESS_CLIENT_SECRET  # from step 3
npm run deploy
```

Later releases deploy from CI on `v*` tags when the repository has `CLOUDFLARE_API_TOKEN` (Workers edit permission) and `CLOUDFLARE_ACCOUNT_ID` secrets.

Check: `https://kato.example.ac.id/api/ready` returns `ready`.

## 6. Resend

1. Resend → Domains → add `kato.example.ac.id` (or a subdomain) and create the DNS records it shows in Cloudflare.
2. Create an API key with sending access and put it in `RESEND_API_KEY`.
3. Set `MAIL_FROM`, for example `KATO <laporan@kato.example.ac.id>`, on the verified domain.
4. `docker compose up -d` in `/opt/kato` to apply.

## 7. First supervisor and WhatsApp

1. Open `https://kato.example.ac.id/admin/register` and create the supervisor accounts with the signup code. Then empty `SUPERVISOR_SIGNUP_CODE` and run `docker compose up -d` to close registration.
2. Log in → **Manajemen → Pengaturan → Hubungkan WhatsApp**. On the KATO phone open WhatsApp → Linked devices → Link a device, and scan the QR on screen. The status turns to *Terhubung*.
3. Load the campus data from the repository checkout:

   ```sh
   compose="docker compose -f /opt/kato/docker-compose.yml"
   $compose exec -T postgres psql -U kato -d kato -v ON_ERROR_STOP=1 < deploy/seed/campus.sql
   cp deploy/seed/staff.example.sql deploy/seed/staff.sql   # fill in the WhatsApp numbers
   $compose exec -T postgres psql -U kato -d kato -v ON_ERROR_STOP=1 < deploy/seed/staff.sql
   ```

   `campus.sql` creates the 8 areas and 46 toilets, `staff.sql` the 10 cleaning staff and their areas (several may share one number while testing). Both are safe to re-run. `staff.sql` is git-ignored because it holds phone numbers. Later changes go through **Manajemen** in the app.
4. In **Toilet & QR**, rename the `WC 1`/`WC 2` labels to where each toilet actually is if that helps staff, then **Cetak semua** prints one A5 sticker per toilet.

Keep the KATO phone charged and online now and then. WhatsApp drops linked devices when the phone stays offline for about two weeks, and while WhatsApp is disconnected, new tasks wait in the queue instead of reaching staff.

## Operations

- **Update:** in `/opt/kato`, set the new `KATO_API_IMAGE` tag, then `docker compose pull && docker compose up -d`. Migrations run at startup.
- **Logs:** `docker compose logs -f api` (JSON lines).
- **Health:** `/api/health` checks the process; `/api/ready` also checks Postgres and Redis.
- **Backups:** the `postgres` and `photos` volumes hold everything worth keeping. A nightly cron is enough:

  ```sh
  docker compose -f /opt/kato/docker-compose.yml exec -T postgres pg_dump -U kato kato | gzip > /var/backups/kato-$(date +%F).sql.gz
  ```

  Copy the photos with `docker run --rm -v kato_photos:/data -v /var/backups:/out alpine tar czf /out/kato-photos-$(date +%F).tgz -C /data .` and keep both off the VPS.
- **Gemini keys:** add or reorder keys in `GEMINI_API_KEYS` and restart the api. A key that is rate limited is skipped until it cools down.
