/** Incoming Telegram updates: `/start` links, a shared phone number, and button taps. */
import { AppError, isFailure, ruleError } from "../domain/errors";
import { STATUS_LABELS } from "../domain/labels";
import { parsePhone } from "../domain/people";
import { verifyTelegramLink } from "../infrastructure/crypto";
import type { Prompt, PromptOption } from "../infrastructure/database/prompts";
import { SHARE_PHONE_LABEL, type TelegramUpdate } from "../infrastructure/telegram";
import type { AppContext } from "./context";
import type { Dispatch } from "./dispatch";

export class TelegramBot {
  constructor(
    private readonly ctx: AppContext,
    private readonly dispatch: Dispatch,
  ) {}

  /** `/start <payload>` from someone's personal link connects their chat. */
  async connectTelegram(chatId: string, payload: string) {
    const link = await verifyTelegramLink(this.ctx.env.APP_SECRET, payload);
    const person = link && (await this.ctx.db.people.linkTelegram(link.owner, link.id, chatId));
    let text: string;
    if (!person) text = "Ini bot Kato Report. Untuk menerima pesan, buka link Telegram pribadi Anda dari supervisor.";
    else if (person.telegram_chat_id !== chatId) text = `Link ${person.name} sudah terhubung ke akun Telegram lain. Minta supervisor memutuskannya dulu.`;
    else {
      const what = link!.owner === "staff" ? "Tugas kebersihan" : "Tiket yang perlu keputusan supervisor";
      return this.ctx.telegram.phoneKeyboard(
        chatId,
        `Halo ${person.name}, Telegram Anda sudah terhubung. ${what} akan dikirim ke chat ini.\n\nTekan *${SHARE_PHONE_LABEL}* di bawah agar nomor HP Anda di Kato Report sama dengan nomor Telegram ini.`,
        true,
      );
    }
    await this.ctx.message(chatId, text);
  }

  /** The connected person shared their own Telegram number: it replaces the phone number on file. */
  async saveTelegramPhone(chatId: string, phone: string) {
    let number: string;
    try {
      number = parsePhone(phone);
    } catch {
      return this.ctx.telegram.phoneKeyboard(chatId, "Nomor ini tidak dapat dipakai. Nomor HP Anda di Kato Report tidak diubah.", false);
    }
    const updated = await this.ctx.db.people.setPhoneByChat(chatId, number);
    const text = updated
      ? `Nomor HP Anda di Kato Report sekarang +${number}.`
      : "Telegram ini belum terhubung ke Kato Report. Buka link pribadi dari supervisor dulu.";
    return this.ctx.telegram.phoneKeyboard(chatId, text, false);
  }

  /** Applies a button tap. The prompt is looked up by chat, so only its recipient can answer it. */
  async handleTap(tap: Extract<TelegramUpdate, { type: "tap" }>) {
    const prompt = await this.ctx.db.prompts.get(`${tap.chatId}:${tap.messageId}`);
    const option = prompt?.options[tap.option];
    if (!prompt || !option) return this.ctx.telegram.answerTap(tap.callbackId, "Tombol ini sudah tidak berlaku.");
    if (!(await this.ctx.db.prompts.markAnswered(prompt.message_id, this.ctx.now()))) {
      return this.ctx.telegram.answerTap(tap.callbackId, "Pesan ini sudah dijawab.");
    }
    let reply: string;
    try {
      reply = await this.applyTap(prompt, option);
    } catch (e) {
      if (isFailure(e, "rule") || isFailure(e, "gone")) {
        reply = await this.staleReply(prompt, e);
      } else {
        await this.ctx.db.prompts.reopen(prompt.message_id);
        if (!(e instanceof AppError) || e.failure.kind !== "validation") throw e;
        return this.ctx.telegram.answerTap(tap.callbackId, `Tidak bisa diteruskan: ${e.failure.message}.`);
      }
    }
    await this.ctx.telegram.answerTap(tap.callbackId, reply);
    await this.ctx.telegram.removeButtons(tap.chatId, tap.messageId);
  }

  private async applyTap(prompt: Prompt, option: PromptOption) {
    const action = option.action;
    if (action.type === "reassign") {
      const supervisor = await this.ctx.db.people.supervisorByChat(prompt.recipient);
      if (!supervisor) return "Telegram ini tidak lagi terhubung ke akun supervisor.";
      const ticket = await this.ctx.findTicket(prompt.ticket_id);
      // Another supervisor, or the dashboard, may have handed it on already.
      if (ticket.status !== "escalated") throw ruleError("invalid_transition");
      await this.dispatch.reassignTicket(ticket.id, action.staff_id, supervisor.id);
      return `Tugas diteruskan ke ${option.label}.`;
    }
    if (action.type === "accept") {
      await this.dispatch.acceptAssignment(prompt.assignment_id!);
      return "Tugas Anda terima. Link foto bukti dikirim ke chat ini.";
    }
    await this.dispatch.declineAssignment(prompt.assignment_id!);
    return "Baik, tugas diteruskan ke supervisor.";
  }

  private async staleReply(prompt: Prompt, e: AppError) {
    const ticket = await this.ctx.findTicket(prompt.ticket_id);
    return e.failure.kind === "rule" && e.failure.rule === "deadline_passed"
      ? `Batas waktu konfirmasi tiket ${ticket.number} sudah lewat. Tugas diteruskan ke supervisor.`
      : `Tiket ${ticket.number} sudah ditangani atau diteruskan. Status terkini: ${STATUS_LABELS[ticket.status]}.`;
  }
}
