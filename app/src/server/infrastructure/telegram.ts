/** Telegram Bot API: tasks and escalations go out as messages with buttons; updates come in by webhook. */
import type { Env } from "../config/env";
import { unavailable } from "../domain/errors";

export type TelegramUpdate =
  | { type: "start"; chatId: string; payload: string }
  | { type: "tap"; callbackId: string; chatId: string; messageId: number; option: number }
  | { type: "contact"; chatId: string; phone: string };

/** `/start`, button taps and a shared own phone number in private chats; every other update yields null. */
export function parseTelegramUpdate(body: string): TelegramUpdate | null {
  type Message = {
    message_id?: unknown;
    text?: unknown;
    chat?: { id?: unknown; type?: unknown };
    from?: { id?: unknown };
    contact?: { phone_number?: unknown; user_id?: unknown };
  };
  let update: { message?: Message; callback_query?: { id?: unknown; data?: unknown; message?: Message } } | null;
  try {
    update = JSON.parse(body);
  } catch {
    return null;
  }
  const tap = update?.callback_query;
  const message = tap ? tap.message : update?.message;
  if (message?.chat?.type !== "private" || typeof message.chat.id !== "number") return null;
  const chatId = String(message.chat.id);
  if (tap) {
    if (typeof tap.id !== "string" || typeof message.message_id !== "number" || !/^\d{1,2}$/.test(String(tap.data))) return null;
    return { type: "tap", callbackId: tap.id, chatId, messageId: message.message_id, option: Number(tap.data) };
  }
  // Only the sender's own card counts: a forwarded contact belongs to someone else.
  const contact = message.contact;
  if (contact) {
    const own = typeof contact.user_id === "number" && contact.user_id === message.from?.id;
    return own && typeof contact.phone_number === "string" ? { type: "contact", chatId, phone: contact.phone_number } : null;
  }
  const start = typeof message.text === "string" ? /^\/start(?:\s+(\S+))?\s*$/.exec(message.text) : null;
  return start && { type: "start", chatId, payload: start[1] ?? "" };
}

/** Escapes the text for Telegram's HTML mode and turns the templates' `*bold*` into tags. */
export const telegramHtml = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\*([^*\n]+)\*/g, "<b>$1</b>");

export const SHARE_PHONE_LABEL = "Bagikan nomor HP";

export class Telegram {
  constructor(private readonly env: Env) {}

  private async call(method: string, body: unknown) {
    const token = this.env.TELEGRAM_BOT_TOKEN;
    if (!token) throw unavailable("telegram", "TELEGRAM_BOT_TOKEN is not set");
    let response: Response;
    try {
      response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      // The URL holds the bot token and errors end up in logs and the jobs table.
      throw unavailable("telegram", `${method}: ${String(e).replaceAll(token, "***")}`);
    }
    const payload = (await response.json().catch(() => null)) as { result?: unknown; description?: string } | null;
    return { status: response.status, ok: response.ok, result: payload?.result, description: payload?.description ?? "" };
  }

  /** Returns the message id, or null when this person blocked the bot or deleted the account. */
  async send(chatId: string, text: string, buttons: string[] = []): Promise<number | null> {
    const { ok, status, result, description } = await this.call("sendMessage", {
      chat_id: chatId,
      text: telegramHtml(text),
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...(buttons.length && { reply_markup: { inline_keyboard: buttons.map((label, i) => [{ text: label, callback_data: String(i) }]) } }),
    });
    if (status === 403 || (status === 400 && description.includes("chat not found"))) return null;
    const id = (result as { message_id?: unknown } | undefined)?.message_id;
    if (!ok || typeof id !== "number") throw unavailable("telegram", `sendMessage: HTTP ${status} ${description}`);
    return id;
  }

  /** Shows a one-time "share my number" button under the chat; `done` removes it again. */
  async phoneKeyboard(chatId: string, text: string, show: boolean) {
    const { ok, status, description } = await this.call("sendMessage", {
      chat_id: chatId,
      text: telegramHtml(text),
      parse_mode: "HTML",
      reply_markup: show
        ? { keyboard: [[{ text: SHARE_PHONE_LABEL, request_contact: true }]], resize_keyboard: true, one_time_keyboard: true }
        : { remove_keyboard: true },
    });
    if (!ok && status !== 403) throw unavailable("telegram", `sendMessage: HTTP ${status} ${description}`);
  }

  /** Stops the button's spinner with a popup. The decision is already saved, so failures are only logged. */
  async answerTap(callbackId: string, text: string) {
    await this.call("answerCallbackQuery", { callback_query_id: callbackId, text: text.slice(0, 200), show_alert: true }).catch((e) =>
      console.warn(`answering a button tap failed: ${String(e)}`),
    );
  }

  async removeButtons(chatId: string, messageId: number) {
    await this.call("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId }).catch((e) => console.warn(`removing buttons failed: ${String(e)}`));
  }
}
