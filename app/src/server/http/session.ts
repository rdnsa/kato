/** The supervisor session cookie and the guard for admin routes. */
import type { RequestHandler } from "express";
import { AppError } from "../domain/errors";

const SESSION_COOKIE = "kato_session";

const sessionToken = (cookieHeader: string | undefined) =>
  cookieHeader
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1) || null;

/** HttpOnly + SameSite=Lax keeps the cookie away from scripts and cross-site form posts. */
export const sessionCookie = (token: string) => `${SESSION_COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Lax`;

export const expiredSessionCookie = `${SESSION_COOKIE}=; Path=/api; Max-Age=0`;

/** Admin routes: what follows runs only for a logged-in supervisor, available as `res.locals.supervisor`. */
export const requireSupervisor: RequestHandler = async (req, res, next) => {
  const token = sessionToken(req.get("cookie"));
  if (!token) throw new AppError({ kind: "unauthorized" });
  res.locals.supervisor = { token, profile: await res.locals.app.auth.authenticate(token) };
  next();
};
