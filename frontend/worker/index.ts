/**
 * Edge entry point. Static assets never reach this code (see `run_worker_first`
 * in wrangler.jsonc); only `/api/*` requests do, and they are forwarded to the
 * VPS through the Cloudflare Tunnel hostname in `API_ORIGIN`.
 *
 * The origin hostname sits behind Cloudflare Access, so the service-token
 * headers added here are the only way in. That is also what makes the API's
 * trust in `X-Client-IP` safe: nobody else can set it.
 */
export interface Env {
  ASSETS: Fetcher;
  API_ORIGIN: string;
  CF_ACCESS_CLIENT_ID: string;
  CF_ACCESS_CLIENT_SECRET: string;
}

// OpenWA calls the webhook over the private Docker network; it has no business on the public edge.
const INTERNAL_PREFIXES = ["/api/v1/webhooks/"];

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (INTERNAL_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
      return new Response(null, { status: 404 });
    }

    const upstream = new Request(new URL(url.pathname + url.search, env.API_ORIGIN), request);
    const clientIp = request.headers.get("CF-Connecting-IP");
    if (clientIp) upstream.headers.set("X-Client-IP", clientIp);
    else upstream.headers.delete("X-Client-IP");
    upstream.headers.set("CF-Access-Client-Id", env.CF_ACCESS_CLIENT_ID);
    upstream.headers.set("CF-Access-Client-Secret", env.CF_ACCESS_CLIENT_SECRET);

    return fetch(upstream, { redirect: "manual" });
  },
} satisfies ExportedHandler<Env>;
