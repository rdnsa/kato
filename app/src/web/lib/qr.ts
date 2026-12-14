/**
 * Extracts the toilet token from a scanned QR payload. Printed codes hold the
 * full report URL (`https://…/r/<token>`); only that path shape is accepted, so
 * a foreign QR can never send the reporter to another site.
 */
export function tokenFromScan(payload: string): string | null {
  let path = payload.trim();
  try {
    path = new URL(path).pathname;
  } catch {
    // Not a URL: allow a bare `/r/<token>` path as well.
  }
  const match = /^\/r\/([A-Za-z0-9_-]{8,128})\/?$/.exec(path);
  return match ? match[1]! : null;
}
