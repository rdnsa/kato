/** Outgoing e-mail through Resend. */
import type { Env } from "../config/env";
import { unavailable } from "../domain/errors";
import { base64 } from "./crypto";

export interface OutgoingEmail {
  to: string[];
  subject: string;
  html: string;
  attachments: { filename: string; content: Uint8Array }[];
  idempotencyKey: string;
}

export async function sendEmail(env: Env, email: OutgoingEmail) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) throw unavailable("email", "RESEND_API_KEY / MAIL_FROM are not set");
  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        "content-type": "application/json",
        // Resend keeps the key for 24 hours, so a retried job does not mail the recap twice.
        "Idempotency-Key": email.idempotencyKey,
      },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: email.to,
        subject: email.subject,
        html: email.html,
        attachments: email.attachments.map((a) => ({ filename: a.filename, content: base64(a.content) })),
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw unavailable("email", String(e));
  }
  if (!response.ok) throw unavailable("email", `HTTP ${response.status}: ${await response.text().catch(() => "")}`);
}
