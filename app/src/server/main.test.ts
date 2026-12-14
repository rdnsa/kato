// End-to-end through the HTTP router against local D1/R2 (Miniflare); outbound fetches are stubbed.
import { readdirSync, readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Env } from "./config/env";
import worker from "./main";

let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;
let pending: Promise<unknown>[] = [];
const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;

/** Splits the migration into statements, keeping trigger bodies whole. */
function statements(sql: string) {
  const out: string[] = [];
  let current = "";
  for (const line of sql.split("\n")) {
    if (line.trim().startsWith("--") || !line.trim()) continue;
    current += `${line}\n`;
    const inTrigger = /CREATE TRIGGER/i.test(current) && !/END;\s*$/i.test(current);
    if (line.trim().endsWith(";") && !inTrigger) {
      out.push(current);
      current = "";
    }
  }
  return out;
}

/** A JPEG header with a 640x480 frame: enough for the marker check, which never decodes pixels. */
function fakeJpeg(seed: number) {
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  const exif = [0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66];
  const sos = [0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, seed & 0xff, (seed >> 8) & 0xff];
  return new Uint8Array([0xff, 0xd8, ...exif, ...sof, ...sos, 0xff, 0xd9]);
}

async function call(method: string, path: string, init: { json?: unknown; form?: FormData; headers?: Record<string, string>; body?: string } = {}) {
  const headers = new Headers(init.headers);
  let body: BodyInit | undefined = init.body;
  if (init.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.json);
  }
  if (init.form) body = init.form;
  const response = await worker.fetch(new Request(`https://kato.test${path}`, { method, headers, body }) as never, env, ctx);
  await Promise.all(pending);
  pending = [];
  return response;
}

const json = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;

let messageSeq = 0;
interface Sent {
  method: string;
  id: number;
  chat_id: string;
  text: string;
  reply_markup?: { inline_keyboard?: { text: string; callback_data: string }[][]; keyboard?: { text: string; request_contact?: boolean }[][] };
}
const sent: Sent[] = [];
const blocked = new Set<string>();
const messages = (from = 0) => sent.slice(from).filter((m) => m.method === "sendMessage");
const buttons = (m: Sent) => m.reply_markup?.inline_keyboard?.flat().map((b) => b.text) ?? [];

const hook = (update: unknown, secret = "hook-secret") =>
  call("POST", "/api/v1/webhooks/telegram", { json: update, headers: { "x-telegram-bot-api-secret-token": secret } });
const start = (chat: number, link: string) =>
  hook({ message: { message_id: 1, text: `/start ${link.split("start=")[1]}`, chat: { id: chat, type: "private" } } });
const tap = (chat: number, message: number, option: number) =>
  hook({ callback_query: { id: "cb", data: String(option), message: { message_id: message, chat: { id: chat, type: "private" } } } });
let geminiAnswer: Record<string, unknown> = {};
/** Model names that answer 503 "high demand", as Gemini does under load. */
const busyModels = new Set<string>();
const mailed: string[][] = [];

function stubOutbound() {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("generativelanguage.googleapis.com")) {
      if ([...busyModels].some((m) => url.includes(`/models/${m}:`))) return Response.json({ error: { message: "high demand" } }, { status: 503 });
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(geminiAnswer) }] } }] });
    }
    const telegram = /^https:\/\/api\.telegram\.org\/botbot-token\/(\w+)$/.exec(url);
    if (telegram) {
      const body = JSON.parse(String(init?.body)) as Omit<Sent, "method" | "id">;
      if (blocked.has(body.chat_id)) return Response.json({ ok: false, description: "Forbidden: bot was blocked by the user" }, { status: 403 });
      sent.push({ ...body, method: telegram[1]!, id: ++messageSeq });
      return Response.json({ ok: true, result: { message_id: messageSeq } });
    }
    if (url === "https://api.resend.com/emails") {
      const { to } = JSON.parse(String(init?.body)) as { to: string[] };
      if (to.includes("ditolak@kato.test")) return new Response("not allowed", { status: 403 });
      mailed.push(to);
      return Response.json({ id: "mail" });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
}

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false });
  env = {
    ...proxy.env,
    ASSETS: { fetch: async () => new Response("asset") } as unknown as Fetcher,
    PUBLIC_BASE_URL: "https://kato.test",
    APP_SECRET: "test-secret-that-is-long-enough-123456",
    GEMINI_API_KEYS: "k1",
    SUPERVISOR_SIGNUP_CODE: "kode-uji",
    TELEGRAM_BOT_TOKEN: "bot-token",
    TELEGRAM_BOT_USERNAME: "KatoBot",
    TELEGRAM_WEBHOOK_SECRET: "hook-secret",
  };
  for (const file of readdirSync("database/migrations").sort()) {
    await env.DB.batch(statements(readFileSync(`database/migrations/${file}`, "utf8")).map((s) => env.DB.prepare(s)));
  }
  stubOutbound();
}, 60_000);

afterAll(async () => {
  vi.unstubAllGlobals();
  await proxy?.dispose();
});

describe("KATO worker", () => {
  let cookie = "";
  let qrToken = "";
  let ticketNumber = "";
  let taskToken = "";
  let task: Sent;
  const staffList = async () =>
    json<{ id: string; name: string; telegram_connected: boolean; telegram_link: string }[]>(await call("GET", "/api/v1/admin/staff", { headers: { cookie } }));
  const report = async (seed: number) => {
    const form = new FormData();
    form.set("description", "Lantai kotor dan bau sejak tadi pagi");
    form.set("device_id", `device-report-${seed}`);
    form.set("client_request_id", crypto.randomUUID());
    form.set("photo", new File([fakeJpeg(seed)], "foto.jpg"));
    return (await json<{ ticket_number: string }>(await call("POST", `/api/v1/toilets/${qrToken}/reports`, { form }))).ticket_number;
  };
  const status = async (number: string) => (await json(await call("GET", `/api/v1/reports/${number}`))).status;

  it("serves non-API paths from assets and answers health checks", async () => {
    expect(await (await call("GET", "/admin")).text()).toBe("asset");
    expect(await (await call("GET", "/api/ready")).text()).toBe("ready");
    const missing = await call("GET", "/api/v1/nope");
    expect(missing.status).toBe(404);
  });

  it("registers a supervisor and keeps strangers out", async () => {
    const wrong = await call("POST", "/api/v1/admin/auth/register", {
      json: { name: "Sup", email: "sup@kato.test", whatsapp: "081234567890", password: "rahasia-panjang", signup_code: "salah" },
    });
    expect(wrong.status).toBe(422);
    expect((await json<{ error: { field: string } }>(wrong)).error.field).toBe("signup_code");

    const ok = await call("POST", "/api/v1/admin/auth/register", {
      json: { name: "Sup", email: "Sup@Kato.test", whatsapp: "081234567890", password: "rahasia-panjang", signup_code: "kode-uji" },
    });
    expect(ok.status).toBe(201);
    expect(await json(ok)).toMatchObject({ email: "sup@kato.test", whatsapp: "6281234567890" });

    expect((await call("GET", "/api/v1/admin/me")).status).toBe(401);
    const bad = await call("POST", "/api/v1/admin/auth/login", { json: { email: "sup@kato.test", password: "keliru-sekali" } });
    expect((await json<{ error: { message: string } }>(bad)).error.message).toBe("Email atau kata sandi tidak cocok");

    const login = await call("POST", "/api/v1/admin/auth/login", { json: { email: "sup@kato.test", password: "rahasia-panjang" } });
    expect(login.status).toBe(200);
    const setCookie = login.headers.get("set-cookie")!;
    expect(setCookie).toContain("HttpOnly");
    cookie = setCookie.split(";")[0]!;
    expect((await json(await call("GET", "/api/v1/admin/me", { headers: { cookie } }))).email).toBe("sup@kato.test");
  });

  it("manages areas, toilets and staff", async () => {
    const headers = { cookie };
    const area = await json<{ id: string }>(await call("POST", "/api/v1/admin/areas", { headers, json: { name: "Gedung C Lt.1-3" } }));
    const dupe = await call("POST", "/api/v1/admin/areas", { headers, json: { name: "gedung c lt.1-3" } });
    expect(dupe.status).toBe(422);

    const toilet = await call("POST", "/api/v1/admin/toilets", {
      headers,
      json: { area_id: area.id, building: "Gedung C", floor: 2, kind: "female", label: "WC 1" },
    });
    expect(toilet.status).toBe(201);
    const dto = await json<{ id: string; report_url: string }>(toilet);
    qrToken = dto.report_url.split("/r/")[1]!;

    const staff = await call("POST", "/api/v1/admin/staff", { headers, json: { name: "Sri", whatsapp: "0811-1111-1111", area_ids: [area.id] } });
    expect(await json(staff)).toMatchObject({ whatsapp: "6281111111111", is_active: true });
    await call("POST", "/api/v1/admin/staff", { headers, json: { name: "Miranda", whatsapp: "082222222222", area_ids: [area.id] } });

    const publicToilet = await call("GET", `/api/v1/toilets/${qrToken}`);
    expect(publicToilet.headers.get("cache-control")).toBe("public, max-age=60");
    expect(await json(publicToilet)).toMatchObject({ building: "Gedung C", floor: 2, min_description_chars: 15 });
  });

  it("connects a chat only through a valid personal link and the webhook secret", async () => {
    const sri = (await staffList()).find((s) => s.name === "Sri")!;
    expect(sri).toMatchObject({ telegram_connected: false, telegram_link: expect.stringMatching(/^https:\/\/t\.me\/KatoBot\?start=[\w-]{45}$/) });
    expect((await hook({}, "salah")).status).toBe(401);

    await start(111, sri.telegram_link.slice(0, -2) + "xx");
    expect(messages().at(-1)!.text).toContain("link Telegram pribadi");
    expect((await staffList()).some((s) => s.telegram_connected)).toBe(false);

    expect((await start(111, sri.telegram_link)).status).toBe(204);
    expect(messages().at(-1)).toMatchObject({ chat_id: "111", text: expect.stringContaining("Halo Sri") });
    expect(messages().at(-1)!.reply_markup?.keyboard?.[0]?.[0]).toMatchObject({ request_contact: true });

    // A forwarded contact is someone else's number and is ignored; the sender's own card replaces the number.
    const contact = (phone: string, owner: number) =>
      hook({ message: { message_id: 2, chat: { id: 111, type: "private" }, from: { id: 111 }, contact: { phone_number: phone, user_id: owner } } });
    const before = sent.length;
    await contact("+6281111111111", 42);
    expect(sent.length).toBe(before);
    await contact("+6281234500001", 111);
    expect(await env.DB.prepare("SELECT whatsapp FROM staff WHERE name = 'Sri'").first("whatsapp")).toBe("6281234500001");
    expect(messages().at(-1)).toMatchObject({ chat_id: "111", text: expect.stringContaining("+6281234500001"), reply_markup: { remove_keyboard: true } });

    await start(999, sri.telegram_link);
    expect(messages().at(-1)!.text).toContain("akun Telegram lain");

    const me = await json<{ telegram_link: string }>(await call("GET", "/api/v1/admin/me", { headers: { cookie } }));
    await start(500, me.telegram_link);
    expect(await json(await call("GET", "/api/v1/admin/me", { headers: { cookie } }))).toMatchObject({ telegram_connected: true });
  });

  it("takes a report, validates it with AI and notifies the PIC", async () => {
    geminiAnswer = { photo_ok: true, reason: "Lantai basah.", duplicate_of: null, categories: ["wet_floor"], task_suggestion: "Pel lantai." };
    const form = new FormData();
    form.set("description", "Lantai sangat basah dan licin di dekat wastafel");
    form.set("device_id", "device-12345678");
    form.set("client_request_id", "7f1c0a52-9c4e-4d38-9a51-0d6f5e2b8c11");
    form.set("photo", new File([fakeJpeg(1)], "foto.jpg", { type: "image/jpeg" }));
    const response = await call("POST", `/api/v1/toilets/${qrToken}/reports`, { form });
    expect(response.status).toBe(201);
    const receipt = await json<{ ticket_number: string; status: string }>(response);
    expect(receipt).toEqual({ ticket_number: "KTO-000001", status: "validating" });
    ticketNumber = receipt.ticket_number;

    const again = await call("POST", `/api/v1/toilets/${qrToken}/reports`, { form });
    expect((await json(again)).ticket_number).toBe(ticketNumber);

    const status = await json(await call("GET", `/api/v1/reports/${ticketNumber.toLowerCase()}`));
    expect(status).toMatchObject({ status: "awaiting_acceptance", location: "Gedung C · Lt 2 · Perempuan · WC 1", report: null });
    const own = { headers: { "x-device-id": "device-12345678" } };
    expect((await json(await call("GET", `/api/v1/reports/${ticketNumber}`, own))).report).toEqual({
      description: "Lantai sangat basah dan licin di dekat wastafel",
      task_suggestion: "Pel lantai.",
      issue_categories: ["wet_floor"],
    });
    expect((await call("GET", `/api/v1/reports/${ticketNumber}/photo`)).status).toBe(404);
    expect((await call("GET", `/api/v1/reports/${ticketNumber}/photo`, own)).headers.get("content-type")).toBe("image/jpeg");
    task = messages().find((m) => buttons(m).length)!;
    expect(task.chat_id).toBe("111");
    expect(buttons(task)).toEqual(["✅ Saya Kerjakan", "❌ Tidak Bisa"]);
    expect(task.text).toContain("<b>Tugas kebersihan baru</b>");
    expect(task.text).toContain("Lantai becek");
    taskToken = /\/t\/([^\s]+)/.exec(task.text)![1]!;
  });

  it("strips metadata from stored photos", async () => {
    const list = await json<{ items: { id: string }[] }>(await call("GET", "/api/v1/admin/tickets", { headers: { cookie } }));
    const detail = await json<{ report_photo_id: string }>(await call("GET", `/api/v1/admin/tickets/${list.items[0]!.id}`, { headers: { cookie } }));
    const photo = new Uint8Array(await (await call("GET", `/api/v1/admin/photos/${detail.report_photo_id}`, { headers: { cookie } })).arrayBuffer());
    expect(photo.length).toBe(fakeJpeg(1).length - 8);
  });

  it("accepts through the Telegram button and resolves with a proof photo", async () => {
    await tap(999, task.id, 0);
    expect(await status(ticketNumber)).toBe("awaiting_acceptance");
    expect((await tap(111, task.id, 0)).status).toBe(204);
    expect(sent.some((m) => m.method === "editMessageReplyMarkup" && m.chat_id === "111")).toBe(true);

    const view = await json(await call("GET", `/api/v1/tasks/${taskToken}`));
    expect(view).toMatchObject({ status: "in_progress", can_accept: false, can_complete: true, staff_name: expect.any(String) });
    expect(messages().at(-1)!.text).toContain("ambil foto bukti");

    const reused = new FormData();
    reused.set("photo", new File([fakeJpeg(1)], "bukti.jpg"));
    const rejected = await call("POST", `/api/v1/tasks/${taskToken}/proof`, { form: reused });
    expect(rejected.status).toBe(422);

    const proof = new FormData();
    proof.set("photo", new File([fakeJpeg(2)], "bukti.jpg"));
    const done = await call("POST", `/api/v1/tasks/${taskToken}/proof`, { form: proof });
    expect(await json(done)).toMatchObject({ status: "resolved", can_complete: false });
  });

  it("reports the dashboard summary and the recap export", async () => {
    const headers = { cookie };
    const summary = await json(await call("GET", "/api/v1/admin/summary", { headers }));
    expect(summary).toMatchObject({ received_today: 1, resolved_today: 1 });

    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const recap = await json<{ totals: Record<string, number>; by_toilet: { flagged: boolean }[]; by_category: unknown[] }>(
      await call("GET", `/api/v1/admin/recap?period=week&date=${today}`, { headers }),
    );
    expect(recap.totals).toMatchObject({ received: 1, resolved: 1, still_open: 0 });
    expect(recap.by_category).toEqual([{ category: "wet_floor", count: 1 }]);

    const exported = await call("GET", `/api/v1/admin/recap/export?period=day&date=${today}`, { headers });
    expect(exported.headers.get("content-disposition")).toBe(`attachment; filename="rekap-kato-harian-${today}.xlsx"`);
    const bytes = new Uint8Array(await exported.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]);

    const badDate = await call("GET", "/api/v1/admin/recap?period=day&date=2026-02-30", { headers });
    expect(badDate.status).toBe(422);
  });

  it("hands the task to a connected officer of another area when the area has no PIC", async () => {
    const headers = { cookie };
    const area = await json<{ id: string }>(await call("POST", "/api/v1/admin/areas", { headers, json: { name: "Gedung H" } }));
    const toilet = await json<{ report_url: string }>(
      await call("POST", "/api/v1/admin/toilets", { headers, json: { area_id: area.id, building: "Gedung H", floor: 1, kind: "male", label: "WC 1" } }),
    );
    geminiAnswer = { photo_ok: true, reason: "Bau.", duplicate_of: null, categories: ["odor"], task_suggestion: "Siram dan semprot pewangi." };
    const form = new FormData();
    form.set("description", "Bau sekali sejak pagi, tolong dibersihkan");
    form.set("device_id", "device-87654321");
    form.set("client_request_id", "0b3c2d1e-4f5a-4b6c-8d7e-9f0a1b2c3d4e");
    form.set("photo", new File([fakeJpeg(3)], "foto.jpg"));
    const before = sent.length;
    await call("POST", `/api/v1/toilets/${toilet.report_url.split("/r/")[1]}/reports`, { form });
    expect(await json(await call("GET", "/api/v1/reports/KTO-000002"))).toMatchObject({ status: "awaiting_acceptance" });
    // Miranda never pressed Start, so Sri (another area) gets it.
    expect(messages(before)).toEqual([expect.objectContaining({ chat_id: "111", text: expect.stringContaining("Gedung H") })]);
  });

  it("passes a declined task on once, from the supervisor's button", async () => {
    const before = sent.length;
    const number = await report(10);
    await tap(111, messages(before)[0]!.id, 1);
    expect(await status(number)).toBe("escalated");
    const escalation = messages(before).find((m) => m.chat_id === "500")!;
    await tap(500, escalation.id, 0);
    expect(await status(number)).toBe("awaiting_acceptance");
    const tasks = messages(before).filter((m) => m.chat_id === "111").length;
    await tap(500, escalation.id, 0);
    expect(sent.at(-1)!.text).toBe("Pesan ini sudah dijawab.");
    expect(messages(before).filter((m) => m.chat_id === "111")).toHaveLength(tasks);
  });

  it("escalates and disconnects when the staff member blocked the bot", async () => {
    blocked.add("111");
    expect(await status(await report(11))).toBe("escalated");
    const sri = (await staffList()).find((s) => s.name === "Sri")!;
    expect(sri.telegram_connected).toBe(false);
    const list = await json<{ items: { id: string }[] }>(await call("GET", "/api/v1/admin/tickets?status=escalated", { headers: { cookie } }));
    const refused = await call("POST", `/api/v1/admin/tickets/${list.items[0]!.id}/reassign`, { headers: { cookie }, json: { staff_id: sri.id } });
    expect(refused.status).toBe(422);

    blocked.delete("111");
    await start(111, sri.telegram_link);
    expect((await call("DELETE", `/api/v1/admin/staff/${sri.id}/telegram`)).status).toBe(401);
    expect((await call("DELETE", `/api/v1/admin/staff/${sri.id}/telegram`, { headers: { cookie } })).status).toBe(204);
    expect((await staffList()).some((s) => s.telegram_connected)).toBe(false);
  });

  it("lists toilets without QR tokens and takes a report for a toilet picked by hand", async () => {
    const list = await json<{ min_description_chars: number; toilets: Record<string, unknown>[] }>(await call("GET", "/api/v1/toilets"));
    expect(list.min_description_chars).toBe(15);
    const picked = list.toilets.find((t) => t.building === "Gedung C")!;
    expect(picked).toEqual({ id: expect.any(String), building: "Gedung C", floor: 2, kind: "female", label: "WC 1" });
    expect(JSON.stringify(list)).not.toContain(qrToken);

    geminiAnswer = { photo_ok: true, reason: "Sabun habis.", duplicate_of: null, categories: ["supplies"], task_suggestion: "Isi sabun." };
    const form = new FormData();
    form.set("toilet_id", String(picked.id));
    form.set("description", "Sabun cuci tangan habis sejak pagi");
    form.set("device_id", "device-manual-0001");
    form.set("client_request_id", "5d2a6c1b-3e4f-4a5b-9c6d-7e8f9a0b1c2d");
    form.set("photo", new File([fakeJpeg(4)], "foto.jpg"));
    const response = await call("POST", "/api/v1/reports", { form });
    expect(response.status).toBe(201);
    const { ticket_number } = await json<{ ticket_number: string }>(response);
    expect(await json(await call("GET", `/api/v1/reports/${ticket_number}`))).toMatchObject({ location: "Gedung C · Lt 2 · Perempuan · WC 1" });

    form.set("toilet_id", "not-a-uuid");
    form.set("client_request_id", "6e3b7d2c-4f5a-4b6c-8d7e-9f0a1b2c3d4e");
    expect((await call("POST", "/api/v1/reports", { form })).status).toBe(404);
  });

  it("mails the recap to each supervisor separately, so a refused address does not block the others", async () => {
    Object.assign(env, { RESEND_API_KEY: "resend-key", MAIL_FROM: "KATO <kato@kato.test>" });
    const second = await call("POST", "/api/v1/admin/auth/register", {
      json: { name: "Dua", email: "ditolak@kato.test", whatsapp: "081234567891", password: "rahasia-panjang", signup_code: "kode-uji" },
    });
    expect(second.status).toBe(201);
    const now = new Date().toISOString();
    await env.DB.prepare("INSERT INTO jobs (kind, payload, run_at, created_at) VALUES ('send_monthly_report', ?, ?, ?)")
      .bind(JSON.stringify({ kind: "send_monthly_report", year: 2020, month: 1 }), now, now)
      .run();
    await worker.scheduled({} as never, env);
    const { results } = await env.DB.prepare(
      "SELECT s.email, j.completed_at IS NOT NULL AS done FROM jobs j JOIN supervisors s ON j.dedupe_key = 'monthly-report:2020-01:' || s.id ORDER BY s.email",
    ).all();
    expect(results).toEqual([{ email: "ditolak@kato.test", done: 0 }, { email: "sup@kato.test", done: 1 }]);
    expect(mailed.every((to) => to.length === 1 && to[0] === "sup@kato.test")).toBe(true);
  });

  const submit = async (fields: Record<string, string> = {}, photo: Uint8Array | null = fakeJpeg(Math.floor(Math.random() * 60_000) + 100), token = qrToken) => {
    const form = new FormData();
    const defaults = { description: "Lantai kotor dan bau sejak tadi pagi", device_id: crypto.randomUUID(), client_request_id: crypto.randomUUID() };
    for (const [name, value] of Object.entries({ ...defaults, ...fields })) form.set(name, value);
    if (photo) form.set("photo", new File([photo as Uint8Array<ArrayBuffer>], "foto.jpg"));
    const response = await call("POST", `/api/v1/toilets/${token}/reports`, { form });
    return { ...(await json<{ ticket_number: string; error?: { field?: string; message: string } }>(response)), status: response.status };
  };
  const asAdmin = (method: string, path: string, body?: unknown) => call(method, `/api/v1/admin/${path}`, { headers: { cookie }, json: body });
  const ticketId = async (number: string) =>
    (await json<{ items: { id: string; number: string }[] }>(await asAdmin("GET", "tickets?per_page=100"))).items.find((t) => t.number === number)!.id;
  const valid = { photo_ok: true, reason: "Kotor.", duplicate_of: null, categories: ["dirty_floor"], task_suggestion: "Pel lantai." };

  it("refuses incomplete reports and more than five per device per hour", async () => {
    geminiAnswer = valid;
    expect(await submit({ description: "Kotor" })).toMatchObject({ status: 422, error: { field: "description", message: "Minimal 15 karakter" } });
    expect(await submit({}, null)).toMatchObject({ status: 422, error: { field: "photo" } });
    expect(await submit({}, new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toMatchObject({ status: 422, error: { message: "Format foto tidak didukung, kirim foto JPEG" } });
    const device_id = crypto.randomUUID();
    for (let i = 0; i < 5; i++) expect((await submit({ device_id })).status).toBe(201);
    expect((await submit({ device_id })).status).toBe(429);
  });

  it("rejects black or non-toilet photos, accepts the rest and links duplicates to the first ticket", async () => {
    geminiAnswer = { ...valid, photo_ok: false, reason: "Foto terlalu gelap." };
    const { ticket_number: dark } = await submit();
    expect(await json(await call("GET", `/api/v1/reports/${dark}`))).toMatchObject({ status: "rejected", rejection_reason: "Foto terlalu gelap." });

    geminiAnswer = { ...valid, categories: [] };
    const { ticket_number: accepted } = await submit();
    expect(await status(accepted)).not.toMatch(/validating|rejected/);

    geminiAnswer = valid;
    const { ticket_number: parent } = await submit();
    geminiAnswer = { ...valid, duplicate_of: parent };
    const before = messages().length;
    const { ticket_number: duplicate } = await submit();
    expect(await json(await call("GET", `/api/v1/reports/${duplicate}`))).toMatchObject({ status: "duplicate", parent_number: parent });
    expect(messages()).toHaveLength(before);
  });

  it("shares tasks between staff and needs an accepted task before proof", async () => {
    geminiAnswer = valid;
    const people = await staffList();
    await start(111, people.find((s) => s.name === "Sri")!.telegram_link);
    await start(222, people.find((s) => s.name === "Miranda")!.telegram_link);
    await env.DB.prepare("UPDATE assignments SET status = 'superseded' WHERE status IN ('pending', 'notified', 'accepted')").run();
    const before = sent.length;
    await submit();
    await submit();
    const tasks = messages(before).filter((m) => buttons(m).length === 2);
    expect(tasks.map((m) => m.chat_id).sort()).toEqual(["111", "222"]);

    const form = new FormData();
    form.set("photo", new File([fakeJpeg(50)], "bukti.jpg"));
    const early = await call("POST", `/api/v1/tasks/${/\/t\/([^\s]+)/.exec(tasks[0]!.text)![1]}/proof`, { form });
    expect(early.status).toBe(409);
  });

  it("escalates after the deadline and reassigns from the dashboard", async () => {
    geminiAnswer = valid;
    const before = sent.length;
    const { ticket_number } = await submit();
    const first = messages(before).find((m) => buttons(m).length === 2)!;
    const id = await ticketId(ticket_number);
    const past = new Date(Date.now() - 1000).toISOString();
    await env.DB.prepare("UPDATE assignments SET deadline_at = ? WHERE ticket_id = ?").bind(past, id).run();
    await env.DB.prepare("UPDATE jobs SET run_at = ? WHERE kind = 'expire_assignment' AND completed_at IS NULL AND json_extract(payload, '$.assignment_id') IN (SELECT id FROM assignments WHERE ticket_id = ?)").bind(past, id).run();
    await worker.scheduled({} as never, env);
    expect(await json(await asAdmin("GET", `tickets/${id}`))).toMatchObject({ status: "escalated", escalation_reason: "response_timeout" });

    const people = await staffList();
    const other = people.find((s) => s.name === (first.chat_id === "111" ? "Miranda" : "Sri"))!;
    expect((await asAdmin("POST", `tickets/${id}/reassign`, { staff_id: other.id })).status).toBe(204);
    expect(await status(ticket_number)).toBe("awaiting_acceptance");
    expect(messages().at(-1)!.chat_id).toBe(first.chat_id === "111" ? "222" : "111");
    expect((await call("GET", `/api/v1/tasks/${/\/t\/([^\s]+)/.exec(first.text)![1]}`)).status).toBe(410);
  });

  it("falls back to the second model at once when the first is overloaded", async () => {
    geminiAnswer = valid;
    busyModels.add("gemini-3.5-flash-lite");
    try {
      const { ticket_number } = await submit();
      expect(await status(ticket_number)).not.toMatch(/validating|rejected/);
    } finally {
      busyModels.clear();
    }
  });

  it("accepts the report without AI when the AI keeps failing", async () => {
    geminiAnswer = "bukan objek" as never;
    const { ticket_number } = await submit();
    expect(await status(ticket_number)).toBe("validating");
    const id = await ticketId(ticket_number);
    for (let i = 0; i < 3; i++) {
      await env.DB.prepare("UPDATE jobs SET run_at = ? WHERE kind = 'validate_ticket' AND completed_at IS NULL").bind(new Date(Date.now() - 1000).toISOString()).run();
      await worker.scheduled({} as never, env);
    }
    expect((await json(await asAdmin("GET", `tickets/${id}`))).escalation_reason).not.toBe("ai_unavailable");
    expect(await status(ticket_number)).not.toMatch(/validating|rejected/);
  });

  it("keeps the ticket history append-only", async () => {
    await expect(env.DB.prepare("UPDATE ticket_events SET kind = 'resolved'").run()).rejects.toThrow();
    await expect(env.DB.prepare("DELETE FROM ticket_events").run()).rejects.toThrow();
  });

  it("stops replaced and inactive QR codes", async () => {
    const area = (await json<{ id: string }[]>(await asAdmin("GET", "areas")))[0]!;
    const place = { area_id: area.id, building: "Gedung I", floor: 1, kind: "male", label: "WC 9" };
    const toilet = await json<{ id: string; report_url: string }>(await asAdmin("POST", "toilets", place));
    const open = async (url: string) => (await call("GET", `/api/v1/toilets/${url.split("/r/")[1]}`)).status;
    expect((await asAdmin("POST", "toilets", place)).status).toBe(422);
    const rotated = await json<{ report_url: string }>(await asAdmin("POST", `toilets/${toilet.id}/rotate-qr`));
    expect([await open(toilet.report_url), await open(rotated.report_url)]).toEqual([404, 200]);
    await asAdmin("PUT", `toilets/${toilet.id}`, { ...place, is_active: false });
    expect(await open(rotated.report_url)).toBe(404);
  });

  it("skips inactive staff and applies changed settings to new reports", async () => {
    geminiAnswer = valid;
    const list = await json<{ id: string; name: string; whatsapp: string; area_ids: string[] }[]>(await asAdmin("GET", "staff"));
    for (const s of list) await asAdmin("PUT", `staff/${s.id}`, { name: s.name, whatsapp: s.whatsapp, area_ids: s.area_ids, is_active: false });
    expect(await status((await submit()).ticket_number)).toBe("escalated");

    const settings = await json<{ templates: Record<string, string> }>(await asAdmin("GET", "settings"));
    expect((await asAdmin("PUT", "settings", { ...settings, response_timeout_minutes: 0 })).status).toBe(422);
    expect((await asAdmin("PUT", "settings", { ...settings, templates: { ...settings.templates, assignment: "Tanpa tautan" } })).status).toBe(422);
    expect((await asAdmin("PUT", "settings", { ...settings, min_description_chars: 60 })).status).toBe(200);
    expect(await submit()).toMatchObject({ status: 422, error: { message: "Minimal 60 karakter" } });
  });

  it("validates accounts, limits login attempts and ends sessions", async () => {
    const account = { name: "Tiga", email: "tiga@kato.test", whatsapp: "081234567892", password: "rahasia-panjang", signup_code: "kode-uji" };
    const register = async (change: object) => (await call("POST", "/api/v1/admin/auth/register", { json: { ...account, ...change } })).status;
    expect([await register({ password: "pendek" }), await register({ email: "sup@kato.test" })]).toEqual([422, 422]);

    const login = (email: string, password: string) => call("POST", "/api/v1/admin/auth/login", { json: { email, password } });
    for (let i = 0; i < 10; i++) expect((await login("asing@kato.test", "salah-terus")).status).toBe(422);
    expect((await login("asing@kato.test", "salah-terus")).status).toBe(429);

    await env.DB.prepare("UPDATE sessions SET expires_at = ?").bind(new Date(Date.now() - 1000).toISOString()).run();
    expect((await asAdmin("GET", "me")).status).toBe(401);
    cookie = (await login("sup@kato.test", "rahasia-panjang")).headers.get("set-cookie")!.split(";")[0]!;
    expect((await asAdmin("GET", "me")).status).toBe(200);
    expect((await asAdmin("POST", "auth/logout")).status).toBe(204);
    expect((await asAdmin("GET", "me")).status).toBe(401);
  });
});
