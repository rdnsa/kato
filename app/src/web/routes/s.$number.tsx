import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Check, LoaderCircle } from "lucide-react";
import { api, errorMessage, unwrap, type Schemas } from "../api/client";
import { AppHeader, BackNav, Footnote, Screen } from "../components/brand";
import { Badge, ButtonLink, Notice, Skeleton } from "../components/ui";
import { formatDateTime } from "../lib/format";
import { deviceId } from "../features/report/offline-queue";
import { ISSUE_CATEGORY, TICKET_STATUS } from "../lib/labels";

export const Route = createFileRoute("/s/$number")({
  component: ReportStatus,
});

const FINAL: Schemas["TicketStatus"][] = ["resolved", "rejected", "duplicate"];

/** The step in progress for each open status; 5 means every step is done. */
const CURRENT_STEP: Partial<Record<Schemas["TicketStatus"], number>> = { validating: 1, awaiting_acceptance: 2, escalated: 2, in_progress: 3, resolved: 5 };
const WAITING: Partial<Record<Schemas["TicketStatus"], string>> = {
  awaiting_acceptance: "Menunggu petugas menerima tugas",
  escalated: "Menunggu supervisor menunjuk petugas",
};

/** Where the reporter lands after sending; it refreshes itself until the ticket is closed. */
function ReportStatus() {
  const navigate = useNavigate();
  const { number } = Route.useParams();
  const status = useQuery({
    queryKey: ["report-status", number],
    queryFn: () => unwrap(api.GET("/api/v1/reports/{number}", { params: { path: { number } }, headers: { "x-device-id": deviceId() } })),
    refetchInterval: ({ state: { data } }) => (data && FINAL.includes(data.status) ? false : data?.status === "validating" ? 3_000 : 15_000),
  });

  return (
    <Screen>
      <AppHeader action={<BackNav onBack={() => void navigate({ to: "/" })} />} />
      <main className="pane flex flex-1 flex-col pt-6 lg:justify-center">
        <div className="split">
          <div>
            <p className="text-sm text-muted">Nomor laporan</p>
            <h1 className="text-display font-semibold tabular">{number}</h1>
            {status.data?.report && <OwnReport number={number} report={status.data.report} />}
          </div>

          <div className="split-side lg:glass lg:rounded-card lg:p-10 lg:pt-6">
            {status.isPending && <Skeleton className="mt-6 h-72" />}
            {status.isError && (
              <div className="mt-6">
                <Notice tone="danger">{errorMessage(status.error)}</Notice>
              </div>
            )}
            {status.data && <StatusBody ticket={status.data} />}
          </div>

          <div className="mt-10 flex flex-col gap-3 lg:items-start">
            <ButtonLink to="/lapor" variant="secondary">
              Laporkan toilet lain
            </ButtonLink>
            <p className="text-center text-xs text-muted">Simpan atau tandai halaman ini untuk memantau laporanmu.</p>
          </div>
        </div>
      </main>
      <Footnote />
    </Screen>
  );
}

/** What the reporter sent and what the officer was asked to do; the API only returns it to the sending device. */
function OwnReport({ number, report }: { number: string; report: NonNullable<Schemas["PublicTicketStatus"]["report"]> }) {
  const photo = useReportPhoto(number);
  return (
    <div className="mt-6 flex flex-col gap-4 lg:max-w-md">
      {photo === undefined && <Skeleton className="aspect-[4/3] w-full" />}
      {photo && <img src={photo} alt="Foto yang kamu kirim" className="aspect-[4/3] w-full rounded-card object-cover" />}
      <div>
        <p className="text-sm text-muted">Deskripsimu</p>
        <p className="mt-0.5 text-[15px] leading-relaxed">{report.description}</p>
      </div>
      {report.issue_categories.length > 0 && (
        <div>
          <p className="text-sm text-muted">Masalah</p>
          <p className="mt-0.5 text-[15px]">{report.issue_categories.map((c) => ISSUE_CATEGORY[c]).join(", ")}</p>
        </div>
      )}
      {report.task_suggestion && (
        <div>
          <p className="text-sm text-muted">Yang akan dikerjakan petugas</p>
          <p className="mt-0.5 text-[15px] leading-relaxed">{report.task_suggestion}</p>
        </div>
      )}
    </div>
  );
}

/** The photo needs the device header, so it is fetched as a blob instead of an <img src> URL. */
function useReportPhoto(number: string) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let objectUrl: string | undefined;
    let cancelled = false;
    fetch(`/api/v1/reports/${encodeURIComponent(number)}/photo`, { headers: { "x-device-id": deviceId() } })
      .then((r) => (r.ok ? r.blob() : undefined))
      .then((blob) => {
        if (cancelled) return;
        if (!blob) return setUrl("");
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => !cancelled && setUrl(""));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [number]);
  return url;
}

function StatusBody({ ticket }: { ticket: Schemas["PublicTicketStatus"] }) {
  const current = TICKET_STATUS[ticket.status];
  const step = CURRENT_STEP[ticket.status] ?? 0;

  return (
    <div className="mt-4 flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2" aria-live="polite">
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
      {ticket.status === "escalated" && <Notice tone="warning">Supervisor kebersihan sedang menunjuk petugas untuk laporan ini.</Notice>}

      {ticket.status !== "rejected" && ticket.status !== "duplicate" && (
        <ol className="flex flex-col" aria-label="Tahap penanganan">
          <Step no={0} current={step} label="Laporan diterima" note={formatDateTime(ticket.created_at)} />
          <Step
            no={1}
            current={step}
            busy
            label="Diperiksa sistem"
            note={step === 1 ? "Sedang mengecek foto dan deskripsi. Halaman ini diperbarui otomatis." : "Foto dan deskripsi dicek otomatis"}
          />
          <Step no={2} current={step} label="Diteruskan ke petugas" note={WAITING[ticket.status] ?? "Petugas area menerima pesan Telegram"} />
          <Step no={3} current={step} label="Sedang dikerjakan" note={ticket.accepted_at && `Mulai ${formatDateTime(ticket.accepted_at)}`} />
          <Step no={4} current={step} label="Selesai" note={ticket.resolved_at && formatDateTime(ticket.resolved_at)} last />
        </ol>
      )}
    </div>
  );
}

type StepProps = { no: number; current: number; label: string; note?: string | null; busy?: boolean; last?: boolean };

/** `busy` marks work the system does itself, so it spins; steps that wait for a person show a still dot. */
function Step({ no, current, label, note, busy, last }: StepProps) {
  const done = no < current;
  const active = no === current;
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0" aria-current={active ? "step" : undefined}>
      {!last && <span className={`absolute top-7 left-[13px] h-[calc(100%-28px)] w-0.5 ${done ? "bg-primary" : "bg-line-strong"}`} aria-hidden />}
      <span
        className={`grid size-7 shrink-0 place-items-center rounded-full border-2 ${done ? "border-primary bg-primary text-white" : active ? "border-primary bg-page text-primary" : "border-line-strong bg-page"}`}
        aria-hidden
      >
        {done && <Check className="size-4" strokeWidth={3} />}
        {active && (busy ? <LoaderCircle className="size-4 animate-spin" strokeWidth={3} /> : <span className="size-2.5 rounded-full bg-primary" />)}
      </span>
      <div className="pt-0.5">
        <p className={`font-semibold ${done || active ? "text-ink" : "text-muted"}`}>
          {label}
          <span className="sr-only">{done ? " (sudah)" : active ? " (sedang berlangsung)" : " (belum)"}</span>
        </p>
        {note && <p className="mt-0.5 text-sm text-muted">{note}</p>}
      </div>
    </li>
  );
}
