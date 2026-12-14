/** API views of staff and supervisors, with the personal link that connects their Telegram. */
import type { components } from "../../shared/api-contract";
import type { Env } from "../config/env";
import type { Staff, Supervisor } from "../domain/people";
import { signTelegramLink, type TelegramOwner } from "../infrastructure/crypto";

type S = components["schemas"];

async function telegramFields(env: Env, owner: TelegramOwner, p: Staff | Supervisor) {
  const payload = await signTelegramLink(env.APP_SECRET, owner, p.id);
  return { telegram_connected: p.telegram_chat_id !== null, telegram_link: `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=${payload}` };
}

export async function supervisorProfile(env: Env, s: Supervisor): Promise<S["SupervisorProfile"]> {
  return { id: s.id, name: s.name, email: s.email, whatsapp: s.whatsapp, ...(await telegramFields(env, "supervisors", s)) };
}

export async function staffView(env: Env, s: Staff): Promise<S["StaffView"]> {
  return { id: s.id, name: s.name, whatsapp: s.whatsapp, area_ids: s.area_ids, is_active: s.is_active, ...(await telegramFields(env, "staff", s)) };
}
