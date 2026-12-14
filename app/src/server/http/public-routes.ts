/** Health probes and the anonymous reporter API. */
import { Router, type Request } from "express";
import { invalid } from "../domain/errors";
import type { Services } from "./app";
import { sendJpeg } from "./respond";
import { clientIp, readUpload, type Upload, UUID } from "./request";

/** Reporter upload, keyed by the scanned QR or by a toilet picked from the list. */
async function report(app: Services, req: Request, target: { qrToken: string } | { toiletId: string }, upload?: Upload) {
  const form = upload ?? (await readUpload(req));
  const clientRequestId = form.text("client_request_id").trim();
  if (!UUID.test(clientRequestId)) throw invalid("client_request_id", "format tidak valid");
  const photo = await form.requirePhoto();
  return app.reports.submitReport({
    ...target,
    description: form.text("description"),
    photo,
    deviceId: form.text("device_id"),
    clientRequestId: clientRequestId.toLowerCase(),
    clientIp: clientIp(req),
  });
}

const PUBLIC_CACHE = "public, max-age=60";

export const publicRoutes = Router()
  .get("/api/health", (_req, res) => {
    res.type("text/plain").send("ok");
  })
  .get("/api/ready", async (_req, res) => {
    try {
      await res.locals.app.ping();
      res.type("text/plain").send("ready");
    } catch (e) {
      console.error(`readiness check failed: ${String(e)}`);
      res.status(503).type("text/plain").send("database unavailable");
    }
  })
  .get("/api/v1/toilets", async (_req, res) => {
    const body = await res.locals.app.reports.publicToilets();
    res.set("cache-control", PUBLIC_CACHE).json(body);
  })
  .get("/api/v1/toilets/:qr", async (req, res) => {
    const body = await res.locals.app.reports.toiletForQr(req.params.qr);
    res.set("cache-control", PUBLIC_CACHE).json(body);
  })
  .post("/api/v1/toilets/:qr/reports", async (req, res) => {
    res.status(201).json(await report(res.locals.app, req, { qrToken: req.params.qr }));
  })
  .post("/api/v1/reports", async (req, res) => {
    const form = await readUpload(req);
    res.status(201).json(await report(res.locals.app, req, { toiletId: form.text("toilet_id").trim() }, form));
  })
  .get("/api/v1/reports/:number", async (req, res) => {
    res.json(await res.locals.app.reports.publicTicketStatus(req.params.number, req.get("x-device-id")));
  })
  .get("/api/v1/reports/:number/photo", async (req, res) => {
    sendJpeg(res, await res.locals.app.reports.reportPhoto(req.params.number, req.get("x-device-id") ?? ""));
  });
