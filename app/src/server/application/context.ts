/** What every use case shares: configuration, storage, the clock and lookups that fail as `not_found`. */
import type { Env } from "../config/env";
import { AppError, isFailure, notFound } from "../domain/errors";
import type { Photo } from "../domain/ticket";
import { sha256Hex } from "../infrastructure/crypto";
import type { Db } from "../infrastructure/database/db";
import { checkJpeg } from "../infrastructure/jpeg";
import { Telegram } from "../infrastructure/telegram";

const CONFLICT_RETRIES = 3;

export class AppContext {
  constructor(
    readonly env: Env,
    readonly db: Db,
    readonly clock: () => number = Date.now,
  ) {}

  now() {
    return new Date(this.clock()).toISOString();
  }

  link(path: string) {
    return `${this.env.PUBLIC_BASE_URL.replace(/\/$/, "")}${path}`;
  }

  get telegram() {
    return new Telegram(this.env);
  }

  /** Sends to a connected chat; null when the person blocked the bot, which also disconnects them. */
  async message(chatId: string, text: string, buttons?: string[]) {
    const id = await this.telegram.send(chatId, text, buttons);
    if (id === null) await this.db.people.forgetChat(chatId);
    return id;
  }

  settings() {
    return this.db.settings.current();
  }

  async limit(key: string, max: number, windowSecs: number) {
    const now = this.clock();
    const hit = await this.db.sessions.hitRateLimit(key, new Date(now).toISOString(), new Date(now + windowSecs * 1000).toISOString());
    if (hit.count > max) {
      throw new AppError({ kind: "rate_limited", retryAfterSecs: Math.max(1, Math.ceil((Date.parse(hit.reset_at) - now) / 1000)) });
    }
  }

  /** Retries a read-modify-commit when another writer changed the ticket in between. */
  async retrying(attempt: () => Promise<void>) {
    for (let i = 0; i < CONFLICT_RETRIES; i++) {
      try {
        return await attempt();
      } catch (e) {
        if (!isFailure(e, "conflict")) throw e;
      }
    }
    throw new AppError({ kind: "conflict" });
  }

  async findToilet(id: string) {
    const toilet = await this.db.places.toilet(id);
    if (!toilet) throw notFound("toilet");
    return toilet;
  }

  async findStaff(id: string) {
    const staff = await this.db.people.staff(id);
    if (!staff) throw notFound("staff");
    return staff;
  }

  async findTicket(id: string) {
    const ticket = await this.db.tickets.get(id);
    if (!ticket) throw notFound("ticket");
    return ticket;
  }

  async storePhoto(upload: Uint8Array): Promise<Photo> {
    const { jpeg, width, height } = checkJpeg(upload);
    const id = crypto.randomUUID();
    const now = this.now();
    const key = `${now.slice(0, 4)}/${now.slice(5, 7)}/${id}.jpg`;
    await this.env.PHOTOS.put(key, jpeg, { httpMetadata: { contentType: "image/jpeg" } });
    return { id, storage_key: key, sha256: await sha256Hex(upload), width, height, size_bytes: jpeg.length, created_at: now };
  }

  async photoBytes(id: string) {
    const photo = await this.db.tickets.photo(id);
    const object = photo && (await this.env.PHOTOS.get(photo.storage_key));
    if (!object) throw notFound("photo");
    return new Uint8Array(await object.arrayBuffer());
  }
}
