import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { photoUrl, type Schemas } from "../../api/client";
import { meQuery } from "./queries";
import { formatDateTime } from "../../lib/format";
import { ESCALATION_REASON, ISSUE_CATEGORY, TICKET_STATUS, toiletName, toiletPlace, type Tone } from "../../lib/labels";
import { Badge } from "../../components/ui";

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  const { data: me } = useSuspenseQuery(meQuery);
  return (
    <div className="mt-6">
      <h1 className="text-display font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-muted">Masuk sebagai {me.name} · Supervisor</p>
      {children && <div className="mt-5">{children}</div>}
    </div>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mt-8 mb-3 flex items-center justify-between gap-3">
      <h2 className="text-heading font-semibold">{children}</h2>
      {aside}
    </div>
  );
}

export function StatusBadge({ status }: { status: Schemas["TicketStatus"] }) {
  const s = TICKET_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/** Figma "Ticket Card": number, time, status, place, complaint, who handles it. */
export function TicketCard({ ticket }: { ticket: Schemas["TicketListItem"] }) {
  return (
    <Link
      to="/admin/tiket/$id"
      params={{ id: ticket.id }}
      className="flex gap-4 glass rounded-card p-4 transition-[border-color] duration-200 hover:border-primary/40"
    >
      <img
        src={photoUrl(ticket.report_photo_id)}
        alt={`Foto keluhan ${ticket.number}`}
        loading="lazy"
        className="size-20 shrink-0 rounded-xl border border-line bg-ink/5 object-cover sm:size-24"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm">
            <span className="font-semibold tabular">{ticket.number}</span> <span className="text-muted">{formatDateTime(ticket.created_at)}</span>
          </p>
          <StatusBadge status={ticket.status} />
        </div>
        <p className="mt-1.5 font-semibold">{toiletName(ticket.toilet)}</p>
        <p className="text-xs text-muted">{toiletPlace(ticket.toilet)}</p>
        <p className="mt-2 line-clamp-2 text-sm">{ticket.description}</p>
        {ticket.issue_categories.length > 0 && <p className="mt-1.5 text-xs text-muted">Kategori: {ticket.issue_categories.map((c) => ISSUE_CATEGORY[c]).join(", ")}</p>}
        {ticket.task_suggestion && (
          <p className="mt-2 rounded-lg bg-primary-tint/60 px-3 py-2 text-xs leading-relaxed">
            <span className="font-semibold text-primary">Saran untuk petugas: </span>
            {ticket.task_suggestion}
          </p>
        )}
        <p className="mt-1.5 text-xs text-muted">PIC: {ticket.staff_name ?? "–"}</p>
        {ticket.status === "escalated" && ticket.escalation_reason && (
          <p className="mt-1.5 text-xs font-medium text-danger">{ESCALATION_REASON[ticket.escalation_reason]}</p>
        )}
      </div>
    </Link>
  );
}

const DOT: Record<Tone, string> = {
  neutral: "bg-muted",
  info: "bg-primary",
  warning: "bg-warning-tint",
  success: "bg-success",
  danger: "bg-danger",
};

/** Figma "Stat Card": the dot repeats the status colour used by the matching badge. */
export function StatTile({ label, value, note, tone = "neutral" }: { label: string; value: ReactNode; note?: string; tone?: Tone }) {
  return (
    <div className="rounded-lg bg-ink/[0.035] p-3.5">
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <span className={`size-1.5 rounded-full ${DOT[tone]}`} aria-hidden />
        {label}
      </p>
      <p className="mt-1 text-[28px] leading-tight font-semibold tracking-[-0.02em] tabular">{value}</p>
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}

/** Horizontal bars for small categorical counts; the label carries the number too. */
export function Bars({ rows, empty }: { rows: { label: string; value: number; flagged?: boolean }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className={r.flagged ? "font-semibold text-danger" : undefined}>{r.label}</span>
            <span className="font-semibold tabular">{r.value}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-ink/[0.06]">
            <div
              className={`h-2 rounded-full transition-[width] duration-500 ${r.flagged ? "bg-danger" : "bg-primary"}`}
              style={{ width: `${(r.value / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
