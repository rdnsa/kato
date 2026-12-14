import type { Sql } from "./sql";

export type Job =
  | { kind: "validate_ticket"; ticket_id: string }
  | { kind: "notify_assignment"; assignment_id: string }
  | { kind: "expire_assignment"; assignment_id: string }
  | { kind: "notify_escalation"; ticket_id: string }
  | { kind: "send_accepted_message"; assignment_id: string }
  | { kind: "send_monthly_report"; year: number; month: number; supervisor_id?: string };

export interface ScheduledJob {
  job: Job;
  run_at: string;
  /** Enqueueing a second job with the same key is a no-op. */
  dedupe_key?: string;
  max_attempts?: number;
}

/** Also used inside the atomic ticket commit, so jobs are enqueued together with the change that needs them. */
export const jobStatement = (d1: D1Database, j: ScheduledJob) =>
  d1
    .prepare(
      `INSERT INTO jobs (kind, payload, run_at, max_attempts, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (dedupe_key) DO NOTHING`,
    )
    .bind(j.job.kind, JSON.stringify(j.job), j.run_at, j.max_attempts ?? 8, j.dedupe_key ?? null, new Date().toISOString());

export class JobQueue {
  constructor(private readonly sql: Sql) {}

  async enqueue(j: ScheduledJob) {
    await jobStatement(this.sql.d1, j).run();
  }

  /** Leases the oldest due job for two minutes (longer than any job's timeouts); an interrupted job reruns after that. */
  claim(now: string) {
    const lease = new Date(Date.parse(now) + 2 * 60_000).toISOString();
    return this.sql.first<{ id: number; payload: string; attempts: number; max_attempts: number }>(
      `UPDATE jobs SET attempts = attempts + 1, locked_until = ?
       WHERE id = (SELECT id FROM jobs WHERE completed_at IS NULL AND failed_at IS NULL AND run_at <= ?
                     AND (locked_until IS NULL OR locked_until < ?) ORDER BY run_at LIMIT 1)
       RETURNING id, payload, attempts, max_attempts`,
      lease,
      now,
      now,
    );
  }

  async complete(id: number, now: string) {
    await this.sql.run("UPDATE jobs SET completed_at = ?, locked_until = NULL, last_error = NULL WHERE id = ?", now, id);
  }

  async fail(id: number, attempt: number, maxAttempts: number, error: string, now: string) {
    const message = error.slice(0, 2000);
    if (attempt >= maxAttempts) {
      await this.sql.run("UPDATE jobs SET failed_at = ?, locked_until = NULL, last_error = ? WHERE id = ?", now, message, id);
    } else {
      const delayMs = Math.min(5 * 2 ** Math.min(attempt, 20), 30 * 60) * 1000;
      const runAt = new Date(Date.parse(now) + delayMs).toISOString();
      await this.sql.run("UPDATE jobs SET run_at = ?, locked_until = NULL, last_error = ? WHERE id = ?", runAt, message, id);
    }
  }

  /** Housekeeping: finished jobs after 45 days, expired sessions and rate-limit windows. */
  async prune(now: string) {
    const cutoff = new Date(Date.parse(now) - 45 * 86_400_000).toISOString();
    const d1 = this.sql.d1;
    await d1.batch([
      d1.prepare("DELETE FROM jobs WHERE coalesce(completed_at, failed_at) < ?").bind(cutoff),
      d1.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
      d1.prepare("DELETE FROM rate_limits WHERE reset_at <= ?").bind(now),
    ]);
  }
}
