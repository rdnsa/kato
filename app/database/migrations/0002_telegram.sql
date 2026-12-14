-- Telegram replaces WhatsApp. A chat id is stored once the person opens their personal link and
-- presses Start; until then the bot cannot message them. `whatsapp` stays as the contact number.
ALTER TABLE staff ADD COLUMN telegram_chat_id TEXT;
ALTER TABLE supervisors ADD COLUMN telegram_chat_id TEXT;

-- Messages with buttons. message_id is now "<chat id>:<message id>", recipient the chat id.
ALTER TABLE wa_prompts RENAME TO prompts;
DROP INDEX wa_prompts_ticket_idx;
CREATE INDEX prompts_ticket_idx ON prompts (ticket_id);
