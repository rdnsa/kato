import { invalid } from "../domain/errors";

/** The campus runs on WIB (UTC+7) all year. */
export const WIB_MS = 7 * 3600_000;
export const DAY_MS = 86_400_000;

/** A calendar date `YYYY-MM-DD`, checked for existence (no 31 February). */
export function parseDate(field: string, value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
    throw invalid(field, "tanggal tidak valid");
  }
  return value;
}
