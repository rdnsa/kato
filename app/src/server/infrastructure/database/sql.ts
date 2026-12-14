/** Query helpers and row decoding shared by the repositories. */
export type Value = string | number | null;
export type Row = Record<string, unknown>;

export const bool = (v: unknown) => v === 1 || v === true;
export const json = <T>(v: unknown, fallback: T): T => {
  try {
    return typeof v === "string" ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
export const isUniqueViolation = (e: unknown) => String(e).includes("UNIQUE constraint failed");

export class Sql {
  constructor(readonly d1: D1Database) {}

  async first<T>(sql: string, ...params: Value[]) {
    return (await this.d1.prepare(sql).bind(...params).first<T>()) ?? null;
  }

  async all<T>(sql: string, ...params: Value[]) {
    return (await this.d1.prepare(sql).bind(...params).all<T>()).results;
  }

  async run(sql: string, ...params: Value[]) {
    return this.d1.prepare(sql).bind(...params).run();
  }
}
