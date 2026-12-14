/**
 * One Worker serves the SPA and the KATO API. Static assets never reach this code (see
 * `run_worker_first` in wrangler.jsonc); `/api/*` requests are routed below, and the cron trigger
 * drains the job queue and schedules the monthly recap.
 */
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
import { adminRoutes } from "./http/admin-routes";
import { publicRoutes } from "./http/public-routes";
import { handleApi, type Services } from "./http/router";
import { taskRoutes } from "./http/task-routes";
import { telegramRoutes } from "./http/telegram-webhook";
import { Db } from "./infrastructure/database/db";

const routes = [...publicRoutes, ...taskRoutes, ...telegramRoutes, ...adminRoutes];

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

export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    return handleApi(routes, request, env, services(env).app, ctx);
  },

  async scheduled(controller, env) {
    const { ctx, app } = services(env);
    await app.jobs.scheduleDueReports().catch((e) => console.error("scheduling the monthly report failed:", e));
    await app.jobs.drain(20, 50_000);
    if (new Date(controller.scheduledTime).getUTCMinutes() === 0) await ctx.db.jobs.prune(ctx.now());
  },
} satisfies ExportedHandler<Env>;
