import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { api, errorMessage, unwrap, type Schemas } from "../api/client";
import { AppHeader, BackNav, Footnote, Screen } from "../components/brand";
import { Badge, ButtonLink, Notice, Skeleton } from "../components/ui";
import { formatDateTime } from "../lib/format";
import { TICKET_STATUS } from "../lib/labels";

export const Route = createFileRoute("/s/$number")({
  component: ReportStatus,
});

const FINAL: Schemas["TicketStatus"][] = ["resolved", "rejected", "duplicate"];

/** Where the reporter lands after sending; it refreshes itself until the ticket is closed. */
function ReportStatus() {
  const navigate = useNavigate();
  const { number } = Route.useParams();
  const status = useQuery({
    queryKey: ["report-status", number],
    queryFn: () => unwrap(api.GET("/api/v1/reports/{number}", { params: { path: { number } } })),
    refetchInterval: (query) => (query.state.data && FINAL.includes(query.state.data.status) ? false : 15_000),
  });

  return (
    <Screen>
      <AppHeader action={<BackNav onBack={() => void navigate({ to: "/" })} />} />
      <main className="flex flex-1 flex-col pt-4">
        <p className="text-sm text-muted">Nomor laporan</p>
        <h1 className="text-display font-semibold tabular">{number}</h1>

        {status.isPending && <Skeleton className="mt-6 h-72" />}
        {status.isError && (
          <div className="mt-6">
            <Notice tone="danger">{errorMessage(status.error)}</Notice>
          </div>
        )}
        {status.data && <StatusBody ticket={status.data} />}

        <div className="mt-10 flex flex-col gap-3">
          <ButtonLink to="/scan" variant="secondary">
            Laporkan toilet lain
          </ButtonLink>
          <p className="text-center text-xs text-muted">Simpan atau tandai halaman ini untuk memantau laporanmu.</p>
        </div>
      </main>
      <Footnote />
    </Screen>
  );
}

function StatusBody({ ticket }: { ticket: Schemas["PublicTicketStatus"] }) {
  const current = TICKET_STATUS[ticket.status];
  const reached = {
    received: true,
    validated: ticket.status !== "validating",
    assigned: ["awaiting_acceptance", "escalated", "in_progress", "resolved"].includes(ticket.status),
    working: Boolean(ticket.accepted_at),
    done: ticket.status === "resolved",
  };

  return (
    <div className="mt-4 flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={current.tone}>{current.label}</Badge>
        <span className="text-sm text-muted">{ticket.location}</span>
      </div>

      {ticket.status === "rejected" && (
        <Notice tone="danger">
          <p className="font-semibold">Laporan tidak diteruskan</p>
          <p className="mt-0.5">{ticket.rejection_reason ?? "Foto atau deskripsi tidak menunjukkan masalah toilet."}</p>
        </Notice>
      )}
      {ticket.status === "duplicate" && ticket.parent_number && (
        <Notice tone="neutral">
          Masalah yang sama sudah dilaporkan dan sedang ditangani di{" "}
          <Link to="/s/$number" params={{ number: ticket.parent_number }} className="font-semibold underline">
            {ticket.parent_number}
          </Link>
          .
        </Notice>
      )}
      {ticket.status === "escalated" && (
        <Notice tone="warning">Supervisor kebersihan sedang menunjuk petugas untuk laporan ini.</Notice>
      )}

      {ticket.status !== "rejected" && ticket.status !== "duplicate" && (
        <ol className="flex flex-col" aria-label="Tahap penanganan">
          <Step done label="Laporan diterima" at={ticket.created_at} />
          <Step done={reached.validated} label="Diperiksa sistem" note="Foto dan deskripsi dicek otomatis" />
          <Step done={reached.assigned} label="Diteruskan ke petugas" note="Petugas area menerima pesan Telegram" />
          <Step done={reached.working} label="Sedang dikerjakan" at={ticket.accepted_at} />
          <Step done={reached.done} label="Selesai" at={ticket.resolved_at} last />
        </ol>
      )}
    </div>
  );
}

function Step({ done, label, at, note, last }: { done: boolean; label: string; at?: string | null; note?: string; last?: boolean }) {
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0">
      {!last && <span className={`absolute top-7 left-[13px] h-[calc(100%-28px)] w-0.5 ${done ? "bg-primary" : "bg-line-strong"}`} aria-hidden />}
      <span
        className={`grid size-7 shrink-0 place-items-center rounded-full border-2 ${done ? "border-primary bg-primary text-white" : "border-line-strong bg-page"}`}
        aria-hidden
      >
        {done && <Check className="size-4" strokeWidth={3} />}
      </span>
      <div className="pt-0.5">
        <p className={`font-semibold ${done ? "text-ink" : "text-muted"}`}>
          {label}
          <span className="sr-only">{done ? " (sudah)" : " (belum)"}</span>
        </p>
        {(at || note) && <p className="mt-0.5 text-sm text-muted">{at ? formatDateTime(at) : note}</p>}
      </div>
    </li>
  );
}
