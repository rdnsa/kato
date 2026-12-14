import type { components } from "../../shared/api-contract";
import { invalid } from "./errors";

export type OperationalSettings = components["schemas"]["OperationalSettings"];

/** BR-30: operational parameters supervisors can change; every save is kept as a revision. */
export const DEFAULT_SETTINGS: OperationalSettings = {
  response_timeout_minutes: 10,
  min_description_chars: 15,
  reports_per_device_per_hour: 5,
  problem_toilet_threshold: 5,
  monthly_report_day: 1,
  monthly_report_hour: 7,
  templates: {
    assignment:
      "*Tugas kebersihan baru* ({ticket})\n\n📍 {location}\n⚠️ Masalah: {issues}\n\n*Saran tugas:*\n{task}\n\n" +
      "Detail tiket: {link}\n\nKetuk *Saya Kerjakan* di bawah dalam {minutes} menit.",
    accepted:
      "Terima kasih, tugas {ticket} tercatat sedang Anda kerjakan.\n\n📍 {location}\n{task}\n\n" +
      "Setelah selesai, buka tautan ini dan ambil foto bukti langsung dengan kamera:\n{link}",
    escalation:
      "*Eskalasi tiket {ticket}*\n\n📍 {location}\n⚠️ Masalah: {issues}\nAlasan: {reason}\nPIC: {staff} {staff_phone}\n\n" +
      "Dashboard: {link}\n\nKetuk nama petugas di bawah untuk meneruskan tugas.",
  },
};

const RANGES: [keyof OperationalSettings, number, number][] = [
  ["response_timeout_minutes", 1, 120],
  ["min_description_chars", 5, 200],
  ["reports_per_device_per_hour", 1, 100],
  ["problem_toilet_threshold", 1, 1000],
  ["monthly_report_day", 1, 28],
  ["monthly_report_hour", 0, 23],
];

/** Missing fields fall back to defaults, like the stored revisions written by older versions. */
export function validateSettings(input: unknown): OperationalSettings {
  const raw = (input ?? {}) as Partial<OperationalSettings>;
  const settings = { ...DEFAULT_SETTINGS, ...raw, templates: { ...DEFAULT_SETTINGS.templates, ...raw.templates } };
  for (const [field, min, max] of RANGES) {
    const value = settings[field];
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
      throw invalid(field, `harus di antara ${min} dan ${max}`);
    }
  }
  for (const name of ["assignment", "accepted", "escalation"] as const) {
    const body = settings.templates[name];
    const field = `templates.${name}`;
    if (typeof body !== "string" || !body.trim() || [...body].length > 2000) {
      throw invalid(field, "wajib diisi, maksimal 2000 karakter");
    }
    if (!body.includes("{link}")) throw invalid(field, "harus memuat {link}");
  }
  return settings;
}
