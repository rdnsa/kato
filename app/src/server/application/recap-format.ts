/** The recap as an .xlsx workbook (BR-27) and as the monthly e-mail body. */
import type { components } from "../../shared/api-contract";
import { ISSUE_CATEGORIES } from "../domain/labels";
import { type Cell, workbook } from "../infrastructure/xlsx";
import { WIB_MS } from "./time";

type S = components["schemas"];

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

export function monthlyEmailHtml(title: string, recap: S["Recap"], dashboardUrl: string) {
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
