/**
 * One Worker serves the SPA and the KATO API. Static assets never reach this code (see
 * `run_worker_first` in wrangler.jsonc); `/api/*` requests go to the Express app in `http/app.ts`
 * through Cloudflare's Node HTTP bridge, and the cron trigger drains the job queue and schedules
 * the monthly recap.
 */
import { handleAsNodeRequest } from "cloudflare:node";
import { Admin } from "./application/admin";
import { AiValidation } from "./application/ai-validation";
import { Auth } from "./application/auth";
import { AppContext } from "./application/context";
import { Dispatch } from "./application/dispatch";
import { Jobs } from "./application/jobs";
import { Recaps } from "./application/recap";
import { Reports } from "./application/reports";
import { Tasks } from "./application/tasks";
import { TelegramBot } from "./application/telegram-bot";
import type { Env } from "./config/env";
import { createApi, type Services } from "./http/app";
import { Db } from "./infrastructure/database/db";

function services(env: Env) {
  const db = new Db(env.DB);
  const ctx = new AppContext(env, db);
  const dispatch = new Dispatch(ctx);
  const recaps = new Recaps(ctx);
  const app: Services = {
    reports: new Reports(ctx),
    tasks: new Tasks(ctx, dispatch),
    dispatch,
    telegramBot: new TelegramBot(ctx, dispatch),
    auth: new Auth(ctx),
    admin: new Admin(ctx),
    recaps,
    jobs: new Jobs(ctx, new AiValidation(ctx), dispatch, recaps),
    ping: () => db.ping(),
  };
  return { ctx, app };
}

/** The Express server, started on the first API request; the port is virtual inside the Worker. */
let apiPort: Promise<number> | undefined;

function startApi(env: Env) {
  return (apiPort ??= new Promise((resolve, reject) => {
    const server = createApi(env, (e) => services(e).app).listen(0);
    const ready = () => resolve((server.address() as { port: number }).port);
    if (server.listening) ready();
    else server.once("listening", ready).once("error", reject);
  }));
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const response = await handleAsNodeRequest(await startApi(env), request);
    // Writes enqueue jobs (AI validation, Telegram); start them now instead of waiting for the cron.
    if (request.method !== "GET") ctx.waitUntil(services(env).app.jobs.drain(3, 25_000).catch((e) => console.error("job drain failed:", e)));
    return response;
  },

  async scheduled(controller, env) {
    const { ctx, app } = services(env);
    await app.jobs.scheduleDueReports().catch((e) => console.error("scheduling the monthly report failed:", e));
    await app.jobs.drain(20, 50_000);
    if (new Date(controller.scheduledTime).getUTCMinutes() === 0) await ctx.db.jobs.prune(ctx.now());
  },
} satisfies ExportedHandler<Env>;
