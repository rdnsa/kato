/** The staff task link (BR-07, FR-10, FR-11): view, accept and complete with a proof photo. */
import type { components } from "../../shared/api-contract";
import { AppError, invalid, notFound, ruleError } from "../domain/errors";
import { type Assignment, type Ticket, tickets } from "../domain/ticket";
import { sha256Hex, verifyTaskLink } from "../infrastructure/crypto";
import { newCommit } from "../infrastructure/database/tickets";
import { checkJpeg } from "../infrastructure/jpeg";
import type { AppContext } from "./context";
import type { Dispatch } from "./dispatch";

type S = components["schemas"];

export class Tasks {
  constructor(
    private readonly ctx: AppContext,
    private readonly dispatch: Dispatch,
  ) {}

  private async taskContext(token: string): Promise<[Ticket, Assignment]> {
    const assignmentId = await verifyTaskLink(this.ctx.env.APP_SECRET, token);
    const assignment = assignmentId && (await this.ctx.db.tickets.assignment(assignmentId));
    if (!assignment) throw notFound("task");
    const ticket = await this.ctx.findTicket(assignment.ticket_id);
    const valid = ticket.current_assignment_id === assignment.id && !["expired", "declined", "superseded"].includes(assignment.status);
    if (!valid) throw new AppError({ kind: "gone", message: "tautan tugas sudah tidak berlaku" });
    return [ticket, assignment];
  }

  private async taskView(ticket: Ticket, a: Assignment): Promise<S["TaskView"]> {
    const [toilet, staff] = await Promise.all([this.ctx.findToilet(ticket.toilet_id), this.ctx.findStaff(a.staff_id)]);
    return {
      ticket_number: ticket.number,
      status: ticket.status,
      building: toilet.building,
      floor: toilet.floor,
      toilet_kind: toilet.kind,
      toilet_label: toilet.label,
      description: ticket.description,
      issue_categories: ticket.issue_categories,
      task_suggestion: ticket.task_suggestion,
      staff_name: staff.name,
      deadline_at: a.deadline_at,
      accepted_at: a.accepted_at,
      resolved_at: ticket.resolved_at,
      can_accept: a.status === "notified" && (!a.deadline_at || this.ctx.clock() <= Date.parse(a.deadline_at)),
      can_complete: a.status === "accepted" && ticket.status === "in_progress",
    };
  }

  async task(token: string) {
    return this.taskView(...(await this.taskContext(token)));
  }

  async acceptTask(token: string) {
    const assignmentId = await verifyTaskLink(this.ctx.env.APP_SECRET, token);
    if (!assignmentId) throw notFound("task");
    await this.dispatch.acceptAssignment(assignmentId);
    return this.task(token);
  }

  /** The reporter's photo, so the PIC sees what was reported. */
  async taskReportPhoto(token: string) {
    const [ticket] = await this.taskContext(token);
    return this.ctx.photoBytes(ticket.report_photo_id);
  }

  /** "Selesai": store the proof photo and close the ticket. Retrying after success is a no-op. */
  async completeTask(token: string, upload: Uint8Array) {
    const [ticket, assignment] = await this.taskContext(token);
    if (assignment.status === "completed") return this.taskView(ticket, assignment);
    if (ticket.status !== "in_progress" || assignment.status !== "accepted") throw ruleError("assignment_closed");

    checkJpeg(upload);
    if (await this.ctx.db.tickets.photoHashExists(await sha256Hex(upload))) {
      const reason = "Foto identik dengan foto yang sudah pernah dikirim";
      const commit = newCommit(ticket);
      commit.events.push(tickets.proofRejected(ticket, assignment.staff_id, reason, this.ctx.now()));
      await this.ctx.db.tickets.commit(commit);
      throw invalid("photo", reason);
    }
    const photo = await this.ctx.storePhoto(upload);
    const commit = newCommit(ticket);
    commit.photos.push(photo);
    commit.events.push(tickets.resolve(ticket, assignment, photo.id, this.ctx.now()));
    commit.assignments.push(assignment);
    await this.ctx.db.tickets.commit(commit);
    return this.taskView(ticket, assignment);
  }
}
