import { invalid } from "../domain/errors";
import { UPLOAD_LIMIT_BYTES } from "../infrastructure/jpeg";

const TEXT_FIELD_LIMIT = 4 * 1024;
export const UUID = "[0-9a-fA-F-]{36}";

export const clientIp = (request: Request) => request.headers.get("cf-connecting-ip");

export async function readJson<T>(request: Request): Promise<Partial<T>> {
  try {
    const body = (await request.json()) as unknown;
    if (body && typeof body === "object") return body as Partial<T>;
  } catch {
    // fall through
  }
  throw invalid("body", "format data tidak valid");
}

/** A multipart form with short text fields and at most one file, named `photo`. */
export async function readUpload(request: Request) {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > UPLOAD_LIMIT_BYTES + 64 * 1024) throw invalid("photo", "ukuran foto terlalu besar, maksimal 15 MB");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw invalid("photo", "unggahan terputus, coba kirim ulang");
  }
  const text = (name: string) => {
    const value = form.get(name);
    if (typeof value !== "string") return "";
    if (value.length > TEXT_FIELD_LIMIT) throw invalid("form", "isian terlalu panjang");
    return value;
  };
  const photo = form.get("photo");
  const requirePhoto = async () => {
    const bytes = photo && typeof photo !== "string" ? new Uint8Array(await photo.arrayBuffer()) : null;
    if (!bytes?.length) throw invalid("photo", "foto wajib dilampirkan");
    return bytes;
  };
  return { text, requirePhoto };
}

export type Upload = Awaited<ReturnType<typeof readUpload>>;
