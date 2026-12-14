/** Response builders and the mapping of failures to HTTP statuses. */
import type { Failure } from "../domain/errors";

export const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

export const noContent = (headers: HeadersInit = {}) => new Response(null, { status: 204, headers });

/** Stored photos are immutable (new id per upload), so browsers may keep them. */
export const jpeg = (bytes: Uint8Array) =>
  new Response(bytes, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400, immutable" } });

const RESOURCE_LABELS: Record<string, string> = {
  ticket: "Tiket",
  toilet: "Toilet",
  task: "Tugas",
  photo: "Foto",
  area: "Area",
  staff: "Petugas",
  registration: "Pendaftaran supervisor",
};

const RULE_MESSAGES = {
  invalid_transition: "Status tiket sudah berubah. Muat ulang halaman lalu coba lagi.",
  assignment_not_current: "Tugas ini sudah dialihkan ke petugas lain.",
  assignment_closed: "Tugas ini sudah ditutup.",
  deadline_passed: "Batas waktu respons sudah lewat. Tugas sedang dialihkan.",
  deadline_not_reached: "Batas waktu respons belum tercapai.",
};

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The `{"error": {...}}` envelope of the API contract (`ErrorEnvelope`). */
export function errorResponse(f: Failure): Response {
  const body = (status: number, code: string, message: string, field?: string, headers: HeadersInit = {}) =>
    json({ error: { code, message, ...(field ? { field } : {}) } }, status, headers);
  switch (f.kind) {
    case "not_found":
      return body(404, "not_found", `${RESOURCE_LABELS[f.resource] ?? f.resource} tidak ditemukan.`);
    case "gone":
      return body(410, "gone", capitalize(f.message));
    case "validation":
      return body(422, "validation", capitalize(f.message), f.field);
    case "rule":
      return body(409, "conflict", RULE_MESSAGES[f.rule]);
    case "conflict":
      return body(409, "conflict", "Data sedang diubah bersamaan. Coba lagi.");
    case "unauthorized":
      return body(401, "unauthorized", "Sesi berakhir. Silakan masuk kembali.");
    case "rate_limited":
      return body(429, "rate_limited", `Terlalu banyak percobaan. Coba lagi dalam ${Math.max(1, Math.ceil(f.retryAfterSecs / 60))} menit.`, undefined, {
        "retry-after": String(f.retryAfterSecs),
      });
    case "unavailable":
      console.warn(`dependency unavailable: ${f.service}: ${f.detail}`);
      return body(503, "unavailable", "Layanan sedang gangguan. Coba lagi beberapa saat lagi.");
  }
}

export const internalError = () =>
  json({ error: { code: "internal", message: "Terjadi kesalahan di server. Coba lagi beberapa saat lagi." } }, 500);
