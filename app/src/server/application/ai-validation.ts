/** FR-04/FR-05: Gemini sorts a new report into rejected, duplicate or valid, and valid ones go to a PIC. */
import type { Staff } from "../domain/people";
import { type Toilet, toiletLocation } from "../domain/places";
import { tickets } from "../domain/ticket";
import { newCommit, type TicketCommit } from "../infrastructure/database/tickets";
import { analyzeReport } from "../infrastructure/gemini";
import type { AppContext } from "./context";

export class AiValidation {
  constructor(private readonly ctx: AppContext) {}

  async validateTicket(ticketId: string, isLastAttempt: boolean) {
    const { db } = this.ctx;
    const ticket = await db.tickets.get(ticketId);
    if (ticket?.status !== "validating") return;
    const toilet = await this.ctx.findToilet(ticket.toilet_id);
    const candidates = await db.tickets.activeAtToilet(toilet.id, ticket.id, ticket.created_at);
    const photoJpeg = await this.ctx.photoBytes(ticket.report_photo_id);
    const commit = newCommit(ticket);

    let verdict;
    try {
      verdict = await analyzeReport(this.ctx.env, {
        location: toiletLocation(toilet),
        description: ticket.description,
        photoJpeg,
        activeReports: candidates.map((c) => ({ number: c.number, description: c.description, categories: c.issue_categories, created_at: c.created_at })),
      });
    } catch (e) {
      if (!isLastAttempt) throw e;
      console.warn(`AI validation of ${ticket.number} exhausted retries, accepting without AI: ${String(e)}`);
      verdict = { relevant: true, reason: "", duplicate_of: null, categories: ticket.issue_categories, task_suggestion: "" };
    }

    const now = this.ctx.now();
    const parent = verdict.duplicate_of ? candidates.find((c) => c.number === verdict.duplicate_of) : undefined;
    if (!verdict.relevant) {
      commit.events.push(tickets.reject(ticket, verdict.reason, now));
    } else if (parent) {
      commit.events.push(tickets.markDuplicate(ticket, parent.id, now));
    } else {
      commit.events.push(tickets.recordValidation(ticket, verdict.categories, verdict.task_suggestion, now));
      await this.routeToPic(commit, toilet);
    }
    await db.tickets.commit(commit);
    console.log(`report ${ticket.number} validated: ${ticket.status}`);
  }

  /** BR-15: the least-loaded reachable PIC of the toilet's area, else of any area; escalation only when nobody is on Telegram. */
  private async routeToPic(commit: TicketCommit, toilet: Toilet) {
    const ticket = commit.ticket;
    const now = this.ctx.now();
    let staff = await this.ctx.db.people.reachableStaffForArea(toilet.area_id);
    if (!staff.length) staff = (await this.ctx.db.people.staffList()).filter((s) => s.is_active && s.telegram_chat_id);
    if (!staff.length) {
      commit.events.push(tickets.escalate(ticket, "no_active_pic", now));
      commit.jobs.push({ job: { kind: "notify_escalation", ticket_id: ticket.id }, run_at: now });
      return;
    }
    const loads = await this.ctx.db.tickets.openAssignmentCounts(staff.map((s) => s.id));
    const load = (s: Staff) => loads.get(s.id) ?? 0;
    const pic = staff.reduce((best, s) =>
      load(s) < load(best) || (load(s) === load(best) && s.created_at < best.created_at) ? s : best,
    );
    const [assignment, assigned] = tickets.assign(ticket, pic.id, null, null, now);
    commit.events.push(assigned);
    commit.assignments.push(assignment);
    commit.jobs.push({ job: { kind: "notify_assignment", assignment_id: assignment.id }, run_at: now });
  }
}
