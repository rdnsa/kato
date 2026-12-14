/** Supervisor API: auth, dashboard, master data and settings. Everything but login and register needs a session. */
import express, { Router, type Request } from "express";
import type { TicketFilter } from "../application/admin";
import type { RecapPeriod } from "../application/recap";
import { parseDate } from "../application/time";
import { invalid } from "../domain/errors";
import { isOneOf } from "../domain/validation";
import { clientIp, readJson, UUID } from "./request";
import { sendJpeg } from "./respond";
import { expiredSessionCookie, requireSupervisor, sessionCookie } from "./session";

const RECAP_PERIODS: RecapPeriod[] = ["day", "week", "month"];

function recapQuery(query: URLSearchParams): [RecapPeriod, string] {
  const period = query.get("period");
  if (!isOneOf(RECAP_PERIODS, period)) throw invalid("period", "periode tidak dikenal");
  return [period, parseDate("date", query.get("date"))];
}

function ticketFilter(query: URLSearchParams): TicketFilter {
  const q = (name: string) => query.get(name)?.trim() || undefined;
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

/** The raw query string, read the same way as before Express (no array or nested parsing). */
const searchParams = (req: Request) => new URLSearchParams(req.originalUrl.split("?")[1] ?? "");

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const guard = requireSupervisor;

export const adminRoutes = Router()
  .use("/api/v1/admin", express.json({ type: () => true, limit: "1mb" }))
  // Ids that are not UUIDs match no route, as before.
  .param("id", (_req, res, next, id: string) => (UUID.test(id) ? next() : res.status(404).end()))

  // Supervisor auth
  .post("/api/v1/admin/auth/login", async (req, res) => {
    const body = readJson<{ email: string; password: string }>(req);
    const { token, profile } = await res.locals.app.auth.login(body.email, body.password, clientIp(req));
    res.set("set-cookie", sessionCookie(token)).json(profile);
  })
  .post("/api/v1/admin/auth/register", async (req, res) => {
    res.status(201).json(await res.locals.app.auth.registerSupervisor(readJson(req)));
  })
  .post("/api/v1/admin/auth/logout", guard, async (_req, res) => {
    await res.locals.app.auth.logout(res.locals.supervisor.token);
    res.set("set-cookie", expiredSessionCookie).status(204).end();
  })
  .get("/api/v1/admin/me", guard, (_req, res) => {
    res.json(res.locals.supervisor.profile);
  })
  .delete("/api/v1/admin/me/telegram", guard, async (_req, res) => {
    await res.locals.app.admin.disconnectSupervisorTelegram(res.locals.supervisor.profile.id);
    res.status(204).end();
  })

  // Dashboard
  .get("/api/v1/admin/summary", guard, async (_req, res) => {
    res.json(await res.locals.app.admin.summary());
  })
  .get("/api/v1/admin/tickets", guard, async (req, res) => {
    res.json(await res.locals.app.admin.listTickets(ticketFilter(searchParams(req))));
  })
  .get("/api/v1/admin/tickets/:id", guard, async (req, res) => {
    res.json(await res.locals.app.admin.ticketDetail(req.params.id));
  })
  .post("/api/v1/admin/tickets/:id/reassign", guard, async (req, res) => {
    const body = readJson<{ staff_id: string }>(req);
    if (typeof body.staff_id !== "string") throw invalid("staff_id", "pilih petugas");
    await res.locals.app.dispatch.reassignTicket(req.params.id, body.staff_id, res.locals.supervisor.profile.id);
    res.status(204).end();
  })
  .get("/api/v1/admin/photos/:id", guard, async (req, res) => {
    sendJpeg(res, await res.locals.app.admin.photoBytes(req.params.id));
  })
  .get("/api/v1/admin/recap", guard, async (req, res) => {
    res.json(await res.locals.app.recaps.recap(...recapQuery(searchParams(req))));
  })
  .get("/api/v1/admin/recap/export", guard, async (req, res) => {
    const { filename, bytes } = await res.locals.app.recaps.recapExport(...recapQuery(searchParams(req)));
    res.set({ "content-type": XLSX, "content-disposition": `attachment; filename="${filename}"` }).send(Buffer.from(bytes));
  })

  // Master data
  .get("/api/v1/admin/areas", guard, async (_req, res) => {
    res.json(await res.locals.app.admin.listAreas());
  })
  .post("/api/v1/admin/areas", guard, async (req, res) => {
    res.status(201).json(await res.locals.app.admin.createArea(readJson<{ name: string }>(req).name));
  })
  .put("/api/v1/admin/areas/:id", guard, async (req, res) => {
    res.json(await res.locals.app.admin.renameArea(req.params.id, readJson<{ name: string }>(req).name));
  })
  .get("/api/v1/admin/toilets", guard, async (_req, res) => {
    res.json(await res.locals.app.admin.listToilets());
  })
  .post("/api/v1/admin/toilets", guard, async (req, res) => {
    res.status(201).json(await res.locals.app.admin.createToilet(readJson(req)));
  })
  .put("/api/v1/admin/toilets/:id", guard, async (req, res) => {
    res.json(await res.locals.app.admin.updateToilet(req.params.id, readJson(req)));
  })
  .post("/api/v1/admin/toilets/:id/rotate-qr", guard, async (req, res) => {
    res.json(await res.locals.app.admin.rotateToiletQr(req.params.id));
  })
  .get("/api/v1/admin/staff", guard, async (_req, res) => {
    res.json(await res.locals.app.admin.listStaff());
  })
  .post("/api/v1/admin/staff", guard, async (req, res) => {
    res.status(201).json(await res.locals.app.admin.createStaff(readJson(req)));
  })
  .put("/api/v1/admin/staff/:id", guard, async (req, res) => {
    res.json(await res.locals.app.admin.updateStaff(req.params.id, readJson(req)));
  })
  .delete("/api/v1/admin/staff/:id/telegram", guard, async (req, res) => {
    await res.locals.app.admin.disconnectStaffTelegram(req.params.id);
    res.status(204).end();
  })

  // Settings
  .get("/api/v1/admin/settings", guard, async (_req, res) => {
    res.json(await res.locals.app.admin.settings());
  })
  .put("/api/v1/admin/settings", guard, async (req, res) => {
    res.json(await res.locals.app.admin.updateSettings(readJson(req), res.locals.supervisor.profile.id));
  });
