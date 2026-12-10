/** Keyed signing and hashing (HMAC-SHA256) and password hashing (PBKDF2), all on WebCrypto. */

const encoder = new TextEncoder();

export const toHex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

export function fromHex(hex: string): Uint8Array | null {
  if (hex.length % 2 || !/^[0-9a-f]*$/i.test(hex)) return null;
  return Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
}

export function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** 256 bits from the CSPRNG, URL-safe. */
export const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

export async function sha256Hex(data: ArrayBuffer | Uint8Array | string) {
  const bytes = typeof data === "string" ? encoder.encode(data) : data;
  return toHex(await crypto.subtle.digest("SHA-256", bytes));
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export const constantTimeEqualText = (a: string, b: string) => constantTimeEqual(encoder.encode(a), encoder.encode(b));

const hmacKeys = new Map<string, Promise<CryptoKey>>();
const hmacKey = (secret: string) => {
  let key = hmacKeys.get(secret);
  if (!key) {
    key = crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    hmacKeys.set(secret, key);
  }
  return key;
};

export async function hmac(secret: string, data: Uint8Array | string) {
  const bytes = typeof data === "string" ? encoder.encode(data) : data;
  return new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), bytes));
}

/** Every derived value is domain-separated by a label so one APP_SECRET can serve all purposes. */
async function labelled(secret: string, label: string, data: Uint8Array) {
  const message = new Uint8Array(label.length + 1 + data.length);
  message.set(encoder.encode(label));
  message.set(data, label.length + 1);
  return hmac(secret, message);
}

const uuidBytes = (id: string) => fromHex(id.replace(/-/g, ""));
const uuidText = (b: Uint8Array) => {
  const h = toHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

/** Task links carry a 128-bit truncated MAC: plenty against guessing and short enough for a chat message (BR-07). */
const TASK_TAG_LEN = 16;

export async function signTaskLink(secret: string, assignmentId: string) {
  const id = uuidBytes(assignmentId);
  if (!id || id.length !== 16) throw new Error(`not a uuid: ${assignmentId}`);
  const tag = await labelled(secret, "task-link", id);
  return `${base64url(id)}.${base64url(tag.subarray(0, TASK_TAG_LEN))}`;
}

export async function verifyTaskLink(secret: string, token: string): Promise<string | null> {
  const [idPart, tagPart, extra] = token.split(".");
  if (!idPart || !tagPart || extra !== undefined) return null;
  const id = fromBase64url(idPart);
  const tag = fromBase64url(tagPart);
  if (id?.length !== 16 || tag?.length !== TASK_TAG_LEN) return null;
  const expected = (await labelled(secret, "task-link", id)).subarray(0, TASK_TAG_LEN);
  return constantTimeEqual(expected, tag) ? uuidText(id) : null;
}

export type TelegramOwner = "staff" | "supervisors";

/**
 * `/start` payload that ties a chat to one person; Telegram allows 64 characters of [A-Za-z0-9_-].
 * shortcut: the link never expires, but it only works while nobody is connected; add a nonce column if links leak.
 */
export async function signTelegramLink(secret: string, owner: TelegramOwner, id: string) {
  const bytes = uuidBytes(id);
  if (bytes?.length !== 16) throw new Error(`not a uuid: ${id}`);
  const tag = await labelled(secret, `telegram-${owner}`, bytes);
  return `${owner === "staff" ? "s" : "v"}${base64url(bytes)}${base64url(tag.subarray(0, TASK_TAG_LEN))}`;
}

export async function verifyTelegramLink(secret: string, payload: string): Promise<{ owner: TelegramOwner; id: string } | null> {
  if (!/^[sv][A-Za-z0-9_-]{44}$/.test(payload)) return null;
  const owner: TelegramOwner = payload[0] === "s" ? "staff" : "supervisors";
  const bytes = fromBase64url(payload.slice(1, 23));
  if (bytes?.length !== 16) return null;
  const id = uuidText(bytes);
  return constantTimeEqualText(payload, await signTelegramLink(secret, owner, id)) ? { owner, id } : null;
}

/** Keyed hash of a device id or e-mail, so raw values are never stored (BR-31). */
export const fingerprint = async (secret: string, value: string) =>
  toHex(await labelled(secret, "device", encoder.encode(value)));

// Passwords ---------------------------------------------------------------------------------

/** Workers cap PBKDF2 at 100k iterations; with a per-user salt that is OWASP's floor for SHA-256 (see ADR 0007). */
const PBKDF2_ITERATIONS = 100_000;

async function pbkdf2(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${base64url(salt)}$${base64url(hash)}`;
}

/** An unparsable stored hash counts as a mismatch, so a corrupt row can never log anyone in. */
export async function verifyPassword(password: string, stored: string) {
  const [scheme, rounds, saltText, hashText] = stored.split("$");
  const iterations = Number(rounds);
  const salt = fromBase64url(saltText ?? "");
  const expected = fromBase64url(hashText ?? "");
  if (scheme !== "pbkdf2-sha256" || !Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS) {
    return false;
  }
  if (!salt?.length || expected?.length !== 32) return false;
  return constantTimeEqual(await pbkdf2(password, salt, iterations), expected);
}

/** Hash of a random password nobody knows; verified when an account is missing so timing does not reveal it. */
export const DUMMY_PASSWORD_HASH =
  "pbkdf2-sha256$100000$c29tZXNhbHRzb21lc2FsdA$Q2c5aDBidkh4dGQxbUUzdll3cUhPcHZSdksxT2hZSUE";
