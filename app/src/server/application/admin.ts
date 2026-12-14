/** Dashboard and master data (FR-13, FR-15, BR-26, BR-29, BR-30). */
import type { components } from "../../shared/api-contract";
import { invalid, notFound } from "../domain/errors";
import { type Staff, parsePhone, validateAreaIds } from "../domain/people";
import { type Toilet, validateToilet } from "../domain/places";
import { type OperationalSettings, validateSettings } from "../domain/settings";
import { requiredText } from "../domain/validation";
import { randomToken } from "../infrastructure/crypto";
import type { AppContext } from "./context";
import { staffView } from "./people";
import { DAY_MS, WIB_MS } from "./time";

type S = components["schemas"];

const MAX_PAGE_SIZE = 100;

export interface TicketFilter {
  status?: string;
  building?: string;
  toilet_id?: string;
  from?: string;
  to?: string;
  search?: string;
  page: number;
  per_page: number;
}

export class Admin {
  constructor(private readonly ctx: AppContext) {}

  settings() {
    return this.ctx.settings();
  }

  photoBytes(id: string) {
    return this.ctx.photoBytes(id);
  }

  summary() {
    const todayStart = Math.floor((this.ctx.clock() + WIB_MS) / DAY_MS) * DAY_MS - WIB_MS;
    return this.ctx.db.readModels.summary(new Date(todayStart).toISOString(), new Date(todayStart - 7 * DAY_MS).toISOString());
  }

  listTickets(f: TicketFilter) {
    return this.ctx.db.readModels.listTickets({ ...f, page: Math.max(1, f.page), per_page: Math.min(Math.max(1, f.per_page), MAX_PAGE_SIZE) });
  }

  async ticketDetail(id: string) {
    const detail = await this.ctx.db.readModels.ticketDetail(id);
    if (!detail) throw notFound("ticket");
    return detail;
  }

  async listAreas(): Promise<S["AreaDto"][]> {
    return (await this.ctx.db.places.areas()).map(({ id, name }) => ({ id, name }));
  }

  async createArea(name: unknown): Promise<S["AreaDto"]> {
    const area = { id: crypto.randomUUID(), name: requiredText("name", name, 80), created_at: this.ctx.now() };
    await this.ctx.db.places.saveArea(area, true);
    return { id: area.id, name: area.name };
  }

  async renameArea(id: string, name: unknown): Promise<S["AreaDto"]> {
    const area = await this.ctx.db.places.area(id);
    if (!area) throw notFound("area");
    area.name = requiredText("name", name, 80);
    await this.ctx.db.places.saveArea(area, false);
    return { id: area.id, name: area.name };
  }

  private toiletDto(t: Toilet): S["ToiletDto"] {
    const { id, area_id, building, floor, kind, label, is_active } = t;
    return { id, area_id, building, floor, kind, label, is_active, report_url: this.ctx.link(`/r/${t.qr_token}`) };
  }

  async listToilets() {
    return (await this.ctx.db.places.toilets()).map((t) => this.toiletDto(t));
  }

  private async requireArea(id: unknown) {
    if (typeof id !== "string" || !(await this.ctx.db.places.area(id))) throw invalid("area_id", "wilayah tidak ditemukan");
    return id;
  }

  async createToilet(input: Partial<S["ToiletRequest"]>) {
    const area_id = await this.requireArea(input.area_id);
    const toilet: Toilet = {
      id: crypto.randomUUID(),
      area_id,
      ...validateToilet(input as S["ToiletRequest"]),
      qr_token: randomToken(),
      is_active: input.is_active ?? true,
      created_at: this.ctx.now(),
    };
    await this.ctx.db.places.saveToilet(toilet, true);
    return this.toiletDto(toilet);
  }

  async updateToilet(id: string, input: Partial<S["ToiletRequest"]>) {
    const area_id = await this.requireArea(input.area_id);
    const toilet = { ...(await this.ctx.findToilet(id)), area_id, ...validateToilet(input as S["ToiletRequest"]), is_active: input.is_active ?? true };
    await this.ctx.db.places.saveToilet(toilet, false);
    return this.toiletDto(toilet);
  }

  /** Issues a new QR code; the old printed code stops working immediately (BR-01, BR-02). */
  async rotateToiletQr(id: string) {
    const toilet = { ...(await this.ctx.findToilet(id)), qr_token: randomToken() };
    await this.ctx.db.places.saveToilet(toilet, false);
    return this.toiletDto(toilet);
  }

  async listStaff() {
    return Promise.all((await this.ctx.db.people.staffList()).map((s) => staffView(this.ctx.env, s)));
  }

  private async staffFields(input: Partial<S["StaffRequest"]>) {
    const area_ids = validateAreaIds(input.area_ids);
    const known = new Set((await this.ctx.db.places.areas()).map((a) => a.id));
    if (!area_ids.every((id) => known.has(id))) throw invalid("area_ids", "wilayah tidak ditemukan");
    return { name: requiredText("name", input.name, 80), whatsapp: parsePhone(input.whatsapp), area_ids, is_active: input.is_active ?? true };
  }

  async createStaff(input: Partial<S["StaffRequest"]>) {
    const staff: Staff = { id: crypto.randomUUID(), ...(await this.staffFields(input)), telegram_chat_id: null, created_at: this.ctx.now() };
    await this.ctx.db.people.saveStaff(staff, true);
    return staffView(this.ctx.env, staff);
  }

  async updateStaff(id: string, input: Partial<S["StaffRequest"]>) {
    const fields = await this.staffFields(input);
    const staff = { ...(await this.ctx.findStaff(id)), ...fields };
    await this.ctx.db.people.saveStaff(staff, false);
    return staffView(this.ctx.env, staff);
  }

  async updateSettings(input: unknown, by: string): Promise<OperationalSettings> {
    const settings = validateSettings(input);
    await this.ctx.db.settings.save(settings, by, this.ctx.now());
    return settings;
  }

  async disconnectStaffTelegram(id: string) {
    await this.ctx.findStaff(id);
    await this.ctx.db.people.unlinkTelegram("staff", id);
  }

  disconnectSupervisorTelegram(id: string) {
    return this.ctx.db.people.unlinkTelegram("supervisors", id);
  }
}
