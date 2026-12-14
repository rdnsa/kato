/** The supervisor session cookie and the guard for admin routes. */
import { AppError } from "../domain/errors";
import type { Context, Handler } from "./router";

const SESSION_COOKIE = "kato_session";

const sessionToken = (request: Request) =>
  request.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1) || null;

/** HttpOnly + SameSite=Lax keeps the cookie away from scripts and cross-site form posts. */
export const sessionCookie = (token: string) => `${SESSION_COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Lax`;

export const expiredSessionCookie = `${SESSION_COOKIE}=; Path=/api; Max-Age=0`;

async function currentSupervisor(c: Context) {
  const token = sessionToken(c.request);
  if (!token) throw new AppError({ kind: "unauthorized" });
  return { token, profile: await c.app.auth.authenticate(token) };
}

/** Admin routes: the handler runs only for a logged-in supervisor. */
export const admin =
  (handler: (c: Context, me: Awaited<ReturnType<typeof currentSupervisor>>) => Promise<Response>): Handler =>
  async (c) =>
    handler(c, await currentSupervisor(c));
