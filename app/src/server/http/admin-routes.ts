/** Supervisor API: auth, dashboard, master data and settings. Everything but login and register needs a session. */
import type { TicketFilter } from "../application/admin";
import type { RecapPeriod } from "../application/recap";
import { parseDate } from "../application/time";
import { invalid } from "../domain/errors";
import { isOneOf } from "../domain/validation";
import { clientIp, readJson, UUID } from "./request";
import { jpeg, json, noContent } from "./respond";
import type { Route } from "./router";
import { admin, expiredSessionCookie, sessionCookie } from "./session";

const RECAP_PERIODS: RecapPeriod[] = ["day", "week", "month"];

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

export const adminRoutes: Route[] = [
  // Supervisor auth
  [
    "POST",
    /^\/api\/v1\/admin\/auth\/login$/,
    async ({ app, request }) => {
      const body = await readJson<{ email: string; password: string }>(request);
      const { token, profile } = await app.auth.login(body.email, body.password, clientIp(request));
      return json(profile, 200, { "set-cookie": sessionCookie(token) });
    },
  ],
  ["POST", /^\/api\/v1\/admin\/auth\/register$/, async ({ app, request }) => json(await app.auth.registerSupervisor(await readJson(request)), 201)],
  [
    "POST",
    /^\/api\/v1\/admin\/auth\/logout$/,
    admin(async ({ app }, me) => {
      await app.auth.logout(me.token);
      return noContent({ "set-cookie": expiredSessionCookie });
    }),
  ],
  ["GET", /^\/api\/v1\/admin\/me$/, admin(async (_, me) => json(me.profile))],
  [
    "DELETE",
    /^\/api\/v1\/admin\/me\/telegram$/,
    admin(async ({ app }, me) => {
      await app.admin.disconnectSupervisorTelegram(me.profile.id);
      return noContent();
    }),
  ],

  // Dashboard
  ["GET", /^\/api\/v1\/admin\/summary$/, admin(async ({ app }) => json(await app.admin.summary()))],
  ["GET", /^\/api\/v1\/admin\/tickets$/, admin(async ({ app, url }) => json(await app.admin.listTickets(ticketFilter(url))))],
  ["GET", new RegExp(`^/api/v1/admin/tickets/(${UUID})$`), admin(async ({ app, params }) => json(await app.admin.ticketDetail(params[0]!)))],
  [
    "POST",
    new RegExp(`^/api/v1/admin/tickets/(${UUID})/reassign$`),
    admin(async ({ app, params, request }, me) => {
      const body = await readJson<{ staff_id: string }>(request);
      if (typeof body.staff_id !== "string") throw invalid("staff_id", "pilih petugas");
      await app.dispatch.reassignTicket(params[0]!, body.staff_id, me.profile.id);
      return noContent();
    }),
  ],
  ["GET", new RegExp(`^/api/v1/admin/photos/(${UUID})$`), admin(async ({ app, params }) => jpeg(await app.admin.photoBytes(params[0]!)))],
  ["GET", /^\/api\/v1\/admin\/recap$/, admin(async ({ app, url }) => json(await app.recaps.recap(...recapQuery(url))))],
  [
    "GET",
    /^\/api\/v1\/admin\/recap\/export$/,
    admin(async ({ app, url }) => {
      const { filename, bytes } = await app.recaps.recapExport(...recapQuery(url));
      return new Response(bytes, {
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": `attachment; filename="${filename}"`,
        },
      });
    }),
  ],

  // Master data
  ["GET", /^\/api\/v1\/admin\/areas$/, admin(async ({ app }) => json(await app.admin.listAreas()))],
  ["POST", /^\/api\/v1\/admin\/areas$/, admin(async ({ app, request }) => json(await app.admin.createArea((await readJson<{ name: string }>(request)).name), 201))],
  [
    "PUT",
    new RegExp(`^/api/v1/admin/areas/(${UUID})$`),
    admin(async ({ app, params, request }) => json(await app.admin.renameArea(params[0]!, (await readJson<{ name: string }>(request)).name))),
  ],
  ["GET", /^\/api\/v1\/admin\/toilets$/, admin(async ({ app }) => json(await app.admin.listToilets()))],
  ["POST", /^\/api\/v1\/admin\/toilets$/, admin(async ({ app, request }) => json(await app.admin.createToilet(await readJson(request)), 201))],
  ["PUT", new RegExp(`^/api/v1/admin/toilets/(${UUID})$`), admin(async ({ app, params, request }) => json(await app.admin.updateToilet(params[0]!, await readJson(request))))],
  ["POST", new RegExp(`^/api/v1/admin/toilets/(${UUID})/rotate-qr$`), admin(async ({ app, params }) => json(await app.admin.rotateToiletQr(params[0]!)))],
  ["GET", /^\/api\/v1\/admin\/staff$/, admin(async ({ app }) => json(await app.admin.listStaff()))],
  ["POST", /^\/api\/v1\/admin\/staff$/, admin(async ({ app, request }) => json(await app.admin.createStaff(await readJson(request)), 201))],
  ["PUT", new RegExp(`^/api/v1/admin/staff/(${UUID})$`), admin(async ({ app, params, request }) => json(await app.admin.updateStaff(params[0]!, await readJson(request))))],
  [
    "DELETE",
    new RegExp(`^/api/v1/admin/staff/(${UUID})/telegram$`),
    admin(async ({ app, params }) => {
      await app.admin.disconnectStaffTelegram(params[0]!);
      return noContent();
    }),
  ],

  // Settings
  ["GET", /^\/api\/v1\/admin\/settings$/, admin(async ({ app }) => json(await app.admin.settings()))],
  ["PUT", /^\/api\/v1\/admin\/settings$/, admin(async ({ app, request }, me) => json(await app.admin.updateSettings(await readJson(request), me.profile.id)))],
];
