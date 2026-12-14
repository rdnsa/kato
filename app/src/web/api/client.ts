import createClient from "openapi-fetch";
import type { components, paths } from "../../shared/api-contract";

export type Schemas = components["schemas"];

/** Same-origin: the Worker (production) or Vite (dev) forwards `/api` to the backend. */
export const api = createClient<paths>({ baseUrl: "", credentials: "same-origin" });

/** A failed API call, carrying the backend's Indonesian message from the error envelope. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly field?: string | null,
  ) {
    super(message);
  }
}

/** Thrown when the request never reached the server; the offline queue keys off this. */
export class NetworkError extends Error {
  constructor() {
    super("Tidak ada koneksi. Periksa jaringan lalu coba lagi.");
  }
}

type Result<T> = { data?: T; error?: unknown; response: Response };

/** Turns an openapi-fetch result into data or a typed error. */
export async function unwrap<T>(call: Promise<Result<T>>): Promise<T> {
  let result: Result<T>;
  try {
    result = await call;
  } catch {
    throw new NetworkError();
  }
  const { data, error, response } = result;
  if (response.ok) return data as T;

  const body = (error as Partial<Schemas["ErrorEnvelope"]> | undefined)?.error;
  throw new ApiError(
    body?.message ?? "Terjadi gangguan di server. Coba lagi sebentar lagi.",
    response.status,
    body?.code ?? "unknown",
    body?.field,
  );
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Terjadi kesalahan yang tidak terduga.";
}

export const isUnauthorized = (error: unknown) => error instanceof ApiError && error.status === 401;

/** Multipart upload; openapi-fetch's JSON-first body handling does not fit file forms. */
export async function postForm<T>(url: string, form: FormData): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", body: form, credentials: "same-origin" });
  } catch {
    throw new NetworkError();
  }
  const body = await response.json().catch(() => undefined);
  if (response.ok) return body as T;
  const err = (body as Partial<Schemas["ErrorEnvelope"]> | undefined)?.error;
  throw new ApiError(
    err?.message ?? "Gagal mengunggah. Coba lagi.",
    response.status,
    err?.code ?? "unknown",
    err?.field,
  );
}

export const photoUrl = (id: string) => `/api/v1/admin/photos/${id}`;
export const taskPhotoUrl = (token: string) => `/api/v1/tasks/${encodeURIComponent(token)}/photo`;
