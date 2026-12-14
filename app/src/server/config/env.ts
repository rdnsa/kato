/** Bindings and settings. Secrets are set with `wrangler secret put`, plain values in wrangler.jsonc `vars`. */
export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  PHOTOS: R2Bucket;
  /** Origin of the web app without trailing slash, used in Telegram links and QR codes. */
  PUBLIC_BASE_URL: string;
  /** Secret, at least 32 random characters; signs task links and hashes device ids. */
  APP_SECRET: string;
  /** Secret, comma-separated in fallback order: key 2 is used only while key 1 is rate limited. */
  GEMINI_API_KEYS?: string;
  GEMINI_MODEL?: string;
  /** Empty or unset disables supervisor self-registration. */
  SUPERVISOR_SIGNUP_CODE?: string;
  TELEGRAM_BOT_TOKEN?: string;
  /** Without the @; builds the personal t.me links. */
  TELEGRAM_BOT_USERNAME: string;
  /** Telegram sends it back in a header with every webhook call. */
  TELEGRAM_WEBHOOK_SECRET?: string;
  RESEND_API_KEY?: string;
  /** Verified sender such as `KATO <laporan@kato.example.id>`. */
  MAIL_FROM?: string;
}
