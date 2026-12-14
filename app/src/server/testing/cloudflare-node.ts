/** Test stand-in for the Worker's `cloudflare:node` bridge: sends the request to the real Node server on that port. */
// Captured at import, before the tests stub the global fetch for Gemini and Telegram.
const realFetch = globalThis.fetch;

export async function handleAsNodeRequest(port: number, request: Request): Promise<Response> {
  const url = new URL(request.url);
  return realFetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, {
    method: request.method,
    headers: request.headers,
    body: request.body,
    redirect: "manual",
    duplex: "half",
  } as RequestInit);
}
