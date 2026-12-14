import type { components } from "../../shared/api-contract";
import { invalid } from "./errors";
import { isOneOf, requiredText } from "./validation";

export type ToiletKind = components["schemas"]["ToiletKind"];

export interface Toilet {
  id: string;
  area_id: string;
  building: string;
  floor: number;
  kind: ToiletKind;
  label: string;
  qr_token: string;
  is_active: boolean;
  created_at: string;
}

export interface Area {
  id: string;
  name: string;
  created_at: string;
}

export const TOILET_KINDS: Record<ToiletKind, string> = {
  male: "Laki-laki",
  female: "Perempuan",
  accessible: "Disabilitas",
  guest: "Tamu",
  unisex: "Gabungan",
};

/** "Gedung C · Lt 4 · Laki-laki · WC 2": the kind is included because a floor often has a men's and a women's "WC 1". */
export const locationLabel = (building: string, floor: number, kind: ToiletKind, label: string) =>
  `${building} · Lt ${floor} · ${TOILET_KINDS[kind]} · ${label}`;

export const toiletLocation = (t: Pick<Toilet, "building" | "floor" | "kind" | "label">) => locationLabel(t.building, t.floor, t.kind, t.label);

export function validateToilet(input: { building: unknown; floor: unknown; kind: unknown; label: unknown }) {
  const floor = Number(input.floor);
  if (!Number.isInteger(floor) || floor < -5 || floor > 50) throw invalid("floor", "lantai di luar rentang wajar");
  if (!isOneOf(TOILET_KINDS, input.kind)) throw invalid("kind", "peruntukan tidak dikenal");
  return {
    building: requiredText("building", input.building, 80),
    floor,
    kind: input.kind,
    label: requiredText("label", input.label, 80),
  };
}
