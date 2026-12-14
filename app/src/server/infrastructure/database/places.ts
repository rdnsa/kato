import { invalid } from "../../domain/errors";
import type { Area, Toilet } from "../../domain/places";
import { bool, isUniqueViolation, type Row, type Sql } from "./sql";

const toToilet = (r: Row): Toilet => ({ ...(r as unknown as Toilet), is_active: bool(r.is_active) });

export class Places {
  constructor(private readonly sql: Sql) {}

  async toilet(id: string) {
    const row = await this.sql.first<Row>("SELECT * FROM toilets WHERE id = ?", id);
    return row && toToilet(row);
  }

  async toiletByQr(qrToken: string) {
    const row = await this.sql.first<Row>("SELECT * FROM toilets WHERE qr_token = ?", qrToken);
    return row && toToilet(row);
  }

  async toilets() {
    return (await this.sql.all<Row>("SELECT * FROM toilets ORDER BY building, floor, label")).map(toToilet);
  }

  async saveToilet(t: Toilet, isNew: boolean) {
    const duplicate = "toilet dengan gedung, lantai, peruntukan dan zona ini sudah ada";
    try {
      if (isNew) {
        await this.sql.run(
          "INSERT INTO toilets (id, area_id, building, floor, kind, label, qr_token, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          t.id, t.area_id, t.building, t.floor, t.kind, t.label, t.qr_token, t.is_active ? 1 : 0, t.created_at,
        );
      } else {
        await this.sql.run(
          "UPDATE toilets SET area_id = ?, building = ?, floor = ?, kind = ?, label = ?, qr_token = ?, is_active = ? WHERE id = ?",
          t.area_id, t.building, t.floor, t.kind, t.label, t.qr_token, t.is_active ? 1 : 0, t.id,
        );
      }
    } catch (e) {
      if (isUniqueViolation(e)) throw invalid("label", duplicate);
      throw e;
    }
  }

  areas() {
    return this.sql.all<Area>("SELECT id, name, created_at FROM areas ORDER BY name");
  }

  area(id: string) {
    return this.sql.first<Area>("SELECT id, name, created_at FROM areas WHERE id = ?", id);
  }

  async saveArea(a: Area, isNew: boolean) {
    try {
      if (isNew) await this.sql.run("INSERT INTO areas (id, name, created_at) VALUES (?, ?, ?)", a.id, a.name, a.created_at);
      else await this.sql.run("UPDATE areas SET name = ? WHERE id = ?", a.name, a.id);
    } catch (e) {
      if (isUniqueViolation(e)) throw invalid("name", "nama area sudah dipakai");
      throw e;
    }
  }
}
