/**
 * The Express app behind `/api/*`: security headers, the four route groups, and the mapping of
 * failures to the error envelope. Each request gets its own services in `res.locals.app`.
 */
import express, { type ErrorRequestHandler } from "express";
import type { Admin } from "../application/admin";
import type { Auth } from "../application/auth";
import type { Dispatch } from "../application/dispatch";
import type { Jobs } from "../application/jobs";
import type { Recaps } from "../application/recap";
import type { Reports } from "../application/reports";
import type { Tasks } from "../application/tasks";
import type { TelegramBot } from "../application/telegram-bot";
import type { Env } from "../config/env";
import { AppError, invalid } from "../domain/errors";
import { adminRoutes } from "./admin-routes";
import { publicRoutes } from "./public-routes";
import { sendFailure, sendInternalError } from "./respond";
import { taskRoutes } from "./task-routes";
import { telegramRoutes } from "./telegram-webhook";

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

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      app: Services;
      env: Env;
      supervisor: { token: string; profile: Awaited<ReturnType<Auth["authenticate"]>> };
    }
  }
}

const SECURITY_HEADERS = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY" };

export function createApi(env: Env, services: (env: Env) => Services) {
  const api = express();
  api.disable("x-powered-by");
  api.set("etag", false);

  api.use((_req, res, next) => {
    res.set({ "cache-control": "no-store", ...SECURITY_HEADERS });
    res.locals.env = env;
    res.locals.app = services(env);
    next();
  });
  api.use(publicRoutes, taskRoutes, telegramRoutes, adminRoutes);
  api.use((_req, res) => {
    res.status(404).end();
  });

  const onError: ErrorRequestHandler = (err, req, res, _next) => {
    if (err instanceof AppError) return sendFailure(res, err.failure);
    // Body-parser failures: malformed or oversized JSON.
    if (err?.type === "entity.parse.failed" || err?.type === "entity.too.large") return sendFailure(res, invalid("body", "format data tidak valid").failure);
    console.error(`${req.method} ${req.path} failed:`, err);
    sendInternalError(res);
  };
  api.use(onError);
  return api;
}
