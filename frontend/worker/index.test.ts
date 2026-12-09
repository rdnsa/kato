import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "./index";

const assets = { fetch: vi.fn(async () => new Response("asset")) };
const env = {
  ASSETS: assets,
  API_ORIGIN: "https://origin.test",
  CF_ACCESS_CLIENT_ID: "id",
  CF_ACCESS_CLIENT_SECRET: "secret",
} as unknown as Env;

function call(path: string, init?: RequestInit) {
  return worker.fetch(new Request(`https://kato.test${path}`, init) as never, env);
}

afterEach(() => vi.unstubAllGlobals());

describe("edge worker", () => {
  it("serves non-API paths from assets", async () => {
    expect(await (await call("/admin")).text()).toBe("asset");
  });

  it("forwards API calls with Access credentials and the real client IP", async () => {
    const upstream = vi.fn(async (_req: Request) => new Response("ok"));
    vi.stubGlobal("fetch", upstream);

    await call("/api/v1/reports/KTO-000001?x=1", {
      headers: { "CF-Connecting-IP": "203.0.113.9", "X-Client-IP": "1.1.1.1", Cookie: "kato_session=a" },
    });

    const forwarded = upstream.mock.calls[0]![0];
    expect(forwarded.url).toBe("https://origin.test/api/v1/reports/KTO-000001?x=1");
    expect(forwarded.headers.get("X-Client-IP")).toBe("203.0.113.9");
    expect(forwarded.headers.get("CF-Access-Client-Id")).toBe("id");
    expect(forwarded.headers.get("CF-Access-Client-Secret")).toBe("secret");
    expect(forwarded.headers.get("Cookie")).toBe("kato_session=a");
  });

  it("drops a spoofed client IP when the edge did not supply one", async () => {
    const upstream = vi.fn(async (_req: Request) => new Response("ok"));
    vi.stubGlobal("fetch", upstream);

    await call("/api/health", { headers: { "X-Client-IP": "1.1.1.1" } });

    expect(upstream.mock.calls[0]![0].headers.get("X-Client-IP")).toBeNull();
  });

  it("hides the internal webhook", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);

    expect((await call("/api/v1/webhooks/openwa", { method: "POST", body: "{}" })).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });
});
