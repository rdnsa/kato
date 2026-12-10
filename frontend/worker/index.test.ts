// End-to-end through the HTTP router against local D1/R2 (Miniflare); outbound fetches are stubbed.
import { readdirSync, readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Env } from "./api/env";
import worker from "./index";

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
  reply_markup?: { inline_keyboard: { text: string; callback_data: string }[][] };
}
const sent: Sent[] = [];
const blocked = new Set<string>();
const messages = (from = 0) => sent.slice(from).filter((m) => m.method === "sendMessage");
const buttons = (m: Sent) => m.reply_markup?.inline_keyboard.flat().map((b) => b.text) ?? [];

const hook = (update: unknown, secret = "hook-secret") =>
  call("POST", "/api/v1/webhooks/telegram", { json: update, headers: { "x-telegram-bot-api-secret-token": secret } });
const start = (chat: number, link: string) =>
  hook({ message: { message_id: 1, text: `/start ${link.split("start=")[1]}`, chat: { id: chat, type: "private" } } });
const tap = (chat: number, message: number, option: number) =>
  hook({ callback_query: { id: "cb", data: String(option), message: { message_id: message, chat: { id: chat, type: "private" } } } });
let geminiAnswer: Record<string, unknown> = {};
const mailed: string[][] = [];

function stubOutbound() {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("generativelanguage.googleapis.com")) {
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
  for (const file of readdirSync("migrations").sort()) {
    await env.DB.batch(statements(readFileSync(`migrations/${file}`, "utf8")).map((s) => env.DB.prepare(s)));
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
    await start(999, sri.telegram_link);
    expect(messages().at(-1)!.text).toContain("akun Telegram lain");

    const me = await json<{ telegram_link: string }>(await call("GET", "/api/v1/admin/me", { headers: { cookie } }));
    await start(500, me.telegram_link);
    expect(await json(await call("GET", "/api/v1/admin/me", { headers: { cookie } }))).toMatchObject({ telegram_connected: true });
  });

  it("takes a report, validates it with AI and notifies the PIC", async () => {
    geminiAnswer = { relevant: true, reason: "Lantai basah.", duplicate_of: null, categories: ["wet_floor"], task_suggestion: "Pel lantai." };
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
    expect(status).toMatchObject({ status: "awaiting_acceptance", location: "Gedung C · Lt 2 · Perempuan · WC 1" });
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

  it("escalates to supervisors when the area has no active PIC", async () => {
    const headers = { cookie };
    const area = await json<{ id: string }>(await call("POST", "/api/v1/admin/areas", { headers, json: { name: "Gedung H" } }));
    const toilet = await json<{ report_url: string }>(
      await call("POST", "/api/v1/admin/toilets", { headers, json: { area_id: area.id, building: "Gedung H", floor: 1, kind: "male", label: "WC 1" } }),
    );
    geminiAnswer = { relevant: true, reason: "Bau.", duplicate_of: null, categories: ["odor"], task_suggestion: "Siram dan semprot pewangi." };
    const form = new FormData();
    form.set("description", "Bau sekali sejak pagi, tolong dibersihkan");
    form.set("device_id", "device-87654321");
    form.set("client_request_id", "0b3c2d1e-4f5a-4b6c-8d7e-9f0a1b2c3d4e");
    form.set("photo", new File([fakeJpeg(3)], "foto.jpg"));
    const before = sent.length;
    await call("POST", `/api/v1/toilets/${toilet.report_url.split("/r/")[1]}/reports`, { form });
    expect(await json(await call("GET", "/api/v1/reports/KTO-000002"))).toMatchObject({ status: "escalated" });
    const escalation = messages(before)[0]!;
    expect(escalation).toMatchObject({ chat_id: "500", text: expect.stringContaining("Tidak ada petugas aktif") });
    expect(escalation.text).toMatch(/https:\/\/kato\.test\/admin\/tiket\/[\w-]{36}/);
    // Miranda never pressed Start, so only Sri is offered.
    expect(buttons(escalation)).toEqual(["Sri"]);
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

    geminiAnswer = { relevant: true, reason: "Sabun habis.", duplicate_of: null, categories: ["supplies"], task_suggestion: "Isi sabun." };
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
});
