import { invalid } from "./errors";

export const isOneOf = <T extends string>(values: readonly T[] | Record<T, unknown>, value: unknown): value is T =>
  typeof value === "string" && (Array.isArray(values) ? values.includes(value as T) : value in values);

export function requiredText(field: string, value: unknown, maxChars: number): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) throw invalid(field, "wajib diisi");
  if ([...trimmed].length > maxChars) throw invalid(field, `maksimal ${maxChars} karakter`);
  return trimmed;
}
