/** Anonymous reporters (BR-04, BR-31): scan or pick a toilet, submit a report, follow its status. */
import type { components } from "../../shared/api-contract";
import { invalid, isFailure, notFound } from "../domain/errors";
import { locationLabel } from "../domain/places";
import { parseDescription, type Ticket, tickets } from "../domain/ticket";
import { fingerprint } from "../infrastructure/crypto";
import { json, type Row } from "../infrastructure/database/sql";
import { newCommit } from "../infrastructure/database/tickets";
import type { AppContext } from "./context";

type S = components["schemas"];

const HOUR_SECS = 3600;
/** Shared campus Wi-Fi puts many reporters behind one IP, so the IP cap is deliberately loose. */
const REPORTS_PER_IP_PER_HOUR = 60;

const receipt = (t: Ticket): S["ReportReceipt"] => ({ ticket_number: t.number, status: t.status });

export interface SubmitReport {
  /** Scanned sticker, or a toilet picked by hand from the public list. */
  qrToken?: string;
  toiletId?: string;
  description: string;
  photo: Uint8Array;
  deviceId: string;
  clientRequestId: string;
  clientIp: string | null;
}

export class Reports {
  constructor(private readonly ctx: AppContext) {}

  private async activeToiletById(id: string) {
    const toilet = /^[0-9a-f-]{36}$/i.test(id) ? await this.ctx.db.places.toilet(id.toLowerCase()) : null;
    if (!toilet?.is_active) throw notFound("toilet");
    return toilet;
  }

  private async activeToiletByQr(qrToken: string) {
    const toilet = await this.ctx.db.places.toiletByQr(qrToken);
    if (!toilet?.is_active) {
      console.warn("rejected scan of unknown or inactive QR code");
      throw notFound("toilet");
    }
    return toilet;
  }

  /** FR-01: resolve a scanned QR code. Unknown or deactivated codes are refused (BR-02). */
  async toiletForQr(qrToken: string): Promise<S["PublicToilet"]> {
    const [toilet, settings] = await Promise.all([this.activeToiletByQr(qrToken), this.ctx.settings()]);
    return { building: toilet.building, floor: toilet.floor, kind: toilet.kind, label: toilet.label, min_description_chars: settings.min_description_chars };
  }

  /** Active toilets for picking a location by hand; QR tokens stay private. */
  async publicToilets() {
    const [all, settings] = await Promise.all([this.ctx.db.places.toilets(), this.ctx.settings()]);
    return {
      min_description_chars: settings.min_description_chars,
      toilets: all.filter((t) => t.is_active).map(({ id, building, floor, kind, label }) => ({ id, building, floor, kind, label })),
    };
  }

  /** FR-02/FR-03: the ticket number comes back immediately; AI validation runs as a job. */
  async submitReport(input: SubmitReport): Promise<S["ReportReceipt"]> {
    const { db } = this.ctx;
    const existing = await db.tickets.byClientRequest(input.clientRequestId);
    if (existing) return receipt(existing);
    const toilet = input.toiletId ? await this.activeToiletById(input.toiletId) : await this.activeToiletByQr(input.qrToken ?? "");
    const settings = await this.ctx.settings();
    const description = parseDescription(input.description, settings.min_description_chars);
    const deviceId = input.deviceId.trim();
    if (deviceId.length < 8 || deviceId.length > 128) throw invalid("device_id", "identitas perangkat tidak valid");
    const deviceHash = await fingerprint(this.ctx.env.APP_SECRET, deviceId);
    await this.ctx.limit(`report:device:${deviceHash}`, settings.reports_per_device_per_hour, HOUR_SECS);
    if (input.clientIp) await this.ctx.limit(`report:ip:${input.clientIp}`, REPORTS_PER_IP_PER_HOUR, HOUR_SECS);

    const photo = await this.ctx.storePhoto(input.photo);
    const number = await db.tickets.nextNumber();
    const now = this.ctx.now();
    const [ticket, created] = tickets.submit(
      { number, toilet_id: toilet.id, description, report_photo_id: photo.id, device_hash: deviceHash, client_request_id: input.clientRequestId },
      now,
    );
    const commit = newCommit(ticket, true);
    commit.photos.push(photo);
    commit.events.push(created);
    // Few retries: after them the report is accepted without AI rather than left waiting.
    commit.jobs.push({ job: { kind: "validate_ticket", ticket_id: ticket.id }, run_at: now, max_attempts: 3 });
    try {
      await db.tickets.commit(commit);
      return receipt(ticket);
    } catch (e) {
      // Two retries of the same offline submission raced; the other one won.
      const winner = isFailure(e, "conflict") ? await db.tickets.byClientRequest(input.clientRequestId) : null;
      if (winner) return receipt(winner);
      throw e;
    }
  }

  /** The reporter's own device also gets the photo, description and task, since ticket numbers are guessable. */
  async publicTicketStatus(number: string, deviceId = ""): Promise<S["PublicTicketStatus"]> {
    const r = await this.ctx.db.readModels.publicStatusRow(number.trim().toUpperCase());
    if (!r) throw notFound("ticket");
    const own = await this.isReporter(r, deviceId);
    return {
      number: r.number as string,
      status: r.status as S["TicketStatus"],
      location: locationLabel(r.building as string, r.floor as number, r.kind as S["ToiletKind"], r.label as string),
      parent_number: (r.parent_number as string | null) ?? null,
      rejection_reason: (r.rejection_reason as string | null) ?? null,
      created_at: r.created_at as string,
      accepted_at: (r.accepted_at as string | null) ?? null,
      resolved_at: (r.resolved_at as string | null) ?? null,
      report: own
        ? {
            description: r.description as string,
            task_suggestion: (r.task_suggestion as string | null) || null,
            issue_categories: json<S["IssueCategory"][]>(r.issue_categories, []),
          }
        : null,
    };
  }

  /** The submitted photo, only for the device that sent it. */
  async reportPhoto(number: string, deviceId: string) {
    const r = await this.ctx.db.readModels.publicStatusRow(number.trim().toUpperCase());
    if (!r || !(await this.isReporter(r, deviceId))) throw notFound("photo");
    return this.ctx.photoBytes(r.report_photo_id as string);
  }

  private async isReporter(r: Row, deviceId: string) {
    const id = deviceId.trim();
    return id.length >= 8 && id.length <= 128 && (await fingerprint(this.ctx.env.APP_SECRET, id)) === r.device_hash;
  }
}
