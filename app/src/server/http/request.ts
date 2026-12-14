/** Reading requests: client IP, JSON bodies (parsed by `express.json`) and the photo upload form. */
import type { Request } from "express";
import { AppError, invalid } from "../domain/errors";
import { UPLOAD_LIMIT_BYTES } from "../infrastructure/jpeg";

const TEXT_FIELD_LIMIT = 4 * 1024;
const UPLOAD_BODY_LIMIT = UPLOAD_LIMIT_BYTES + 64 * 1024;
export const UUID = /^[0-9a-fA-F-]{36}$/;

export const clientIp = (req: Request) => req.get("cf-connecting-ip") ?? null;

export function readJson<T>(req: Request): Partial<T> {
  if (req.body && typeof req.body === "object") return req.body as Partial<T>;
  throw invalid("body", "format data tidak valid");
}

/** A multipart form with short text fields and at most one file, named `photo`. */
export async function readUpload(req: Request) {
  if (Number(req.get("content-length") ?? 0) > UPLOAD_BODY_LIMIT) throw invalid("photo", "ukuran foto terlalu besar, maksimal 15 MB");
  let form: FormData;
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > UPLOAD_BODY_LIMIT) throw invalid("photo", "ukuran foto terlalu besar, maksimal 15 MB");
      chunks.push(chunk);
    }
    // The platform's own multipart parser, so no upload library is needed.
    form = await new Request("http://upload.local", { method: "POST", headers: { "content-type": req.get("content-type") ?? "" }, body: Buffer.concat(chunks) }).formData();
  } catch (e) {
    if (e instanceof AppError) throw e;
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
