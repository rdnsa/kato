/** Telegram dispatch (FR-06..FR-09, BR-17, BR-18): notify the PIC, expire, escalate, accept, decline, reassign. */
import { AppError, invalid } from "../domain/errors";
import { ESCALATION_LABELS, ISSUE_CATEGORIES } from "../domain/labels";
import type { Staff } from "../domain/people";
import { toiletLocation } from "../domain/places";
import { type Assignment, type IssueCategory, type Ticket, tickets } from "../domain/ticket";
import { signTaskLink } from "../infrastructure/crypto";
import type { PromptOption } from "../infrastructure/database/prompts";
import { newCommit } from "../infrastructure/database/tickets";
import type { AppContext } from "./context";

export const ACCEPT_OPTION = "✅ Saya Kerjakan";
export const DECLINE_OPTION = "❌ Tidak Bisa";
/** Keeps the button list on one phone screen; the dashboard offers everyone. */
const MAX_REASSIGN_OPTIONS = 12;

/** Replaces `{name}` placeholders; unknown ones stay so typos remain visible. */
export const render = (template: string, values: Record<string, string>) =>
  Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, value), template);

const issuesLabel = (categories: IssueCategory[]) => (categories.length ? categories.map((c) => ISSUE_CATEGORIES[c]).join(", ") : "-");

/** Button text for a staff member, disambiguated by phone suffix when names repeat. */
export const staffOption = (name: string, phone: string, unique: boolean) =>
  [...(unique ? name : `${name} (…${phone.slice(-4)})`)].slice(0, 100).join("");

export class Dispatch {
  constructor(private readonly ctx: AppContext) {}

  /** The ticket and assignment, or null when the assignment is no longer the current one. */
  private async loadCurrentAssignment(assignmentId: string): Promise<[Ticket, Assignment] | null> {
    const assignment = await this.ctx.db.tickets.assignment(assignmentId);
    if (!assignment) return null;
    const ticket = await this.ctx.findTicket(assignment.ticket_id);
    return ticket.current_assignment_id === assignment.id ? [ticket, assignment] : null;
  }

  private async taskLink(assignmentId: string) {
    return this.ctx.link(`/t/${await signTaskLink(this.ctx.env.APP_SECRET, assignmentId)}`);
  }

  async notifyAssignment(assignmentId: string, isLastAttempt: boolean) {
    const loaded = await this.loadCurrentAssignment(assignmentId);
    if (!loaded || loaded[1].status !== "pending") return;
    const [ticket, assignment] = loaded;
    const [staff, toilet, settings] = await Promise.all([this.ctx.findStaff(assignment.staff_id), this.ctx.findToilet(ticket.toilet_id), this.ctx.settings()]);
    const text = render(settings.templates.assignment, {
      ticket: ticket.number,
      location: toiletLocation(toilet),
      issues: issuesLabel(ticket.issue_categories),
      task: ticket.task_suggestion ?? "-",
      link: await this.taskLink(assignment.id),
      minutes: String(settings.response_timeout_minutes),
    });
    let messageId: number | null = null;
    try {
      if (staff.telegram_chat_id) messageId = await this.ctx.message(staff.telegram_chat_id, text, [ACCEPT_OPTION, DECLINE_OPTION]);
    } catch (e) {
      if (!isLastAttempt) throw e;
      console.warn(`task ${ticket.number} could not be delivered, escalating: ${String(e)}`);
    }
    if (!staff.telegram_chat_id || messageId === null) {
      const commit = newCommit(ticket);
      commit.events.push(tickets.undeliverable(ticket, assignment, this.ctx.now()));
      commit.assignments.push(assignment);
      commit.jobs.push({ job: { kind: "notify_escalation", ticket_id: ticket.id }, run_at: this.ctx.now() });
      return this.ctx.db.tickets.commit(commit);
    }
    await this.ctx.db.prompts.insert({
      message_id: `${staff.telegram_chat_id}:${messageId}`,
      ticket_id: ticket.id,
      assignment_id: assignment.id,
      recipient: staff.telegram_chat_id,
      options: [
        { label: ACCEPT_OPTION, action: { type: "accept" } },
        { label: DECLINE_OPTION, action: { type: "decline" } },
      ],
      answered_at: null,
      created_at: this.ctx.now(),
    });

    const commit = newCommit(ticket);
    commit.events.push(tickets.recordNotified(ticket, assignment, this.ctx.now(), settings.response_timeout_minutes));
    commit.assignments.push(assignment);
    commit.jobs.push({ job: { kind: "expire_assignment", assignment_id: assignmentId }, run_at: assignment.deadline_at!, dedupe_key: `expire:${assignmentId}` });
    await this.ctx.db.tickets.commit(commit);
    console.log(`PIC ${staff.name} notified for ${ticket.number}`);
  }

  async expireAssignment(assignmentId: string) {
    const loaded = await this.loadCurrentAssignment(assignmentId);
    if (!loaded) return;
    const [ticket, assignment] = loaded;
    if (assignment.status !== "notified" || ticket.status !== "awaiting_acceptance") return;
    // deadline_not_reached (clock skew) propagates so the job retries later.
    const commit = newCommit(ticket);
    commit.events.push(...tickets.expire(ticket, assignment, this.ctx.now()));
    commit.assignments.push(assignment);
    commit.jobs.push({ job: { kind: "notify_escalation", ticket_id: ticket.id }, run_at: this.ctx.now() });
    await this.ctx.db.tickets.commit(commit);
    console.log(`assignment for ${ticket.number} expired, escalating`);
  }

  async notifyEscalation(ticketId: string) {
    const ticket = await this.ctx.db.tickets.get(ticketId);
    if (ticket?.status !== "escalated") return;
    const supervisors = (await this.ctx.db.people.supervisors()).filter((s) => s.telegram_chat_id);
    if (!supervisors.length) {
      console.warn(`escalation of ${ticket.number} has no supervisor on Telegram to notify`);
      return;
    }
    const [toilet, settings] = await Promise.all([this.ctx.findToilet(ticket.toilet_id), this.ctx.settings()]);
    const current = ticket.current_assignment_id ? await this.ctx.db.tickets.assignment(ticket.current_assignment_id) : null;
    const previous = current ? await this.ctx.db.people.staff(current.staff_id) : null;
    const candidates = await this.reassignmentCandidates(toilet.area_id, previous);
    const text = render(settings.templates.escalation, {
      ticket: ticket.number,
      location: toiletLocation(toilet),
      issues: issuesLabel(ticket.issue_categories),
      reason: ticket.escalation_reason ? ESCALATION_LABELS[ticket.escalation_reason] : "-",
      staff: previous?.name ?? "-",
      staff_phone: previous ? `(+${previous.whatsapp})` : "",
      link: this.ctx.link(`/admin/tiket/${ticket.id}`),
    });
    const labels = candidates.map((o) => o.label);
    let delivered = 0;
    let failure: unknown;
    for (const { telegram_chat_id: chatId } of supervisors) {
      try {
        const messageId = await this.ctx.message(chatId!, text, labels);
        if (messageId === null) continue;
        delivered++;
        await this.ctx.db.prompts.insert({
          message_id: `${chatId}:${messageId}`,
          ticket_id: ticket.id,
          assignment_id: null,
          recipient: chatId!,
          options: candidates,
          answered_at: null,
          created_at: this.ctx.now(),
        });
      } catch (e) {
        failure = e;
      }
    }
    // Telegram has no idempotency key: retry only when nobody got it, so one bad chat does not spam the others.
    if (!delivered && failure) throw failure;
    console.log(`supervisors notified of escalation ${ticket.number}`);
  }

  async sendAcceptedMessage(assignmentId: string) {
    const loaded = await this.loadCurrentAssignment(assignmentId);
    if (!loaded || loaded[1].status !== "accepted") return;
    const [ticket, assignment] = loaded;
    const [staff, toilet, settings] = await Promise.all([this.ctx.findStaff(assignment.staff_id), this.ctx.findToilet(ticket.toilet_id), this.ctx.settings()]);
    const text = render(settings.templates.accepted, {
      ticket: ticket.number,
      location: toiletLocation(toilet),
      task: ticket.task_suggestion ?? "-",
      link: await this.taskLink(assignment.id),
    });
    if (staff.telegram_chat_id) await this.ctx.message(staff.telegram_chat_id, text);
  }

  /** "Saya Kerjakan" from the Telegram button or the task page. */
  acceptAssignment(assignmentId: string) {
    return this.ctx.retrying(async () => {
      const loaded = await this.loadCurrentAssignment(assignmentId);
      if (!loaded) throw new AppError({ kind: "gone", message: "tugas sudah dialihkan" });
      const [ticket, assignment] = loaded;
      if (assignment.status === "accepted") return;
      const commit = newCommit(ticket);
      commit.events.push(tickets.accept(ticket, assignment, this.ctx.now()));
      commit.assignments.push(assignment);
      commit.jobs.push({ job: { kind: "send_accepted_message", assignment_id: assignmentId }, run_at: this.ctx.now() });
      await this.ctx.db.tickets.commit(commit);
    });
  }

  /** "Tidak Bisa": escalate right away instead of waiting for the deadline. */
  declineAssignment(assignmentId: string) {
    return this.ctx.retrying(async () => {
      const loaded = await this.loadCurrentAssignment(assignmentId);
      if (!loaded) throw new AppError({ kind: "gone", message: "tugas sudah dialihkan" });
      const [ticket, assignment] = loaded;
      const commit = newCommit(ticket);
      commit.events.push(...tickets.decline(ticket, assignment, this.ctx.now()));
      commit.assignments.push(assignment);
      commit.jobs.push({ job: { kind: "notify_escalation", ticket_id: ticket.id }, run_at: this.ctx.now() });
      await this.ctx.db.tickets.commit(commit);
    });
  }

  /** FR-08 / BR-18: hand the ticket to the same PIC again or to a substitute, with a fresh deadline. */
  async reassignTicket(ticketId: string, staffId: string, by: string) {
    const staff = await this.ctx.findStaff(staffId);
    if (!staff.is_active) throw invalid("staff_id", "petugas tidak aktif");
    if (!staff.telegram_chat_id) throw invalid("staff_id", "petugas belum terhubung ke Telegram");
    await this.ctx.retrying(async () => {
      const ticket = await this.ctx.findTicket(ticketId);
      const current = ticket.current_assignment_id ? await this.ctx.db.tickets.assignment(ticket.current_assignment_id) : null;
      const [assignment, assigned] = tickets.assign(ticket, staff.id, by, current, this.ctx.now());
      const commit = newCommit(ticket);
      commit.events.push(assigned);
      if (current) commit.assignments.push(current);
      commit.assignments.push(assignment);
      commit.jobs.push({ job: { kind: "notify_assignment", assignment_id: assignment.id }, run_at: this.ctx.now() });
      await this.ctx.db.tickets.commit(commit);
    });
  }

  /** The previous PIC first, then area staff, then everyone else who can be reached. */
  private async reassignmentCandidates(areaId: string, previous: Staff | null): Promise<PromptOption[]> {
    const rank = (s: Staff) => [previous?.id === s.id ? 0 : 1, s.area_ids.includes(areaId) ? 0 : 1] as const;
    const staff = (await this.ctx.db.people.staffList())
      .filter((s) => s.is_active && s.telegram_chat_id)
      .sort((a, b) => {
        const [ra, rb] = [rank(a), rank(b)];
        return ra[0] - rb[0] || ra[1] - rb[1] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      })
      .slice(0, MAX_REASSIGN_OPTIONS);
    return staff.map((s) => ({
      label: staffOption(s.name, s.whatsapp, staff.filter((o) => o.name === s.name).length === 1),
      action: { type: "reassign", staff_id: s.id },
    }));
  }
}
