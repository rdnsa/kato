import { json, type Row, type Sql } from "./sql";

export type PromptAction = { type: "accept" } | { type: "decline" } | { type: "reassign"; staff_id: string };
export interface PromptOption {
  label: string;
  action: PromptAction;
}

/** A Telegram message whose buttons wait for a tap. */
export interface Prompt {
  /** `<chat id>:<message id>`; Telegram numbers messages per chat. */
  message_id: string;
  ticket_id: string;
  assignment_id: string | null;
  recipient: string;
  options: PromptOption[];
  answered_at: string | null;
  created_at: string;
}

const toPrompt = (r: Row): Prompt => ({ ...(r as unknown as Prompt), options: json<PromptOption[]>(r.options, []) });

export class Prompts {
  constructor(private readonly sql: Sql) {}

  async insert(p: Prompt) {
    await this.sql.run(
      `INSERT INTO prompts (message_id, ticket_id, assignment_id, recipient, options, answered_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (message_id) DO NOTHING`,
      p.message_id, p.ticket_id, p.assignment_id, p.recipient, JSON.stringify(p.options), p.answered_at, p.created_at,
    );
  }

  async get(messageId: string) {
    const row = await this.sql.first<Row>("SELECT * FROM prompts WHERE message_id = ?", messageId);
    return row && toPrompt(row);
  }

  /** False when another tap already answered the prompt. */
  async markAnswered(messageId: string, at: string) {
    const result = await this.sql.run("UPDATE prompts SET answered_at = ? WHERE message_id = ? AND answered_at IS NULL", at, messageId);
    return result.meta.changes === 1;
  }

  /** Lets the person tap again after a failure that changed nothing. */
  async reopen(messageId: string) {
    await this.sql.run("UPDATE prompts SET answered_at = NULL WHERE message_id = ?", messageId);
  }
}
