/**
 * KATO use cases, split by actor: reporter, AI validation, Telegram dispatch, staff task link,
 * supervisor auth, dashboard and master data, recaps. Port of the former Rust application layer.
 */
import type { components } from "../shared/api-contract";
import {
  constantTimeEqualText,
  DUMMY_PASSWORD_HASH,
  fingerprint,
  hashPassword,
  randomToken,
  sha256Hex,
  signTaskLink,
  signTelegramLink,
  type TelegramOwner,
  verifyPassword,
  verifyTaskLink,
  verifyTelegramLink,
} from "./crypto";
import {
  type Db,
  type Job,
  type Photo,
  type PromptOption,
  type Staff,
  type Supervisor,
  type TicketCommit,
  type Toilet,
  type Prompt,
  newCommit,
} from "./db";
import {
  AppError,
  type Assignment,
  ESCALATION_LABELS,
  ISSUE_CATEGORIES,
  type IssueCategory,
  isFailure,
  invalid,
  locationLabel,
  notFound,
  type OperationalSettings,
  parseDescription,
  parseEmail,
  parsePhone,
  requiredText,
  ruleError,
  STATUS_LABELS,
  type Ticket,
  tickets,
  validateAreaIds,
  validatePassword,
  validateSettings,
  validateToilet,
} from "./domain";
import type { Env } from "./env";
import { analyzeReport, sendEmail, SHARE_PHONE_LABEL, Telegram, type TelegramUpdate } from "./integrations";
import { checkJpeg } from "./jpeg";
import { type Cell, workbook } from "./xlsx";

type S = components["schemas"];

export const WIB_MS = 7 * 3600_000;
const DAY_MS = 86_400_000;
const HOUR_SECS = 3600;
/** Shared campus Wi-Fi puts many reporters behind one IP, so the IP cap is deliberately loose. */
const REPORTS_PER_IP_PER_HOUR = 60;
const LOGIN_WINDOW_SECS = 15 * 60;
const LOGIN_ATTEMPTS_PER_EMAIL = 10;
const LOGIN_ATTEMPTS_PER_IP = 30;
/** BR-05: supervisors are signed out after 30 idle minutes. */
const SESSION_IDLE_MS = 30 * 60_000;
const CONFLICT_RETRIES = 3;
const MAX_PAGE_SIZE = 100;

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

const toiletLocation = (t: Pick<Toilet, "building" | "floor" | "kind" | "label">) => locationLabel(t.building, t.floor, t.kind, t.label);

export type RecapPeriod = S["RecapPeriod"];
export const RECAP_FILE_KEYS: Record<RecapPeriod, string> = { day: "harian", week: "mingguan", month: "bulanan" };

/** A calendar date `YYYY-MM-DD`, checked for existence (no 31 February). */
export function parseDate(field: string, value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
    throw invalid(field, "tanggal tidak valid");
  }
  return value;
}

const wibMidnight = (date: string) => Date.parse(`${date}T00:00:00Z`) - WIB_MS;

/** `[from, to)` in WIB as ISO UTC strings. Weeks start on Monday. */
export function periodRange(period: RecapPeriod, date: string): [string, string] {
  const day = Date.parse(`${date}T00:00:00Z`);
  const d = new Date(day);
  let [start, end] = [day, day + DAY_MS];
  if (period === "week") {
    start = day - ((d.getUTCDay() + 6) % 7) * DAY_MS;
    end = start + 7 * DAY_MS;
  } else if (period === "month") {
    start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }
  return [new Date(start - WIB_MS).toISOString(), new Date(end - WIB_MS).toISOString()];
}

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

/** `dd/mm/yyyy` of an instant in WIB. */
const wibDate = (ms: number) => {
  const iso = new Date(ms + WIB_MS).toISOString();
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
};

const round1 = (v: number | null | undefined): Cell => (v == null ? null : Math.round(v * 10) / 10);

export function recapWorkbook(recap: S["Recap"]) {
  const t = recap.totals;
  const period = `${wibDate(Date.parse(recap.from))} – ${wibDate(Date.parse(recap.to) - 1)}`;
  return workbook([
    {
      name: "Ringkasan",
      headers: ["Keterangan", "Nilai"],
      rows: [
        ["Periode", period],
        ["Laporan masuk", t.received],
        ["Ditolak", t.rejected],
        ["Duplikat", t.duplicate],
        ["Selesai", t.resolved],
        ["Masih terbuka", t.still_open],
        ["Eskalasi", t.escalations],
        ["Respons terlambat", t.late_responses],
        ["Rata-rata waktu respons (menit)", round1(recap.avg_response_minutes)],
        ["Rata-rata waktu penyelesaian (menit)", round1(recap.avg_resolution_minutes)],
        ["Ambang toilet bermasalah (laporan)", recap.problem_toilet_threshold],
      ],
    },
    {
      name: "Per Toilet",
      headers: ["Lokasi", "Laporan", "Selesai", "Bermasalah"],
      rows: recap.by_toilet.map((r) => [r.location, r.reports, r.resolved, r.flagged ? "Ya" : "Tidak"]),
    },
    {
      name: "Per Petugas",
      headers: ["Petugas", "Ditugaskan", "Diterima", "Selesai", "Tidak direspons", "Menolak", "Rata-rata respons (menit)"],
      rows: recap.by_staff.map((r) => [r.name, r.assigned, r.accepted, r.completed, r.expired, r.declined, round1(r.avg_response_minutes)]),
    },
    { name: "Per Gedung", headers: ["Gedung", "Laporan"], rows: recap.by_building.map((r) => [r.name, r.count]) },
    { name: "Per Kategori", headers: ["Kategori", "Jumlah"], rows: recap.by_category.map((r) => [ISSUE_CATEGORIES[r.category], r.count]) },
    {
      name: "Harian",
      headers: ["Tanggal", "Masuk", "Selesai"],
      rows: recap.daily.map((r) => [`${r.date.slice(8, 10)}/${r.date.slice(5, 7)}/${r.date.slice(0, 4)}`, r.received, r.resolved]),
    },
  ]);
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function monthlyEmailHtml(title: string, recap: S["Recap"], dashboardUrl: string) {
  const t = recap.totals;
  const minutes = (v: number | null | undefined) => (v == null ? "-" : `${Math.round(v)} menit`);
  const rows = (
    [
      ["Laporan masuk", t.received],
      ["Selesai ditangani", t.resolved],
      ["Masih terbuka", t.still_open],
      ["Ditolak AI", t.rejected],
      ["Duplikat", t.duplicate],
      ["Eskalasi ke supervisor", t.escalations],
      ["Respons terlambat", t.late_responses],
      ["Rata-rata waktu respons", minutes(recap.avg_response_minutes)],
      ["Rata-rata waktu penyelesaian", minutes(recap.avg_resolution_minutes)],
    ] as const
  )
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px;border-bottom:1px solid #e5e7eb">${label}</td>` +
        `<td style="padding:6px 12px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600">${value}</td></tr>`,
    )
    .join("");
  const flagged = recap.by_toilet
    .filter((r) => r.flagged)
    .map((r) => `<li>${escapeHtml(r.location)} (${r.reports} laporan)</li>`)
    .join("");
  const flaggedBlock = flagged ? `<h3 style="font-size:15px;margin:24px 0 8px">Toilet yang sering dilaporkan</h3><ul>${flagged}</ul>` : "";
  return (
    `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#1f2937;max-width:560px;margin:0 auto;padding:24px">` +
    `<h2 style="color:#2f7d5b;font-size:20px">${title}</h2>` +
    `<p>Ringkasan laporan kebersihan toilet bulan lalu. Rincian lengkap ada pada lampiran Excel.</p>` +
    `<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}</table>${flaggedBlock}` +
    `<p style="margin-top:24px"><a href="${dashboardUrl}" style="color:#2f7d5b">Buka dashboard KATO</a></p></body></html>`
  );
}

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

export interface TicketFilter {
  status?: string;
  building?: string;
  toilet_id?: string;
  from?: string;
  to?: string;
  search?: string;
  page: number;
  per_page: number;
}

export class App {
  constructor(
    readonly env: Env,
    readonly db: Db,
    private readonly clock: () => number = Date.now,
  ) {}

  now() {
    return new Date(this.clock()).toISOString();
  }

  private link(path: string) {
    return `${this.env.PUBLIC_BASE_URL.replace(/\/$/, "")}${path}`;
  }

  private get telegram() {
    return new Telegram(this.env);
  }

  /** Sends to a connected chat; null when the person blocked the bot, which also disconnects them. */
  private async message(chatId: string, text: string, buttons?: string[]) {
    const id = await this.telegram.send(chatId, text, buttons);
    if (id === null) await this.db.forgetChat(chatId);
    return id;
  }

  private async telegramFields(owner: TelegramOwner, p: Staff | Supervisor) {
    const payload = await signTelegramLink(this.env.APP_SECRET, owner, p.id);
    return { telegram_connected: p.telegram_chat_id !== null, telegram_link: `https://t.me/${this.env.TELEGRAM_BOT_USERNAME}?start=${payload}` };
  }

  private async profile(s: Supervisor): Promise<S["SupervisorProfile"]> {
    return { id: s.id, name: s.name, email: s.email, whatsapp: s.whatsapp, ...(await this.telegramFields("supervisors", s)) };
  }

  private async staffView(s: Staff): Promise<S["StaffView"]> {
    return { id: s.id, name: s.name, whatsapp: s.whatsapp, area_ids: s.area_ids, is_active: s.is_active, ...(await this.telegramFields("staff", s)) };
  }

  settings() {
    return this.db.settings();
  }

  private async limit(key: string, max: number, windowSecs: number) {
    const now = this.clock();
    const hit = await this.db.hitRateLimit(key, new Date(now).toISOString(), new Date(now + windowSecs * 1000).toISOString());
    if (hit.count > max) {
      throw new AppError({ kind: "rate_limited", retryAfterSecs: Math.max(1, Math.ceil((Date.parse(hit.reset_at) - now) / 1000)) });
    }
  }

  /** Retries a read-modify-commit when another writer changed the ticket in between. */
  private async retrying(attempt: () => Promise<void>) {
    for (let i = 0; i < CONFLICT_RETRIES; i++) {
      try {
        return await attempt();
      } catch (e) {
        if (!isFailure(e, "conflict")) throw e;
      }
    }
    throw new AppError({ kind: "conflict" });
  }

  private async findToilet(id: string) {
    const toilet = await this.db.toilet(id);
    if (!toilet) throw notFound("toilet");
    return toilet;
  }

  private async activeToiletById(id: string) {
    const toilet = /^[0-9a-f-]{36}$/i.test(id) ? await this.db.toilet(id.toLowerCase()) : null;
    if (!toilet?.is_active) throw notFound("toilet");
    return toilet;
  }

  private async findStaff(id: string) {
    const staff = await this.db.staff(id);
    if (!staff) throw notFound("staff");
    return staff;
  }

  private async findTicket(id: string) {
    const ticket = await this.db.ticket(id);
    if (!ticket) throw notFound("ticket");
    return ticket;
  }

  // Photos -----------------------------------------------------------------------------

  private async storePhoto(upload: Uint8Array): Promise<Photo> {
    const { jpeg, width, height } = checkJpeg(upload);
    const id = crypto.randomUUID();
    const now = this.now();
    const key = `${now.slice(0, 4)}/${now.slice(5, 7)}/${id}.jpg`;
    await this.env.PHOTOS.put(key, jpeg, { httpMetadata: { contentType: "image/jpeg" } });
    return { id, storage_key: key, sha256: await sha256Hex(upload), width, height, size_bytes: jpeg.length, created_at: now };
  }

  async photoBytes(id: string) {
    const photo = await this.db.photo(id);
    const object = photo && (await this.env.PHOTOS.get(photo.storage_key));
    if (!object) throw notFound("photo");
    return new Uint8Array(await object.arrayBuffer());
  }

  // Reporter (anonymous, BR-04, BR-31) --------------------------------------------------

  private async activeToiletByQr(qrToken: string) {
    const toilet = await this.db.toiletByQr(qrToken);
    if (!toilet?.is_active) {
      console.warn("rejected scan of unknown or inactive QR code");
      throw notFound("toilet");
    }
    return toilet;
  }

  /** FR-01: resolve a scanned QR code. Unknown or deactivated codes are refused (BR-02). */
  async toiletForQr(qrToken: string): Promise<S["PublicToilet"]> {
    const [toilet, settings] = await Promise.all([this.activeToiletByQr(qrToken), this.settings()]);
    return { building: toilet.building, floor: toilet.floor, kind: toilet.kind, label: toilet.label, min_description_chars: settings.min_description_chars };
  }

  /** Active toilets for picking a location by hand; QR tokens stay private. */
  async publicToilets() {
    const [all, settings] = await Promise.all([this.db.toilets(), this.settings()]);
    return {
      min_description_chars: settings.min_description_chars,
      toilets: all.filter((t) => t.is_active).map(({ id, building, floor, kind, label }) => ({ id, building, floor, kind, label })),
    };
  }

  /** FR-02/FR-03: the ticket number comes back immediately; AI validation runs as a job. */
  async submitReport(input: SubmitReport): Promise<S["ReportReceipt"]> {
    const existing = await this.db.ticketByClientRequest(input.clientRequestId);
    if (existing) return receipt(existing);
    const toilet = input.toiletId ? await this.activeToiletById(input.toiletId) : await this.activeToiletByQr(input.qrToken ?? "");
    const settings = await this.settings();
    const description = parseDescription(input.description, settings.min_description_chars);
    const deviceId = input.deviceId.trim();
    if (deviceId.length < 8 || deviceId.length > 128) throw invalid("device_id", "identitas perangkat tidak valid");
    const deviceHash = await fingerprint(this.env.APP_SECRET, deviceId);
    await this.limit(`report:device:${deviceHash}`, settings.reports_per_device_per_hour, HOUR_SECS);
    if (input.clientIp) await this.limit(`report:ip:${input.clientIp}`, REPORTS_PER_IP_PER_HOUR, HOUR_SECS);

    const photo = await this.storePhoto(input.photo);
    const number = await this.db.nextNumber();
    const now = this.now();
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
      await this.db.commit(commit);
      return receipt(ticket);
    } catch (e) {
      // Two retries of the same offline submission raced; the other one won.
      const winner = isFailure(e, "conflict") ? await this.db.ticketByClientRequest(input.clientRequestId) : null;
      if (winner) return receipt(winner);
      throw e;
    }
  }

  async publicTicketStatus(number: string): Promise<S["PublicTicketStatus"]> {
    const r = await this.db.publicStatusRow(number.trim().toUpperCase());
    if (!r) throw notFound("ticket");
    return {
      number: r.number as string,
      status: r.status as S["TicketStatus"],
      location: locationLabel(r.building as string, r.floor as number, r.kind as S["ToiletKind"], r.label as string),
      parent_number: (r.parent_number as string | null) ?? null,
      rejection_reason: (r.rejection_reason as string | null) ?? null,
      created_at: r.created_at as string,
      accepted_at: (r.accepted_at as string | null) ?? null,
      resolved_at: (r.resolved_at as string | null) ?? null,
    };
  }

  // AI validation (FR-04/FR-05) -------------------------------------------------------

  private async validateTicket(ticketId: string, isLastAttempt: boolean) {
    const ticket = await this.db.ticket(ticketId);
    if (ticket?.status !== "validating") return;
    const toilet = await this.findToilet(ticket.toilet_id);
    const candidates = await this.db.activeAtToilet(toilet.id, ticket.id, ticket.created_at);
    const photoJpeg = await this.photoBytes(ticket.report_photo_id);
    const commit = newCommit(ticket);

    let verdict;
    try {
      verdict = await analyzeReport(this.env, {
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

    const now = this.now();
    const parent = verdict.duplicate_of ? candidates.find((c) => c.number === verdict.duplicate_of) : undefined;
    if (!verdict.relevant) {
      commit.events.push(tickets.reject(ticket, verdict.reason, now));
    } else if (parent) {
      commit.events.push(tickets.markDuplicate(ticket, parent.id, now));
    } else {
      commit.events.push(tickets.recordValidation(ticket, verdict.categories, verdict.task_suggestion, now));
      await this.routeToPic(commit, toilet);
    }
    await this.db.commit(commit);
    console.log(`report ${ticket.number} validated: ${ticket.status}`);
  }

  /** BR-15: the least-loaded reachable PIC of the toilet's area, or escalation when there is none. */
  private async routeToPic(commit: TicketCommit, toilet: Toilet) {
    const ticket = commit.ticket;
    const now = this.now();
    const staff = await this.db.reachableStaffForArea(toilet.area_id);
    if (!staff.length) {
      commit.events.push(tickets.escalate(ticket, "no_active_pic", now));
      commit.jobs.push({ job: { kind: "notify_escalation", ticket_id: ticket.id }, run_at: now });
      return;
    }
    const loads = await this.db.openAssignmentCounts(staff.map((s) => s.id));
    const load = (s: Staff) => loads.get(s.id) ?? 0;
    const pic = staff.reduce((best, s) =>
      load(s) < load(best) || (load(s) === load(best) && s.created_at < best.created_at) ? s : best,
    );
    const [assignment, assigned] = tickets.assign(ticket, pic.id, null, null, now);
    commit.events.push(assigned);
    commit.assignments.push(assignment);
    commit.jobs.push({ job: { kind: "notify_assignment", assignment_id: assignment.id }, run_at: now });
  }

  // Telegram dispatch (FR-06..FR-09) -----------------------------------------------------

  /** The ticket and assignment, or null when the assignment is no longer the current one. */
  private async loadCurrentAssignment(assignmentId: string): Promise<[Ticket, Assignment] | null> {
    const assignment = await this.db.assignment(assignmentId);
    if (!assignment) return null;
    const ticket = await this.findTicket(assignment.ticket_id);
    return ticket.current_assignment_id === assignment.id ? [ticket, assignment] : null;
  }

  private async taskLink(assignmentId: string) {
    return this.link(`/t/${await signTaskLink(this.env.APP_SECRET, assignmentId)}`);
  }

  private async notifyAssignment(assignmentId: string, isLastAttempt: boolean) {
    const loaded = await this.loadCurrentAssignment(assignmentId);
    if (!loaded || loaded[1].status !== "pending") return;
    const [ticket, assignment] = loaded;
    const [staff, toilet, settings] = await Promise.all([this.findStaff(assignment.staff_id), this.findToilet(ticket.toilet_id), this.settings()]);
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
      if (staff.telegram_chat_id) messageId = await this.message(staff.telegram_chat_id, text, [ACCEPT_OPTION, DECLINE_OPTION]);
    } catch (e) {
      if (!isLastAttempt) throw e;
      console.warn(`task ${ticket.number} could not be delivered, escalating: ${String(e)}`);
    }
    if (!staff.telegram_chat_id || messageId === null) {
      const commit = newCommit(ticket);
      commit.events.push(tickets.undeliverable(ticket, assignment, this.now()));
      commit.assignments.push(assignment);
      commit.jobs.push({ job: { kind: "notify_escalation", ticket_id: ticket.id }, run_at: this.now() });
      return this.db.commit(commit);
    }
    await this.db.insertPrompt({
      message_id: `${staff.telegram_chat_id}:${messageId}`,
      ticket_id: ticket.id,
      assignment_id: assignment.id,
      recipient: staff.telegram_chat_id,
      options: [
        { label: ACCEPT_OPTION, action: { type: "accept" } },
        { label: DECLINE_OPTION, action: { type: "decline" } },
      ],
      answered_at: null,
      created_at: this.now(),
    });

    const commit = newCommit(ticket);
    commit.events.push(tickets.recordNotified(ticket, assignment, this.now(), settings.response_timeout_minutes));
    commit.assignments.push(assignment);
    commit.jobs.push({ job: { kind: "expire_assignment", assignment_id: assignmentId }, run_at: assignment.deadline_at!, dedupe_key: `expire:${assignmentId}` });
    await this.db.commit(commit);
    console.log(`PIC ${staff.name} notified for ${ticket.number}`);
  }

  private async expireAssignment(assignmentId: string) {
    const loaded = await this.loadCurrentAssignment(assignmentId);
    if (!loaded) return;
    const [ticket, assignment] = loaded;
    if (assignment.status !== "notified" || ticket.status !== "awaiting_acceptance") return;
    // deadline_not_reached (clock skew) propagates so the job retries later.
    const commit = newCommit(ticket);
    commit.events.push(...tickets.expire(ticket, assignment, this.now()));
    commit.assignments.push(assignment);
    commit.jobs.push({ job: { kind: "notify_escalation", ticket_id: ticket.id }, run_at: this.now() });
    await this.db.commit(commit);
    console.log(`assignment for ${ticket.number} expired, escalating`);
  }

  private async notifyEscalation(ticketId: string) {
    const ticket = await this.db.ticket(ticketId);
    if (ticket?.status !== "escalated") return;
    const supervisors = (await this.db.supervisors()).filter((s) => s.telegram_chat_id);
    if (!supervisors.length) {
      console.warn(`escalation of ${ticket.number} has no supervisor on Telegram to notify`);
      return;
    }
    const [toilet, settings] = await Promise.all([this.findToilet(ticket.toilet_id), this.settings()]);
    const current = ticket.current_assignment_id ? await this.db.assignment(ticket.current_assignment_id) : null;
    const previous = current ? await this.db.staff(current.staff_id) : null;
    const candidates = await this.reassignmentCandidates(toilet.area_id, previous);
    const text = render(settings.templates.escalation, {
      ticket: ticket.number,
      location: toiletLocation(toilet),
      issues: issuesLabel(ticket.issue_categories),
      reason: ticket.escalation_reason ? ESCALATION_LABELS[ticket.escalation_reason] : "-",
      staff: previous?.name ?? "-",
      staff_phone: previous ? `(+${previous.whatsapp})` : "",
      link: this.link(`/admin/tiket/${ticket.id}`),
    });
    const labels = candidates.map((o) => o.label);
    let delivered = 0;
    let failure: unknown;
    for (const { telegram_chat_id: chatId } of supervisors) {
      try {
        const messageId = await this.message(chatId!, text, labels);
        if (messageId === null) continue;
        delivered++;
        await this.db.insertPrompt({
          message_id: `${chatId}:${messageId}`,
          ticket_id: ticket.id,
          assignment_id: null,
          recipient: chatId!,
          options: candidates,
          answered_at: null,
          created_at: this.now(),
        });
      } catch (e) {
        failure = e;
      }
    }
    // Telegram has no idempotency key: retry only when nobody got it, so one bad chat does not spam the others.
    if (!delivered && failure) throw failure;
    console.log(`supervisors notified of escalation ${ticket.number}`);
  }

  private async sendAcceptedMessage(assignmentId: string) {
    const loaded = await this.loadCurrentAssignment(assignmentId);
    if (!loaded || loaded[1].status !== "accepted") return;
    const [ticket, assignment] = loaded;
    const [staff, toilet, settings] = await Promise.all([this.findStaff(assignment.staff_id), this.findToilet(ticket.toilet_id), this.settings()]);
    const text = render(settings.templates.accepted, {
      ticket: ticket.number,
      location: toiletLocation(toilet),
      task: ticket.task_suggestion ?? "-",
      link: await this.taskLink(assignment.id),
    });
    if (staff.telegram_chat_id) await this.message(staff.telegram_chat_id, text);
  }

  /** "Saya Kerjakan" from the Telegram button or the task page. */
  acceptAssignment(assignmentId: string) {
    return this.retrying(async () => {
      const loaded = await this.loadCurrentAssignment(assignmentId);
      if (!loaded) throw new AppError({ kind: "gone", message: "tugas sudah dialihkan" });
      const [ticket, assignment] = loaded;
      if (assignment.status === "accepted") return;
      const commit = newCommit(ticket);
      commit.events.push(tickets.accept(ticket, assignment, this.now()));
      commit.assignments.push(assignment);
      commit.jobs.push({ job: { kind: "send_accepted_message", assignment_id: assignmentId }, run_at: this.now() });
      await this.db.commit(commit);
    });
  }

  /** "Tidak Bisa": escalate right away instead of waiting for the deadline. */
  declineAssignment(assignmentId: string) {
    return this.retrying(async () => {
      const loaded = await this.loadCurrentAssignment(assignmentId);
      if (!loaded) throw new AppError({ kind: "gone", message: "tugas sudah dialihkan" });
      const [ticket, assignment] = loaded;
      const commit = newCommit(ticket);
      commit.events.push(...tickets.decline(ticket, assignment, this.now()));
      commit.assignments.push(assignment);
      commit.jobs.push({ job: { kind: "notify_escalation", ticket_id: ticket.id }, run_at: this.now() });
      await this.db.commit(commit);
    });
  }

  /** FR-08 / BR-18: hand the ticket to the same PIC again or to a substitute, with a fresh deadline. */
  async reassignTicket(ticketId: string, staffId: string, by: string) {
    const staff = await this.findStaff(staffId);
    if (!staff.is_active) throw invalid("staff_id", "petugas tidak aktif");
    if (!staff.telegram_chat_id) throw invalid("staff_id", "petugas belum terhubung ke Telegram");
    await this.retrying(async () => {
      const ticket = await this.findTicket(ticketId);
      const current = ticket.current_assignment_id ? await this.db.assignment(ticket.current_assignment_id) : null;
      const [assignment, assigned] = tickets.assign(ticket, staff.id, by, current, this.now());
      const commit = newCommit(ticket);
      commit.events.push(assigned);
      if (current) commit.assignments.push(current);
      commit.assignments.push(assignment);
      commit.jobs.push({ job: { kind: "notify_assignment", assignment_id: assignment.id }, run_at: this.now() });
      await this.db.commit(commit);
    });
  }

  /** `/start <payload>` from someone's personal link connects their chat. */
  async connectTelegram(chatId: string, payload: string) {
    const link = await verifyTelegramLink(this.env.APP_SECRET, payload);
    const person = link && (await this.db.linkTelegram(link.owner, link.id, chatId));
    let text: string;
    if (!person) text = "Ini bot Kato Report. Untuk menerima pesan, buka link Telegram pribadi Anda dari supervisor.";
    else if (person.telegram_chat_id !== chatId) text = `Link ${person.name} sudah terhubung ke akun Telegram lain. Minta supervisor memutuskannya dulu.`;
    else {
      const what = link!.owner === "staff" ? "Tugas kebersihan" : "Tiket yang perlu keputusan supervisor";
      return this.telegram.phoneKeyboard(
        chatId,
        `Halo ${person.name}, Telegram Anda sudah terhubung. ${what} akan dikirim ke chat ini.\n\nTekan *${SHARE_PHONE_LABEL}* di bawah agar nomor HP Anda di Kato Report sama dengan nomor Telegram ini.`,
        true,
      );
    }
    await this.message(chatId, text);
  }

  /** The connected person shared their own Telegram number: it replaces the phone number on file. */
  async saveTelegramPhone(chatId: string, phone: string) {
    let number: string;
    try {
      number = parsePhone(phone);
    } catch {
      return this.telegram.phoneKeyboard(chatId, "Nomor ini tidak dapat dipakai. Nomor HP Anda di Kato Report tidak diubah.", false);
    }
    const updated = await this.db.setPhoneByChat(chatId, number);
    const text = updated
      ? `Nomor HP Anda di Kato Report sekarang +${number}.`
      : "Telegram ini belum terhubung ke Kato Report. Buka link pribadi dari supervisor dulu.";
    return this.telegram.phoneKeyboard(chatId, text, false);
  }

  /** Applies a button tap. The prompt is looked up by chat, so only its recipient can answer it. */
  async handleTap(tap: Extract<TelegramUpdate, { type: "tap" }>) {
    const prompt = await this.db.prompt(`${tap.chatId}:${tap.messageId}`);
    const option = prompt?.options[tap.option];
    if (!prompt || !option) return this.telegram.answerTap(tap.callbackId, "Tombol ini sudah tidak berlaku.");
    if (!(await this.db.markPromptAnswered(prompt.message_id, this.now()))) {
      return this.telegram.answerTap(tap.callbackId, "Pesan ini sudah dijawab.");
    }
    let reply: string;
    try {
      reply = await this.applyTap(prompt, option);
    } catch (e) {
      if (isFailure(e, "rule") || isFailure(e, "gone")) {
        reply = await this.staleReply(prompt, e);
      } else {
        await this.db.reopenPrompt(prompt.message_id);
        if (!(e instanceof AppError) || e.failure.kind !== "validation") throw e;
        return this.telegram.answerTap(tap.callbackId, `Tidak bisa diteruskan: ${e.failure.message}.`);
      }
    }
    await this.telegram.answerTap(tap.callbackId, reply);
    await this.telegram.removeButtons(tap.chatId, tap.messageId);
  }

  private async applyTap(prompt: Prompt, option: PromptOption) {
    const action = option.action;
    if (action.type === "reassign") {
      const supervisor = await this.db.supervisorByChat(prompt.recipient);
      if (!supervisor) return "Telegram ini tidak lagi terhubung ke akun supervisor.";
      const ticket = await this.findTicket(prompt.ticket_id);
      // Another supervisor, or the dashboard, may have handed it on already.
      if (ticket.status !== "escalated") throw ruleError("invalid_transition");
      await this.reassignTicket(ticket.id, action.staff_id, supervisor.id);
      return `Tugas diteruskan ke ${option.label}.`;
    }
    if (action.type === "accept") {
      await this.acceptAssignment(prompt.assignment_id!);
      return "Tugas Anda terima. Link foto bukti dikirim ke chat ini.";
    }
    await this.declineAssignment(prompt.assignment_id!);
    return "Baik, tugas diteruskan ke supervisor.";
  }

  private async staleReply(prompt: Prompt, e: AppError) {
    const ticket = await this.findTicket(prompt.ticket_id);
    return e.failure.kind === "rule" && e.failure.rule === "deadline_passed"
      ? `Batas waktu konfirmasi tiket ${ticket.number} sudah lewat. Tugas diteruskan ke supervisor.`
      : `Tiket ${ticket.number} sudah ditangani atau diteruskan. Status terkini: ${STATUS_LABELS[ticket.status]}.`;
  }

  /** The previous PIC first, then area staff, then everyone else who can be reached. */
  private async reassignmentCandidates(areaId: string, previous: Staff | null): Promise<PromptOption[]> {
    const rank = (s: Staff) => [previous?.id === s.id ? 0 : 1, s.area_ids.includes(areaId) ? 0 : 1] as const;
    const staff = (await this.db.staffList())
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

  // Staff task link (BR-07, FR-10, FR-11) ------------------------------------------------

  private async taskContext(token: string): Promise<[Ticket, Assignment]> {
    const assignmentId = await verifyTaskLink(this.env.APP_SECRET, token);
    const assignment = assignmentId && (await this.db.assignment(assignmentId));
    if (!assignment) throw notFound("task");
    const ticket = await this.findTicket(assignment.ticket_id);
    const valid = ticket.current_assignment_id === assignment.id && !["expired", "declined", "superseded"].includes(assignment.status);
    if (!valid) throw new AppError({ kind: "gone", message: "tautan tugas sudah tidak berlaku" });
    return [ticket, assignment];
  }

  private async taskView(ticket: Ticket, a: Assignment): Promise<S["TaskView"]> {
    const [toilet, staff] = await Promise.all([this.findToilet(ticket.toilet_id), this.findStaff(a.staff_id)]);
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
      can_accept: a.status === "notified" && (!a.deadline_at || this.clock() <= Date.parse(a.deadline_at)),
      can_complete: a.status === "accepted" && ticket.status === "in_progress",
    };
  }

  async task(token: string) {
    return this.taskView(...(await this.taskContext(token)));
  }

  async acceptTask(token: string) {
    const assignmentId = await verifyTaskLink(this.env.APP_SECRET, token);
    if (!assignmentId) throw notFound("task");
    await this.acceptAssignment(assignmentId);
    return this.task(token);
  }

  /** The reporter's photo, so the PIC sees what was reported. */
  async taskReportPhoto(token: string) {
    const [ticket] = await this.taskContext(token);
    return this.photoBytes(ticket.report_photo_id);
  }

  /** "Selesai": store the proof photo and close the ticket. Retrying after success is a no-op. */
  async completeTask(token: string, upload: Uint8Array) {
    const [ticket, assignment] = await this.taskContext(token);
    if (assignment.status === "completed") return this.taskView(ticket, assignment);
    if (ticket.status !== "in_progress" || assignment.status !== "accepted") throw ruleError("assignment_closed");

    checkJpeg(upload);
    if (await this.db.photoHashExists(await sha256Hex(upload))) {
      const reason = "Foto identik dengan foto yang sudah pernah dikirim";
      const commit = newCommit(ticket);
      commit.events.push(tickets.proofRejected(ticket, assignment.staff_id, reason, this.now()));
      await this.db.commit(commit);
      throw invalid("photo", reason);
    }
    const photo = await this.storePhoto(upload);
    const commit = newCommit(ticket);
    commit.photos.push(photo);
    commit.events.push(tickets.resolve(ticket, assignment, photo.id, this.now()));
    commit.assignments.push(assignment);
    await this.db.commit(commit);
    return this.taskView(ticket, assignment);
  }

  // Supervisor auth (FR-13, BR-05, BR-06) -----------------------------------------------

  async registerSupervisor(input: Partial<S["RegisterSupervisor"]>) {
    const expected = this.env.SUPERVISOR_SIGNUP_CODE?.trim();
    if (!expected) throw notFound("registration");
    if (!constantTimeEqualText(String(input.signup_code ?? "").trim(), expected)) throw invalid("signup_code", "kode pendaftaran salah");
    const email = parseEmail(input.email);
    validatePassword(input.password);
    const supervisor: Supervisor = {
      id: crypto.randomUUID(),
      name: requiredText("name", input.name, 80),
      email,
      whatsapp: parsePhone(input.whatsapp),
      telegram_chat_id: null,
      password_hash: await hashPassword(String(input.password)),
      created_at: this.now(),
    };
    await this.db.insertSupervisor(supervisor);
    return this.profile(supervisor);
  }

  async login(emailInput: unknown, password: unknown, clientIp: string | null) {
    const mismatch = () => invalid("credentials", "Email atau kata sandi tidak cocok");
    let email: string;
    try {
      email = parseEmail(emailInput);
    } catch {
      throw mismatch();
    }
    await this.limit(`login:email:${await fingerprint(this.env.APP_SECRET, email)}`, LOGIN_ATTEMPTS_PER_EMAIL, LOGIN_WINDOW_SECS);
    if (clientIp) await this.limit(`login:ip:${clientIp}`, LOGIN_ATTEMPTS_PER_IP, LOGIN_WINDOW_SECS);
    const supervisor = await this.db.supervisorByEmail(email);
    // Verify against a dummy hash when the account is missing so timing does not reveal it.
    const matches = await verifyPassword(String(password ?? ""), supervisor?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!supervisor || !matches) throw mismatch();
    const token = randomToken();
    await this.db.createSession(await sha256Hex(token), supervisor.id, new Date(this.clock() + SESSION_IDLE_MS).toISOString());
    return { token, profile: await this.profile(supervisor) };
  }

  /** Resolves a session cookie and slides its idle timeout. */
  async authenticate(token: string) {
    const id = await this.db.touchSession(await sha256Hex(token), this.now(), new Date(this.clock() + SESSION_IDLE_MS).toISOString());
    const supervisor = id && (await this.db.supervisor(id));
    if (!supervisor) throw new AppError({ kind: "unauthorized" });
    return this.profile(supervisor);
  }

  async logout(token: string) {
    await this.db.deleteSession(await sha256Hex(token));
  }

  // Dashboard and master data (FR-13, FR-15, BR-26, BR-29, BR-30) ------------------------

  summary() {
    const todayStart = Math.floor((this.clock() + WIB_MS) / DAY_MS) * DAY_MS - WIB_MS;
    return this.db.summary(new Date(todayStart).toISOString(), new Date(todayStart - 7 * DAY_MS).toISOString());
  }

  listTickets(f: TicketFilter) {
    return this.db.listTickets({ ...f, page: Math.max(1, f.page), per_page: Math.min(Math.max(1, f.per_page), MAX_PAGE_SIZE) });
  }

  async ticketDetail(id: string) {
    const detail = await this.db.ticketDetail(id);
    if (!detail) throw notFound("ticket");
    return detail;
  }

  async listAreas(): Promise<S["AreaDto"][]> {
    return (await this.db.areas()).map(({ id, name }) => ({ id, name }));
  }

  async createArea(name: unknown): Promise<S["AreaDto"]> {
    const area = { id: crypto.randomUUID(), name: requiredText("name", name, 80), created_at: this.now() };
    await this.db.saveArea(area, true);
    return { id: area.id, name: area.name };
  }

  async renameArea(id: string, name: unknown): Promise<S["AreaDto"]> {
    const area = await this.db.area(id);
    if (!area) throw notFound("area");
    area.name = requiredText("name", name, 80);
    await this.db.saveArea(area, false);
    return { id: area.id, name: area.name };
  }

  toiletDto(t: Toilet): S["ToiletDto"] {
    const { id, area_id, building, floor, kind, label, is_active } = t;
    return { id, area_id, building, floor, kind, label, is_active, report_url: this.link(`/r/${t.qr_token}`) };
  }

  async listToilets() {
    return (await this.db.toilets()).map((t) => this.toiletDto(t));
  }

  private async requireArea(id: unknown) {
    if (typeof id !== "string" || !(await this.db.area(id))) throw invalid("area_id", "wilayah tidak ditemukan");
    return id;
  }

  async createToilet(input: Partial<S["ToiletRequest"]>) {
    const area_id = await this.requireArea(input.area_id);
    const toilet: Toilet = {
      id: crypto.randomUUID(),
      area_id,
      ...validateToilet(input as S["ToiletRequest"]),
      qr_token: randomToken(),
      is_active: input.is_active ?? true,
      created_at: this.now(),
    };
    await this.db.saveToilet(toilet, true);
    return this.toiletDto(toilet);
  }

  async updateToilet(id: string, input: Partial<S["ToiletRequest"]>) {
    const area_id = await this.requireArea(input.area_id);
    const toilet = { ...(await this.findToilet(id)), area_id, ...validateToilet(input as S["ToiletRequest"]), is_active: input.is_active ?? true };
    await this.db.saveToilet(toilet, false);
    return this.toiletDto(toilet);
  }

  /** Issues a new QR code; the old printed code stops working immediately (BR-01, BR-02). */
  async rotateToiletQr(id: string) {
    const toilet = { ...(await this.findToilet(id)), qr_token: randomToken() };
    await this.db.saveToilet(toilet, false);
    return this.toiletDto(toilet);
  }

  async listStaff() {
    return Promise.all((await this.db.staffList()).map((s) => this.staffView(s)));
  }

  private async staffFields(input: Partial<S["StaffRequest"]>) {
    const area_ids = validateAreaIds(input.area_ids);
    const known = new Set((await this.db.areas()).map((a) => a.id));
    if (!area_ids.every((id) => known.has(id))) throw invalid("area_ids", "wilayah tidak ditemukan");
    return { name: requiredText("name", input.name, 80), whatsapp: parsePhone(input.whatsapp), area_ids, is_active: input.is_active ?? true };
  }

  async createStaff(input: Partial<S["StaffRequest"]>) {
    const staff: Staff = { id: crypto.randomUUID(), ...(await this.staffFields(input)), telegram_chat_id: null, created_at: this.now() };
    await this.db.saveStaff(staff, true);
    return this.staffView(staff);
  }

  async updateStaff(id: string, input: Partial<S["StaffRequest"]>) {
    const fields = await this.staffFields(input);
    const staff = { ...(await this.findStaff(id)), ...fields };
    await this.db.saveStaff(staff, false);
    return this.staffView(staff);
  }

  async updateSettings(input: unknown, by: string): Promise<OperationalSettings> {
    const settings = validateSettings(input);
    await this.db.saveSettings(settings, by, this.now());
    return settings;
  }

  async disconnectStaffTelegram(id: string) {
    await this.findStaff(id);
    await this.db.unlinkTelegram("staff", id);
  }

  disconnectSupervisorTelegram(id: string) {
    return this.db.unlinkTelegram("supervisors", id);
  }

  // Recaps (FR-12, FR-14, BR-27, BR-28) --------------------------------------------------

  async recap(period: RecapPeriod, date: string): Promise<S["Recap"]> {
    const [from, to] = periodRange(period, date);
    const [settings, data] = await Promise.all([this.settings(), this.db.recap(from, to)]);
    const threshold = settings.problem_toilet_threshold;
    const { byToilet, ...rest } = data;
    return {
      period,
      from,
      to,
      ...rest,
      by_toilet: byToilet.map((r) => ({
        toilet_id: r.id,
        location: toiletLocation(r),
        reports: r.reports,
        resolved: r.resolved,
        flagged: r.reports >= threshold,
      })),
      problem_toilet_threshold: threshold,
    };
  }

  async recapExport(period: RecapPeriod, date: string) {
    const bytes = recapWorkbook(await this.recap(period, date));
    return { filename: `rekap-kato-${RECAP_FILE_KEYS[period]}-${date}.xlsx`, bytes };
  }

  /** Enqueues last month's report once the configured day and hour (WIB) have passed; dedupe makes repeats harmless. */
  async scheduleDueReports() {
    const settings = await this.settings();
    const wib = new Date(this.clock() + WIB_MS);
    const sendAt = Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), settings.monthly_report_day, settings.monthly_report_hour);
    if (wib.getTime() < sendAt) return;
    const previous = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), 0));
    const [year, month] = [previous.getUTCFullYear(), previous.getUTCMonth() + 1];
    await this.db.enqueue({
      job: { kind: "send_monthly_report", year, month },
      run_at: this.now(),
      max_attempts: 12,
      dedupe_key: `monthly-report:${year}-${String(month).padStart(2, "0")}`,
    });
  }

  /** Without a supervisor it fans out to one job each, so an address Resend refuses does not block the others. */
  private async sendMonthlyReport(year: number, month: number, supervisorId?: string) {
    const period = `${year}-${String(month).padStart(2, "0")}`;
    if (!supervisorId) {
      for (const { id } of await this.db.supervisors()) {
        await this.db.enqueue({
          job: { kind: "send_monthly_report", year, month, supervisor_id: id },
          run_at: this.now(),
          max_attempts: 12,
          dedupe_key: `monthly-report:${period}:${id}`,
        });
      }
      return;
    }
    const supervisor = await this.db.supervisor(supervisorId);
    if (!supervisor) return;
    const recap = await this.recap("month", `${period}-01`);
    const title = `Rekap Bulanan KATO ${MONTHS[month - 1]} ${year}`;
    await sendEmail(this.env, {
      to: [supervisor.email],
      subject: title,
      html: monthlyEmailHtml(title, recap, this.link("/admin/rekap")),
      attachments: [{ filename: `rekap-kato-${period}.xlsx`, content: recapWorkbook(recap) }],
      idempotencyKey: `monthly-report-${period}-${supervisor.id}`,
    });
    console.log(`monthly report ${period} e-mailed`);
  }

  // Jobs ---------------------------------------------------------------------------------

  runJob(job: Job, isLastAttempt: boolean): Promise<void> {
    switch (job.kind) {
      case "validate_ticket":
        return this.validateTicket(job.ticket_id, isLastAttempt);
      case "notify_assignment":
        return this.notifyAssignment(job.assignment_id, isLastAttempt);
      case "expire_assignment":
        return this.expireAssignment(job.assignment_id);
      case "notify_escalation":
        return this.notifyEscalation(job.ticket_id);
      case "send_accepted_message":
        return this.sendAcceptedMessage(job.assignment_id);
      case "send_monthly_report":
        return this.sendMonthlyReport(job.year, job.month, job.supervisor_id);
    }
  }

  /** Runs due jobs one by one until none is left, `maxJobs` ran, or the time budget is spent. */
  async drainJobs(maxJobs: number, budgetMs: number) {
    const stopAt = this.clock() + budgetMs;
    for (let ran = 0; ran < maxJobs && this.clock() < stopAt; ran++) {
      const claimed = await this.db.claimJob(this.now());
      if (!claimed) return;
      try {
        await this.runJob(JSON.parse(claimed.payload) as Job, claimed.attempts >= claimed.max_attempts);
        await this.db.completeJob(claimed.id, this.now());
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        console.error(`job ${claimed.id} attempt ${claimed.attempts}/${claimed.max_attempts} failed: ${message}`);
        await this.db.failJob(claimed.id, claimed.attempts, claimed.max_attempts, message, this.now());
      }
    }
  }
}
