/**
 * One Worker serves the SPA and the KATO API. Static assets never reach this code (see
 * `run_worker_first` in wrangler.jsonc); `/api/*` requests are routed below, and the cron trigger
 * drains the job queue and schedules the monthly recap.
 */
import { App, parseDate, type RecapPeriod, type TicketFilter } from "./api/app";
import { constantTimeEqualText } from "./api/crypto";
import { Db } from "./api/db";
import { AppError, type Failure, invalid, isOneOf } from "./api/domain";
import type { Env } from "./api/env";
import { parseTelegramUpdate } from "./api/integrations";
import { UPLOAD_LIMIT_BYTES } from "./api/jpeg";

const SESSION_COOKIE = "kato_session";
const TEXT_FIELD_LIMIT = 4 * 1024;
const UUID = "[0-9a-fA-F-]{36}";
const RECAP_PERIODS: RecapPeriod[] = ["day", "week", "month"];

interface Context {
  request: Request;
  url: URL;
  params: string[];
  app: App;
  ctx: ExecutionContext;
}

type Handler = (c: Context) => Promise<Response>;

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const noContent = (headers: HeadersInit = {}) => new Response(null, { status: 204, headers });

/** Stored photos are immutable (new id per upload), so browsers may keep them. */
const jpeg = (bytes: Uint8Array) =>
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

const internalError = () =>
  json({ error: { code: "internal", message: "Terjadi kesalahan di server. Coba lagi beberapa saat lagi." } }, 500);

async function readJson<T>(request: Request): Promise<Partial<T>> {
  try {
    const body = (await request.json()) as unknown;
    if (body && typeof body === "object") return body as Partial<T>;
  } catch {
    // fall through
  }
  throw invalid("body", "format data tidak valid");
}

/** A multipart form with short text fields and at most one file, named `photo`. */
async function readUpload(request: Request) {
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

/** Reporter upload, keyed by the scanned QR or by a toilet picked from the list. */
async function report(app: App, request: Request, target: { qrToken: string } | { toiletId: string }, upload?: Awaited<ReturnType<typeof readUpload>>) {
  const form = upload ?? (await readUpload(request));
  const clientRequestId = form.text("client_request_id").trim();
  if (!new RegExp(`^${UUID}$`).test(clientRequestId)) throw invalid("client_request_id", "format tidak valid");
  const photo = await form.requirePhoto();
  return app.submitReport({
    ...target,
    description: form.text("description"),
    photo,
    deviceId: form.text("device_id"),
    clientRequestId: clientRequestId.toLowerCase(),
    clientIp: clientIp(request),
  });
}

const sessionToken = (request: Request) =>
  request.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1) || null;

/** HttpOnly + SameSite=Lax keeps the cookie away from scripts and cross-site form posts. */
const sessionCookie = (token: string) => `${SESSION_COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Lax`;

async function currentSupervisor(c: Context) {
  const token = sessionToken(c.request);
  if (!token) throw new AppError({ kind: "unauthorized" });
  return { token, profile: await c.app.authenticate(token) };
}

/** Admin routes: the handler runs only for a logged-in supervisor. */
const admin =
  (handler: (c: Context, me: Awaited<ReturnType<typeof currentSupervisor>>) => Promise<Response>): Handler =>
  async (c) =>
    handler(c, await currentSupervisor(c));

const clientIp = (request: Request) => request.headers.get("cf-connecting-ip");

function recapQuery(url: URL): [RecapPeriod, string] {
  const period = url.searchParams.get("period");
  if (!isOneOf(RECAP_PERIODS, period)) throw invalid("period", "periode tidak dikenal");
  return [period, parseDate("date", url.searchParams.get("date"))];
}

function ticketFilter(url: URL): TicketFilter {
  const q = (name: string) => url.searchParams.get(name)?.trim() || undefined;
  const wibStart = (field: string, days = 0) => {
    const value = q(field);
    return value ? new Date(Date.parse(`${parseDate(field, value)}T00:00:00+07:00`) + days * 86_400_000).toISOString() : undefined;
  };
  const int = (name: string, fallback: number) => {
    const value = Number(q(name) ?? fallback);
    return Number.isInteger(value) ? value : fallback;
  };
  return {
    status: q("status"),
    building: q("building"),
    toilet_id: q("toilet_id"),
    from: wibStart("from"),
    to: wibStart("to", 1),
    search: q("search"),
    page: int("page", 1),
    per_page: int("per_page", 20),
  };
}

const routes: [string, RegExp, Handler][] = [
  ["GET", /^\/api\/health$/, async () => new Response("ok")],
  [
    "GET",
    /^\/api\/ready$/,
    async ({ app }) => {
      try {
        await app.db.ping();
        return new Response("ready");
      } catch (e) {
        console.error(`readiness check failed: ${String(e)}`);
        return new Response("database unavailable", { status: 503 });
      }
    },
  ],

  // Reporter
  [
    "GET",
    /^\/api\/v1\/toilets\/([^/]+)$/,
    async ({ app, params }) => json(await app.toiletForQr(params[0]!), 200, { "cache-control": "public, max-age=60" }),
  ],
  ["GET", /^\/api\/v1\/toilets$/, async ({ app }) => json(await app.publicToilets(), 200, { "cache-control": "public, max-age=60" })],
  ["POST", /^\/api\/v1\/toilets\/([^/]+)\/reports$/, async ({ app, params, request }) => json(await report(app, request, { qrToken: params[0]! }), 201)],
  [
    "POST",
    /^\/api\/v1\/reports$/,
    async ({ app, request }) => {
      const form = await readUpload(request);
      return json(await report(app, request, { toiletId: form.text("toilet_id").trim() }, form), 201);
    },
  ],
  ["GET", /^\/api\/v1\/reports\/([^/]+)$/, async ({ app, params }) => json(await app.publicTicketStatus(params[0]!))],

  // Staff task link
  ["GET", /^\/api\/v1\/tasks\/([^/]+)$/, async ({ app, params }) => json(await app.task(params[0]!))],
  ["POST", /^\/api\/v1\/tasks\/([^/]+)\/accept$/, async ({ app, params }) => json(await app.acceptTask(params[0]!))],
  [
    "POST",
    /^\/api\/v1\/tasks\/([^/]+)\/proof$/,
    async ({ app, params, request }) => json(await app.completeTask(params[0]!, await (await readUpload(request)).requirePhoto())),
  ],
  ["GET", /^\/api\/v1\/tasks\/([^/]+)\/photo$/, async ({ app, params }) => jpeg(await app.taskReportPhoto(params[0]!))],

  // Telegram bot: `/start` links and button taps; everything else is acknowledged and ignored.
  [
    "POST",
    /^\/api\/v1\/webhooks\/telegram$/,
    async ({ app, request }) => {
      const secret = app.env.TELEGRAM_WEBHOOK_SECRET;
      if (!secret || !constantTimeEqualText(request.headers.get("x-telegram-bot-api-secret-token") ?? "", secret)) {
        console.warn("rejected Telegram webhook with a bad secret");
        return new Response(null, { status: 401 });
      }
      const update = parseTelegramUpdate(await request.text());
      if (!update) return noContent();
      try {
        if (update.type === "start") await app.connectTelegram(update.chatId, update.payload);
        else if (update.type === "contact") await app.saveTelegramPhone(update.chatId, update.phone);
        else await app.handleTap(update);
        return noContent();
      } catch (e) {
        // Telegram retries the delivery.
        console.warn(`handling a Telegram update failed: ${String(e)}`);
        return new Response(null, { status: 503 });
      }
    },
  ],

  // Supervisor auth
  [
    "POST",
    /^\/api\/v1\/admin\/auth\/login$/,
    async ({ app, request }) => {
      const body = await readJson<{ email: string; password: string }>(request);
      const { token, profile } = await app.login(body.email, body.password, clientIp(request));
      return json(profile, 200, { "set-cookie": sessionCookie(token) });
    },
  ],
  ["POST", /^\/api\/v1\/admin\/auth\/register$/, async ({ app, request }) => json(await app.registerSupervisor(await readJson(request)), 201)],
  [
    "POST",
    /^\/api\/v1\/admin\/auth\/logout$/,
    admin(async ({ app }, me) => {
      await app.logout(me.token);
      return noContent({ "set-cookie": `${SESSION_COOKIE}=; Path=/api; Max-Age=0` });
    }),
  ],
  ["GET", /^\/api\/v1\/admin\/me$/, admin(async (_, me) => json(me.profile))],
  [
    "DELETE",
    /^\/api\/v1\/admin\/me\/telegram$/,
    admin(async ({ app }, me) => {
      await app.disconnectSupervisorTelegram(me.profile.id);
      return noContent();
    }),
  ],

  // Dashboard
  ["GET", /^\/api\/v1\/admin\/summary$/, admin(async ({ app }) => json(await app.summary()))],
  ["GET", /^\/api\/v1\/admin\/tickets$/, admin(async ({ app, url }) => json(await app.listTickets(ticketFilter(url))))],
  ["GET", new RegExp(`^/api/v1/admin/tickets/(${UUID})$`), admin(async ({ app, params }) => json(await app.ticketDetail(params[0]!)))],
  [
    "POST",
    new RegExp(`^/api/v1/admin/tickets/(${UUID})/reassign$`),
    admin(async ({ app, params, request }, me) => {
      const body = await readJson<{ staff_id: string }>(request);
      if (typeof body.staff_id !== "string") throw invalid("staff_id", "pilih petugas");
      await app.reassignTicket(params[0]!, body.staff_id, me.profile.id);
      return noContent();
    }),
  ],
  ["GET", new RegExp(`^/api/v1/admin/photos/(${UUID})$`), admin(async ({ app, params }) => jpeg(await app.photoBytes(params[0]!)))],
  ["GET", /^\/api\/v1\/admin\/recap$/, admin(async ({ app, url }) => json(await app.recap(...recapQuery(url))))],
  [
    "GET",
    /^\/api\/v1\/admin\/recap\/export$/,
    admin(async ({ app, url }) => {
      const { filename, bytes } = await app.recapExport(...recapQuery(url));
      return new Response(bytes, {
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": `attachment; filename="${filename}"`,
        },
      });
    }),
  ],

  // Master data
  ["GET", /^\/api\/v1\/admin\/areas$/, admin(async ({ app }) => json(await app.listAreas()))],
  ["POST", /^\/api\/v1\/admin\/areas$/, admin(async ({ app, request }) => json(await app.createArea((await readJson<{ name: string }>(request)).name), 201))],
  [
    "PUT",
    new RegExp(`^/api/v1/admin/areas/(${UUID})$`),
    admin(async ({ app, params, request }) => json(await app.renameArea(params[0]!, (await readJson<{ name: string }>(request)).name))),
  ],
  ["GET", /^\/api\/v1\/admin\/toilets$/, admin(async ({ app }) => json(await app.listToilets()))],
  ["POST", /^\/api\/v1\/admin\/toilets$/, admin(async ({ app, request }) => json(await app.createToilet(await readJson(request)), 201))],
  ["PUT", new RegExp(`^/api/v1/admin/toilets/(${UUID})$`), admin(async ({ app, params, request }) => json(await app.updateToilet(params[0]!, await readJson(request))))],
  ["POST", new RegExp(`^/api/v1/admin/toilets/(${UUID})/rotate-qr$`), admin(async ({ app, params }) => json(await app.rotateToiletQr(params[0]!)))],
  ["GET", /^\/api\/v1\/admin\/staff$/, admin(async ({ app }) => json(await app.listStaff()))],
  ["POST", /^\/api\/v1\/admin\/staff$/, admin(async ({ app, request }) => json(await app.createStaff(await readJson(request)), 201))],
  ["PUT", new RegExp(`^/api/v1/admin/staff/(${UUID})$`), admin(async ({ app, params, request }) => json(await app.updateStaff(params[0]!, await readJson(request))))],
  [
    "DELETE",
    new RegExp(`^/api/v1/admin/staff/(${UUID})/telegram$`),
    admin(async ({ app, params }) => {
      await app.disconnectStaffTelegram(params[0]!);
      return noContent();
    }),
  ],

  // Settings
  ["GET", /^\/api\/v1\/admin\/settings$/, admin(async ({ app }) => json(await app.settings()))],
  ["PUT", /^\/api\/v1\/admin\/settings$/, admin(async ({ app, request }, me) => json(await app.updateSettings(await readJson(request), me.profile.id)))],
];

const SECURITY_HEADERS = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY" };

export async function handleApi(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const app = new App(env, new Db(env.DB));
  let response: Response;
  const matches = routes.filter(([, pattern]) => pattern.test(url.pathname));
  const route = matches.find(([method]) => method === request.method);
  if (!route) {
    response = matches.length ? new Response(null, { status: 405, headers: { allow: matches.map(([m]) => m).join(", ") } }) : new Response(null, { status: 404 });
  } else {
    const params = route[1].exec(url.pathname)!.slice(1).map(decodeURIComponent);
    try {
      response = await route[2]({ request, url, params, app, ctx });
    } catch (e) {
      if (e instanceof AppError) response = errorResponse(e.failure);
      else {
        console.error(`${request.method} ${url.pathname} failed:`, e);
        response = internalError();
      }
    }
    // Writes enqueue jobs (AI validation, Telegram); start them now instead of waiting for the cron.
    if (request.method !== "GET") ctx.waitUntil(app.drainJobs(3, 25_000).catch((e) => console.error("job drain failed:", e)));
  }
  const headers = new Headers(response.headers);
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}

export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    return handleApi(request, env, ctx);
  },

  async scheduled(controller, env) {
    const app = new App(env, new Db(env.DB));
    await app.scheduleDueReports().catch((e) => console.error("scheduling the monthly report failed:", e));
    await app.drainJobs(20, 50_000);
    if (new Date(controller.scheduledTime).getUTCMinutes() === 0) await app.db.prune(app.now());
  },
} satisfies ExportedHandler<Env>;
