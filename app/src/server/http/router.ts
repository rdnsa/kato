/** Matches `/api/*` requests to routes, maps failures to the error envelope and adds security headers. */
import type { Admin } from "../application/admin";
import type { Auth } from "../application/auth";
import type { Dispatch } from "../application/dispatch";
import type { Jobs } from "../application/jobs";
import type { Recaps } from "../application/recap";
import type { Reports } from "../application/reports";
import type { Tasks } from "../application/tasks";
import type { TelegramBot } from "../application/telegram-bot";
import type { Env } from "../config/env";
import { AppError } from "../domain/errors";
import { errorResponse, internalError } from "./respond";

export interface Services {
  reports: Reports;
  tasks: Tasks;
  dispatch: Dispatch;
  telegramBot: TelegramBot;
  auth: Auth;
  admin: Admin;
  recaps: Recaps;
  jobs: Jobs;
  /** One database round trip, for the readiness probe. */
  ping: () => Promise<unknown>;
}

export interface Context {
  request: Request;
  url: URL;
  params: string[];
  env: Env;
  app: Services;
  ctx: ExecutionContext;
}

export type Handler = (c: Context) => Promise<Response>;
export type Route = [method: string, pattern: RegExp, handler: Handler];

const SECURITY_HEADERS = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY" };

export async function handleApi(routes: Route[], request: Request, env: Env, app: Services, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  let response: Response;
  const matches = routes.filter(([, pattern]) => pattern.test(url.pathname));
  const route = matches.find(([method]) => method === request.method);
  if (!route) {
    response = matches.length ? new Response(null, { status: 405, headers: { allow: matches.map(([m]) => m).join(", ") } }) : new Response(null, { status: 404 });
  } else {
    const params = route[1].exec(url.pathname)!.slice(1).map(decodeURIComponent);
    try {
      response = await route[2]({ request, url, params, env, app, ctx });
    } catch (e) {
      if (e instanceof AppError) response = errorResponse(e.failure);
      else {
        console.error(`${request.method} ${url.pathname} failed:`, e);
        response = internalError();
      }
    }
    // Writes enqueue jobs (AI validation, Telegram); start them now instead of waiting for the cron.
    if (request.method !== "GET") ctx.waitUntil(app.jobs.drain(3, 25_000).catch((e) => console.error("job drain failed:", e)));
  }
  const headers = new Headers(response.headers);
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}
