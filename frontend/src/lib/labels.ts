import type { Schemas } from "../api/client";

export type Tone = "neutral" | "info" | "warning" | "success" | "danger";

/** Status labels match the backend's `TicketStatus::label_id` so Telegram, e-mail and web agree. */
export const TICKET_STATUS: Record<Schemas["TicketStatus"], { label: string; tone: Tone }> = {
  validating: { label: "Divalidasi", tone: "info" },
  rejected: { label: "Ditolak", tone: "danger" },
  duplicate: { label: "Duplikat", tone: "neutral" },
  awaiting_acceptance: { label: "Menunggu Petugas", tone: "warning" },
  escalated: { label: "Dieskalasi", tone: "danger" },
  in_progress: { label: "Dikerjakan", tone: "info" },
  resolved: { label: "Selesai", tone: "success" },
};

export const ISSUE_CATEGORY: Record<Schemas["IssueCategory"], string> = {
  dirty_floor: "Lantai kotor",
  wet_floor: "Lantai becek",
  odor: "Bau tidak sedap",
  no_soap: "Sabun habis",
  no_tissue: "Tisu habis",
  water_problem: "Gangguan air",
  clogged_toilet: "Kloset tersumbat/tidak bisa flush",
  broken_fixture: "Fasilitas rusak",
  trash_full: "Tempat sampah penuh",
  other: "Lainnya",
};

export const TOILET_KIND: Record<Schemas["ToiletKind"], string> = {
  male: "Laki-laki",
  female: "Perempuan",
  accessible: "Disabilitas",
  guest: "Tamu",
  unisex: "Gabungan",
};

export const ESCALATION_REASON: Record<Schemas["EscalationReason"], string> = {
  no_active_pic: "Tidak ada petugas aktif yang bisa dihubungi lewat Telegram",
  response_timeout: "PIC tidak merespons sebelum batas waktu",
  declined: "PIC menolak tugas",
  ai_unavailable: "Validasi AI tidak tersedia, perlu keputusan supervisor",
};

export const ASSIGNMENT_STATUS: Record<Schemas["AssignmentStatus"], { label: string; tone: Tone }> = {
  pending: { label: "Belum terkirim", tone: "warning" },
  notified: { label: "Terkirim", tone: "info" },
  accepted: { label: "Diterima", tone: "success" },
  expired: { label: "Lewat batas", tone: "danger" },
  declined: { label: "Ditolak", tone: "danger" },
  superseded: { label: "Dialihkan", tone: "neutral" },
  completed: { label: "Selesai", tone: "success" },
};

export const EVENT_KIND: Record<string, string> = {
  created: "Laporan masuk",
  validated: "Lolos validasi AI",
  rejected: "Ditolak saat validasi",
  marked_duplicate: "Ditandai duplikat",
  assigned: "Ditugaskan",
  notified: "Pesan Telegram terkirim",
  accepted: "Diterima petugas",
  declined: "Ditolak petugas",
  assignment_expired: "Petugas tidak merespons",
  escalated: "Dieskalasi ke supervisor",
  proof_rejected: "Foto bukti ditolak",
  resolved: "Selesai, bukti foto diterima",
};

export const ACTOR: Record<string, string> = {
  reporter: "Pelapor",
  system: "Sistem",
  staff: "Petugas",
  supervisor: "Supervisor",
};

export function toiletName(t: { building: string; floor: number; label: string; kind: Schemas["ToiletKind"] }) {
  return `Toilet ${TOILET_KIND[t.kind]} · ${t.label}`;
}

export function toiletPlace(t: { building: string; floor: number }) {
  return `${t.building} · Lt. ${t.floor}`;
}

/** Statuses a supervisor can still act on. */
export const OPEN_STATUSES: Schemas["TicketStatus"][] = ["validating", "awaiting_acceptance", "escalated", "in_progress"];
