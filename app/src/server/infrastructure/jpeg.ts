/**
 * Upload check (BR-09) without decoding pixels, which a Worker cannot afford: the browser already
 * re-encodes every photo through a canvas (see src/components/camera.tsx). Here we only confirm it is
 * a JPEG of a sensible size and drop metadata segments, so GPS coordinates are never stored even
 * when a client skips the canvas step.
 */
import { invalid } from "../domain/errors";

export const UPLOAD_LIMIT_BYTES = 15 * 1024 * 1024;
const MIN_SIDE = 320;
const MAX_SIDE = 4096;

export interface CheckedJpeg {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

// SOF markers carry the frame size; C4 (DHT), C8 (JPG) and CC (DAC) share the range but are not frames.
const isFrameMarker = (m: number) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
// APP1..APP15 (EXIF, XMP, ICC, maker notes) and COM. APP0 (JFIF) stays.
const isMetadata = (m: number) => (m >= 0xe1 && m <= 0xef) || m === 0xfe;

export function checkJpeg(bytes: Uint8Array): CheckedJpeg {
  if (bytes.length === 0) throw invalid("photo", "foto wajib diunggah");
  if (bytes.length > UPLOAD_LIMIT_BYTES) throw invalid("photo", "ukuran foto terlalu besar, maksimal 15 MB");
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw invalid("photo", "format foto tidak didukung, kirim foto JPEG");

  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  let width = 0;
  let height = 0;
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) throw invalid("photo", "file foto rusak");
    const marker = bytes[i + 1]!;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xd9) break;
    const length = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    if (length < 2 || i + 2 + length > bytes.length) throw invalid("photo", "file foto rusak");
    if (isFrameMarker(marker) && length >= 7) {
      height = (bytes[i + 5]! << 8) | bytes[i + 6]!;
      width = (bytes[i + 7]! << 8) | bytes[i + 8]!;
    }
    if (!isMetadata(marker)) kept.push(bytes.subarray(i, i + 2 + length));
    i += 2 + length;
    // Start of scan: the rest is entropy-coded image data up to the end marker.
    if (marker === 0xda) {
      kept.push(bytes.subarray(i));
      i = bytes.length;
    }
  }
  if (!width || !height) throw invalid("photo", "file foto rusak");
  if (Math.min(width, height) < MIN_SIDE) throw invalid("photo", "resolusi foto terlalu kecil, ambil ulang dengan kamera");
  if (Math.max(width, height) > MAX_SIDE) throw invalid("photo", "resolusi foto terlalu besar, ambil ulang dengan kamera");

  const jpeg = new Uint8Array(kept.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of kept) {
    jpeg.set(part, offset);
    offset += part.length;
  }
  return { jpeg, width, height };
}
