/** Staff, supervisors and their Telegram connections. */
import { invalid } from "../../domain/errors";
import type { Staff, Supervisor } from "../../domain/people";
import type { TelegramOwner } from "../crypto";
import { bool, isUniqueViolation, json, type Row, type Sql } from "./sql";

const toStaff = (r: Row): Staff => ({ ...(r as unknown as Staff), is_active: bool(r.is_active), area_ids: json<string[]>(r.area_ids, []) });

const STAFF_SELECT = `SELECT s.id, s.name, s.whatsapp, s.telegram_chat_id, s.is_active, s.created_at,
  (SELECT json_group_array(area_id) FROM (SELECT area_id FROM staff_areas WHERE staff_id = s.id ORDER BY area_id)) AS area_ids
  FROM staff s`;

export class People {
  constructor(private readonly sql: Sql) {}

  async staffList() {
    return (await this.sql.all<Row>(`${STAFF_SELECT} ORDER BY s.name`)).map(toStaff);
  }

  async staff(id: string) {
    const row = await this.sql.first<Row>(`${STAFF_SELECT} WHERE s.id = ?`, id);
    return row && toStaff(row);
  }

  /** Staff who can receive a task: active, in the area and connected to Telegram. */
  async reachableStaffForArea(areaId: string) {
    const rows = await this.sql.all<Row>(
      `${STAFF_SELECT} WHERE s.is_active = 1 AND s.telegram_chat_id IS NOT NULL AND s.id IN (SELECT staff_id FROM staff_areas WHERE area_id = ?) ORDER BY s.name`,
      areaId,
    );
    return rows.map(toStaff);
  }

  async saveStaff(s: Staff, isNew: boolean) {
    const d1 = this.sql.d1;
    const write = isNew
      ? d1
          .prepare("INSERT INTO staff (id, name, whatsapp, is_active, created_at) VALUES (?, ?, ?, ?, ?)")
          .bind(s.id, s.name, s.whatsapp, s.is_active ? 1 : 0, s.created_at)
      : d1.prepare("UPDATE staff SET name = ?, whatsapp = ?, is_active = ? WHERE id = ?").bind(s.name, s.whatsapp, s.is_active ? 1 : 0, s.id);
    await d1.batch([
      write,
      d1.prepare("DELETE FROM staff_areas WHERE staff_id = ?").bind(s.id),
      ...s.area_ids.map((area) => d1.prepare("INSERT INTO staff_areas (staff_id, area_id) VALUES (?, ?)").bind(s.id, area)),
    ]);
  }

  supervisors() {
    return this.sql.all<Supervisor>("SELECT * FROM supervisors ORDER BY name");
  }

  supervisor(id: string) {
    return this.sql.first<Supervisor>("SELECT * FROM supervisors WHERE id = ?", id);
  }

  supervisorByEmail(email: string) {
    return this.sql.first<Supervisor>("SELECT * FROM supervisors WHERE lower(email) = lower(?)", email);
  }

  supervisorByChat(chatId: string) {
    return this.sql.first<Supervisor>("SELECT * FROM supervisors WHERE telegram_chat_id = ? ORDER BY created_at LIMIT 1", chatId);
  }

  async insertSupervisor(s: Supervisor) {
    try {
      await this.sql.run(
        "INSERT INTO supervisors (id, name, email, whatsapp, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        s.id, s.name, s.email, s.whatsapp, s.password_hash, s.created_at,
      );
    } catch (e) {
      if (isUniqueViolation(e)) throw invalid("email", "e-mail sudah terdaftar");
      throw e;
    }
  }

  /** Connects the chat unless another one already is; returns the person and the chat now in force. */
  async linkTelegram(owner: TelegramOwner, id: string, chatId: string) {
    await this.sql.run(`UPDATE ${owner} SET telegram_chat_id = ? WHERE id = ? AND telegram_chat_id IS NULL`, chatId, id);
    return this.sql.first<{ name: string; telegram_chat_id: string }>(`SELECT name, telegram_chat_id FROM ${owner} WHERE id = ?`, id);
  }

  /** Sets the phone number of everyone connected on this chat; returns how many were updated. */
  async setPhoneByChat(chatId: string, phone: string) {
    const d1 = this.sql.d1;
    const results = await d1.batch(
      ["staff", "supervisors"].map((t) => d1.prepare(`UPDATE ${t} SET whatsapp = ? WHERE telegram_chat_id = ?`).bind(phone, chatId)),
    );
    return results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  }

  async unlinkTelegram(owner: TelegramOwner, id: string) {
    await this.sql.run(`UPDATE ${owner} SET telegram_chat_id = NULL WHERE id = ?`, id);
  }

  /** The person blocked the bot: everyone on this chat has to press Start again. */
  async forgetChat(chatId: string) {
    const d1 = this.sql.d1;
    await d1.batch(
      ["staff", "supervisors"].map((t) => d1.prepare(`UPDATE ${t} SET telegram_chat_id = NULL WHERE telegram_chat_id = ?`).bind(chatId)),
    );
  }
}
