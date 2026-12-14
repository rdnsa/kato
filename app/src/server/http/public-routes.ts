/** Health probes and the anonymous reporter API. */
import { invalid } from "../domain/errors";
import { clientIp, readUpload, type Upload, UUID } from "./request";
import { json } from "./respond";
import type { Route, Services } from "./router";

/** Reporter upload, keyed by the scanned QR or by a toilet picked from the list. */
async function report(app: Services, request: Request, target: { qrToken: string } | { toiletId: string }, upload?: Upload) {
  const form = upload ?? (await readUpload(request));
  const clientRequestId = form.text("client_request_id").trim();
  if (!new RegExp(`^${UUID}$`).test(clientRequestId)) throw invalid("client_request_id", "format tidak valid");
  const photo = await form.requirePhoto();
  return app.reports.submitReport({
    ...target,
    description: form.text("description"),
    photo,
    deviceId: form.text("device_id"),
    clientRequestId: clientRequestId.toLowerCase(),
    clientIp: clientIp(request),
  });
}

export const publicRoutes: Route[] = [
  ["GET", /^\/api\/health$/, async () => new Response("ok")],
  [
    "GET",
    /^\/api\/ready$/,
    async ({ app }) => {
      try {
        await app.ping();
        return new Response("ready");
      } catch (e) {
        console.error(`readiness check failed: ${String(e)}`);
        return new Response("database unavailable", { status: 503 });
      }
    },
  ],
  [
    "GET",
    /^\/api\/v1\/toilets\/([^/]+)$/,
    async ({ app, params }) => json(await app.reports.toiletForQr(params[0]!), 200, { "cache-control": "public, max-age=60" }),
  ],
  ["GET", /^\/api\/v1\/toilets$/, async ({ app }) => json(await app.reports.publicToilets(), 200, { "cache-control": "public, max-age=60" })],
  ["POST", /^\/api\/v1\/toilets\/([^/]+)\/reports$/, async ({ app, params, request }) => json(await report(app, request, { qrToken: params[0]! }), 201)],
  [
    "POST",
    /^\/api\/v1\/reports$/,
    async ({ app, request }) => {
      const form = await readUpload(request);
      return json(await report(app, request, { toiletId: form.text("toilet_id").trim() }, form), 201);
    },
  ],
  ["GET", /^\/api\/v1\/reports\/([^/]+)$/, async ({ app, params }) => json(await app.reports.publicTicketStatus(params[0]!))],
];
