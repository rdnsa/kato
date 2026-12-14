/** Operational settings, stored as append-only revisions (BR-30). */
import { DEFAULT_SETTINGS, type OperationalSettings, validateSettings } from "../../domain/settings";
import type { Sql } from "./sql";

export class SettingsRevisions {
  constructor(private readonly sql: Sql) {}

  async current(): Promise<OperationalSettings> {
    const row = await this.sql.first<{ value: string }>("SELECT value FROM settings_revisions ORDER BY id DESC LIMIT 1");
    if (!row) return DEFAULT_SETTINGS;
    try {
      return validateSettings(JSON.parse(row.value));
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  async save(settings: OperationalSettings, by: string, now: string) {
    await this.sql.run("INSERT INTO settings_revisions (value, created_by, created_at) VALUES (?, ?, ?)", JSON.stringify(settings), by, now);
  }
}
