/** The job runner behind the cron trigger and the post-write drain, plus the monthly report schedule. */
import type { Job } from "../infrastructure/database/jobs";
import type { AiValidation } from "./ai-validation";
import type { AppContext } from "./context";
import type { Dispatch } from "./dispatch";
import type { Recaps } from "./recap";
import { WIB_MS } from "./time";

export class Jobs {
  constructor(
    private readonly ctx: AppContext,
    private readonly validation: AiValidation,
    private readonly dispatch: Dispatch,
    private readonly recaps: Recaps,
  ) {}

  /** Enqueues last month's report once the configured day and hour (WIB) have passed; dedupe makes repeats harmless. */
  async scheduleDueReports() {
    const settings = await this.ctx.settings();
    const wib = new Date(this.ctx.clock() + WIB_MS);
    const sendAt = Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), settings.monthly_report_day, settings.monthly_report_hour);
    if (wib.getTime() < sendAt) return;
    const previous = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), 0));
    const [year, month] = [previous.getUTCFullYear(), previous.getUTCMonth() + 1];
    await this.ctx.db.jobs.enqueue({
      job: { kind: "send_monthly_report", year, month },
      run_at: this.ctx.now(),
      max_attempts: 12,
      dedupe_key: `monthly-report:${year}-${String(month).padStart(2, "0")}`,
    });
  }

  run(job: Job, isLastAttempt: boolean): Promise<void> {
    switch (job.kind) {
      case "validate_ticket":
        return this.validation.validateTicket(job.ticket_id, isLastAttempt);
      case "notify_assignment":
        return this.dispatch.notifyAssignment(job.assignment_id, isLastAttempt);
      case "expire_assignment":
        return this.dispatch.expireAssignment(job.assignment_id);
      case "notify_escalation":
        return this.dispatch.notifyEscalation(job.ticket_id);
      case "send_accepted_message":
        return this.dispatch.sendAcceptedMessage(job.assignment_id);
      case "send_monthly_report":
        return this.recaps.sendMonthlyReport(job.year, job.month, job.supervisor_id);
    }
  }

  /** Runs due jobs one by one until none is left, `maxJobs` ran, or the time budget is spent. */
  async drain(maxJobs: number, budgetMs: number) {
    const stopAt = this.ctx.clock() + budgetMs;
    for (let ran = 0; ran < maxJobs && this.ctx.clock() < stopAt; ran++) {
      const claimed = await this.ctx.db.jobs.claim(this.ctx.now());
      if (!claimed) return;
      try {
        await this.run(JSON.parse(claimed.payload) as Job, claimed.attempts >= claimed.max_attempts);
        await this.ctx.db.jobs.complete(claimed.id, this.ctx.now());
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        console.error(`job ${claimed.id} attempt ${claimed.attempts}/${claimed.max_attempts} failed: ${message}`);
        await this.ctx.db.jobs.fail(claimed.id, claimed.attempts, claimed.max_attempts, message, this.ctx.now());
      }
    }
  }
}
