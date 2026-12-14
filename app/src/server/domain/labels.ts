import type { EscalationReason, IssueCategory, TicketStatus } from "./ticket";

export const ISSUE_CATEGORIES: Record<IssueCategory, string> = {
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

export const STATUS_LABELS: Record<TicketStatus, string> = {
  validating: "Divalidasi",
  rejected: "Ditolak",
  duplicate: "Duplikat",
  awaiting_acceptance: "Menunggu Petugas",
  escalated: "Dieskalasi",
  in_progress: "Dikerjakan",
  resolved: "Selesai",
};

export const ESCALATION_LABELS: Record<EscalationReason, string> = {
  no_active_pic: "Tidak ada petugas aktif yang bisa dihubungi lewat Telegram",
  response_timeout: "PIC tidak merespons sebelum batas waktu",
  declined: "PIC menolak tugas",
  ai_unavailable: "Validasi AI tidak tersedia, perlu keputusan supervisor",
};
