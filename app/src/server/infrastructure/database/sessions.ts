/** Supervisor sessions and the fixed-window rate limits. */
import type { Sql } from "./sql";

export class Sessions {
  constructor(private readonly sql: Sql) {}

  async create(tokenHash: string, supervisorId: string, expiresAt: string) {
    await this.sql.run("INSERT INTO sessions (token_hash, supervisor_id, expires_at) VALUES (?, ?, ?)", tokenHash, supervisorId, expiresAt);
  }

  /** Resolves and slides the idle timeout in one statement (BR-05). */
  async touch(tokenHash: string, now: string, expiresAt: string) {
    const row = await this.sql.first<{ supervisor_id: string }>(
      "UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at > ? RETURNING supervisor_id",
      expiresAt,
      tokenHash,
      now,
    );
    return row?.supervisor_id ?? null;
  }

  async delete(tokenHash: string) {
    await this.sql.run("DELETE FROM sessions WHERE token_hash = ?", tokenHash);
  }

  /** Fixed window: the first hit opens the window; returns the count inside it and when it resets. */
  async hitRateLimit(key: string, now: string, resetAt: string) {
    return (await this.sql.first<{ count: number; reset_at: string }>(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END,
         reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END
       RETURNING count, reset_at`,
      key,
      resetAt,
      now,
      now,
    ))!;
  }
}
