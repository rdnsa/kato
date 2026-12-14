/** Recaps (FR-12, FR-14, BR-27, BR-28): on the dashboard, as an Excel export and as the monthly e-mail. */
import type { components } from "../../shared/api-contract";
import { toiletLocation } from "../domain/places";
import { sendEmail } from "../infrastructure/resend";
import type { AppContext } from "./context";
import { monthlyEmailHtml, recapWorkbook } from "./recap-format";
import { DAY_MS, WIB_MS } from "./time";

type S = components["schemas"];

export type RecapPeriod = S["RecapPeriod"];
export const RECAP_FILE_KEYS: Record<RecapPeriod, string> = { day: "harian", week: "mingguan", month: "bulanan" };

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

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

export class Recaps {
  constructor(private readonly ctx: AppContext) {}

  async recap(period: RecapPeriod, date: string): Promise<S["Recap"]> {
    const [from, to] = periodRange(period, date);
    const [settings, data] = await Promise.all([this.ctx.settings(), this.ctx.db.readModels.recap(from, to)]);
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

  /** Without a supervisor it fans out to one job each, so an address Resend refuses does not block the others. */
  async sendMonthlyReport(year: number, month: number, supervisorId?: string) {
    const period = `${year}-${String(month).padStart(2, "0")}`;
    if (!supervisorId) {
      for (const { id } of await this.ctx.db.people.supervisors()) {
        await this.ctx.db.jobs.enqueue({
          job: { kind: "send_monthly_report", year, month, supervisor_id: id },
          run_at: this.ctx.now(),
          max_attempts: 12,
          dedupe_key: `monthly-report:${period}:${id}`,
        });
      }
      return;
    }
    const supervisor = await this.ctx.db.people.supervisor(supervisorId);
    if (!supervisor) return;
    const recap = await this.recap("month", `${period}-01`);
    const title = `Rekap Bulanan KATO ${MONTHS[month - 1]} ${year}`;
    await sendEmail(this.ctx.env, {
      to: [supervisor.email],
      subject: title,
      html: monthlyEmailHtml(title, recap, this.ctx.link("/admin/rekap")),
      attachments: [{ filename: `rekap-kato-${period}.xlsx`, content: recapWorkbook(recap) }],
      idempotencyKey: `monthly-report-${period}-${supervisor.id}`,
    });
    console.log(`monthly report ${period} e-mailed`);
  }
}
