import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const memory = new Map<string, unknown>();
vi.mock("idb-keyval", () => ({
  createStore: () => ({}),
  set: async (key: string, value: unknown) => void memory.set(key, value),
  del: async (key: string) => void memory.delete(key),
  entries: async () => [...memory.entries()],
}));

const { flushPendingReports, pendingReports, submitReport } = await import("./offline-queue");

const report = (id: string, queuedAt = 1) => ({
  clientRequestId: id,
  qrToken: "qr-1",
  description: "Lantai basah dan sabun habis",
  deviceId: "device",
  photo: new Blob(["jpeg"], { type: "image/jpeg" }),
  queuedAt,
});

const ok = (number: string) =>
  new Response(JSON.stringify({ ticket_number: number, status: "validating" }), { status: 201 });
const rejected = () =>
  new Response(JSON.stringify({ error: { code: "validation", message: "Deskripsi terlalu pendek." } }), {
    status: 422,
  });

beforeEach(() => memory.clear());
afterEach(() => vi.unstubAllGlobals());

describe("offline report queue", () => {
  it("parks a report when the network is down", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    expect(await submitReport(report("a"))).toEqual({ kind: "queued" });
    expect((await pendingReports()).map((r) => r.clientRequestId)).toEqual(["a"]);
  });

  it("does not queue a report the server rejected", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(rejected()));

    await expect(submitReport(report("a"))).rejects.toThrow("Deskripsi terlalu pendek.");
    expect(await pendingReports()).toEqual([]);
  });

  it("flushes in order, drops final rejections, and stops at the first network failure", async () => {
    await submitReportOffline(report("first", 1));
    await submitReportOffline(report("second", 2));
    await submitReportOffline(report("third", 3));

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok("KTO-000001"))
        .mockResolvedValueOnce(rejected())
        .mockRejectedValueOnce(new TypeError("offline")),
    );

    const result = await flushPendingReports();

    expect(result.sent.map((r) => r.ticket_number)).toEqual(["KTO-000001"]);
    expect(result.failed.map((f) => f.report.clientRequestId)).toEqual(["second"]);
    expect((await pendingReports()).map((r) => r.clientRequestId)).toEqual(["third"]);
  });
});

async function submitReportOffline(r: ReturnType<typeof report>) {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  await submitReport(r);
}
