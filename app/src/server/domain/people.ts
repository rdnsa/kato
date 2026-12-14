import { invalid } from "./errors";

export interface Staff {
  id: string;
  name: string;
  /** Contact number only; tasks go to `telegram_chat_id`. */
  whatsapp: string;
  telegram_chat_id: string | null;
  area_ids: string[];
  is_active: boolean;
  created_at: string;
}

export interface Supervisor {
  id: string;
  name: string;
  email: string;
  whatsapp: string;
  telegram_chat_id: string | null;
  password_hash: string;
  created_at: string;
}

/** International digits, e.g. `6281234567890`, from the formats people type in Indonesia. */
export function parsePhone(input: unknown, field = "whatsapp"): string {
  const digits = String(input ?? "").replace(/[\s\-().+]/g, "");
  if (!/^\d+$/.test(digits)) throw invalid(field, "nomor hanya boleh berisi angka");
  const international = digits.startsWith("0") ? `62${digits.slice(1)}` : digits.startsWith("8") ? `62${digits}` : digits;
  if (international.length < 10 || international.length > 15) throw invalid(field, "panjang nomor tidak valid");
  return international;
}

export function parseEmail(input: unknown): string {
  const value = String(input ?? "").trim().toLowerCase();
  const at = value.indexOf("@");
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const valid =
    value.length <= 254 &&
    at > 0 &&
    local.length > 0 &&
    !domain.includes("@") &&
    domain.includes(".") &&
    !domain.startsWith(".") &&
    !domain.endsWith(".") &&
    !/\s/.test(value);
  if (!valid) throw invalid("email", "format email tidak valid");
  return value;
}

/** Length over composition rules, per NIST SP 800-63B. */
export function validatePassword(password: unknown) {
  const chars = [...String(password ?? "")].length;
  if (chars < 10) throw invalid("password", "minimal 10 karakter");
  if (chars > 128) throw invalid("password", "maksimal 128 karakter");
}

export function validateAreaIds(ids: unknown): string[] {
  const unique = [...new Set(Array.isArray(ids) ? ids.map(String) : [])].sort();
  if (unique.length === 0) throw invalid("area_ids", "pilih minimal satu wilayah kerja");
  return unique;
}
