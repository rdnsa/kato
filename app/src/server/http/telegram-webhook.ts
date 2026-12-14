/** Telegram bot: `/start` links, shared contacts and button taps; everything else is acknowledged and ignored. */
import express, { Router } from "express";
import { constantTimeEqualText } from "../infrastructure/crypto";
import { parseTelegramUpdate } from "../infrastructure/telegram";

export const telegramRoutes = Router().post("/api/v1/webhooks/telegram", express.text({ type: () => true, limit: "1mb" }), async (req, res) => {
  const { app, env } = res.locals;
  const secret = env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !constantTimeEqualText(req.get("x-telegram-bot-api-secret-token") ?? "", secret)) {
    console.warn("rejected Telegram webhook with a bad secret");
    res.status(401).end();
    return;
  }
  const update = parseTelegramUpdate(typeof req.body === "string" ? req.body : "");
  if (!update) {
    res.status(204).end();
    return;
  }
  try {
    if (update.type === "start") await app.telegramBot.connectTelegram(update.chatId, update.payload);
    else if (update.type === "contact") await app.telegramBot.saveTelegramPhone(update.chatId, update.phone);
    else await app.telegramBot.handleTap(update);
    res.status(204).end();
  } catch (e) {
    // Telegram retries the delivery.
    console.warn(`handling a Telegram update failed: ${String(e)}`);
    res.status(503).end();
  }
});
