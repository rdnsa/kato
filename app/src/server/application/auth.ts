/** Supervisor accounts and sessions (FR-13, BR-05, BR-06). */
import type { components } from "../../shared/api-contract";
import { AppError, invalid, notFound } from "../domain/errors";
import { parseEmail, parsePhone, type Supervisor, validatePassword } from "../domain/people";
import { requiredText } from "../domain/validation";
import { constantTimeEqualText, DUMMY_PASSWORD_HASH, fingerprint, hashPassword, randomToken, sha256Hex, verifyPassword } from "../infrastructure/crypto";
import type { AppContext } from "./context";
import { supervisorProfile } from "./people";

type S = components["schemas"];

const LOGIN_WINDOW_SECS = 15 * 60;
const LOGIN_ATTEMPTS_PER_EMAIL = 10;
const LOGIN_ATTEMPTS_PER_IP = 30;
/** BR-05: supervisors are signed out after 30 idle minutes. */
const SESSION_IDLE_MS = 30 * 60_000;

export class Auth {
  constructor(private readonly ctx: AppContext) {}

  async registerSupervisor(input: Partial<S["RegisterSupervisor"]>) {
    const expected = this.ctx.env.SUPERVISOR_SIGNUP_CODE?.trim();
    if (!expected) throw notFound("registration");
    if (!constantTimeEqualText(String(input.signup_code ?? "").trim(), expected)) throw invalid("signup_code", "kode pendaftaran salah");
    const email = parseEmail(input.email);
    validatePassword(input.password);
    const supervisor: Supervisor = {
      id: crypto.randomUUID(),
      name: requiredText("name", input.name, 80),
      email,
      whatsapp: parsePhone(input.whatsapp),
      telegram_chat_id: null,
      password_hash: await hashPassword(String(input.password)),
      created_at: this.ctx.now(),
    };
    await this.ctx.db.people.insertSupervisor(supervisor);
    return supervisorProfile(this.ctx.env, supervisor);
  }

  async login(emailInput: unknown, password: unknown, clientIp: string | null) {
    const mismatch = () => invalid("credentials", "Email atau kata sandi tidak cocok");
    let email: string;
    try {
      email = parseEmail(emailInput);
    } catch {
      throw mismatch();
    }
    await this.ctx.limit(`login:email:${await fingerprint(this.ctx.env.APP_SECRET, email)}`, LOGIN_ATTEMPTS_PER_EMAIL, LOGIN_WINDOW_SECS);
    if (clientIp) await this.ctx.limit(`login:ip:${clientIp}`, LOGIN_ATTEMPTS_PER_IP, LOGIN_WINDOW_SECS);
    const supervisor = await this.ctx.db.people.supervisorByEmail(email);
    // Verify against a dummy hash when the account is missing so timing does not reveal it.
    const matches = await verifyPassword(String(password ?? ""), supervisor?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!supervisor || !matches) throw mismatch();
    const token = randomToken();
    await this.ctx.db.sessions.create(await sha256Hex(token), supervisor.id, new Date(this.ctx.clock() + SESSION_IDLE_MS).toISOString());
    return { token, profile: await supervisorProfile(this.ctx.env, supervisor) };
  }

  /** Resolves a session cookie and slides its idle timeout. */
  async authenticate(token: string) {
    const id = await this.ctx.db.sessions.touch(await sha256Hex(token), this.ctx.now(), new Date(this.ctx.clock() + SESSION_IDLE_MS).toISOString());
    const supervisor = id && (await this.ctx.db.people.supervisor(id));
    if (!supervisor) throw new AppError({ kind: "unauthorized" });
    return supervisorProfile(this.ctx.env, supervisor);
  }

  async logout(token: string) {
    await this.ctx.db.sessions.delete(await sha256Hex(token));
  }
}
