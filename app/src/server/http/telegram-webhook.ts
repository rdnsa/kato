import { constantTimeEqualText } from "../infrastructure/crypto";
import { parseTelegramUpdate } from "../infrastructure/telegram";
import { noContent } from "./respond";
import type { Route } from "./router";

/** Telegram bot: `/start` links and button taps; everything else is acknowledged and ignored. */
export const telegramRoutes: Route[] = [
  [
    "POST",
    /^\/api\/v1\/webhooks\/telegram$/,
    async ({ app, env, request }) => {
      const secret = env.TELEGRAM_WEBHOOK_SECRET;
      if (!secret || !constantTimeEqualText(request.headers.get("x-telegram-bot-api-secret-token") ?? "", secret)) {
        console.warn("rejected Telegram webhook with a bad secret");
        return new Response(null, { status: 401 });
      }
      const update = parseTelegramUpdate(await request.text());
      if (!update) return noContent();
      try {
        if (update.type === "start") await app.telegramBot.connectTelegram(update.chatId, update.payload);
        else if (update.type === "contact") await app.telegramBot.saveTelegramPhone(update.chatId, update.phone);
        else await app.telegramBot.handleTap(update);
        return noContent();
      } catch (e) {
        // Telegram retries the delivery.
        console.warn(`handling a Telegram update failed: ${String(e)}`);
        return new Response(null, { status: 503 });
      }
    },
  ],
];
