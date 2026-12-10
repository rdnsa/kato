import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { api, errorMessage, photoUrl, unwrap, type Schemas } from "../../../api/client";
import { SectionTitle, StatusBadge } from "../../../components/admin";
import { useToast } from "../../../components/toast";
import { Badge, Button, Field, Notice, Panel, Select, Skeleton } from "../../../components/ui";
import { staffQuery, ticketQuery, toiletsQuery } from "../../../lib/admin";
import { formatDateTime, formatPhone } from "../../../lib/format";
import {
  ACTOR,
  ASSIGNMENT_STATUS,
  ESCALATION_REASON,
  EVENT_KIND,
  ISSUE_CATEGORY,
  OPEN_STATUSES,
  toiletName,
  toiletPlace,
} from "../../../lib/labels";

export const Route = createFileRoute("/admin/_panel/tiket/$id")({
  component: TicketDetail,
});

function TicketDetail() {
  const { id } = Route.useParams();
  const ticket = useQuery(ticketQuery(id));

  return (
    <div className="mt-6">
      <Link to="/admin" search={{ tab: "keluhan" }} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-muted hover:text-ink">
        <ChevronLeft className="size-4" aria-hidden /> Keluhan
      </Link>
      {ticket.isPending && <Skeleton className="mt-4 h-96" />}
      {ticket.isError && (
        <div className="mt-4">
          <Notice tone="danger">{errorMessage(ticket.error)}</Notice>
        </div>
      )}
      {ticket.data && <Detail ticket={ticket.data} />}
    </div>
  );
}

function Detail({ ticket }: { ticket: Schemas["TicketDetail"] }) {
  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-display font-semibold tabular">{ticket.number}</h1>
        <StatusBadge status={ticket.status} />
      </div>
      <p className="mt-1 font-semibold">{toiletName(ticket.toilet)}</p>
      <p className="text-sm text-muted">
        {toiletPlace(ticket.toilet)} · masuk {formatDateTime(ticket.created_at)}
      </p>

      {ticket.status === "escalated" && ticket.escalation_reason && (
        <div className="mt-5">
          <Notice tone="danger">
            <p className="font-semibold">Perlu keputusan supervisor</p>
            <p className="mt-0.5">{ESCALATION_REASON[ticket.escalation_reason]}</p>
          </Notice>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_minmax(0,380px)]">
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3">
            <Photo id={ticket.report_photo_id} label="Foto pelapor" />
            {ticket.proof_photo_id ? (
              <Photo id={ticket.proof_photo_id} label="Foto bukti petugas" />
            ) : (
              <div className="grid aspect-[4/3] place-items-center rounded-xl border border-dashed border-line p-3 text-center text-xs text-muted">
                Foto bukti belum ada
              </div>
            )}
          </div>

          <section>
            <h2 className="text-xs font-semibold text-muted">Keluhan</h2>
            <p className="mt-1 leading-relaxed">{ticket.description}</p>
            {ticket.issue_categories.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {ticket.issue_categories.map((c) => (
                  <Badge key={c}>{ISSUE_CATEGORY[c]}</Badge>
                ))}
              </div>
            )}
            {ticket.task_suggestion && (
              <div className="mt-4 rounded-lg bg-ink/[0.04] px-4 py-3">
                <h3 className="text-xs font-semibold text-muted">Saran tindakan dari AI</h3>
                <p className="mt-1 text-sm leading-relaxed">{ticket.task_suggestion}</p>
              </div>
            )}
            {ticket.rejection_reason && (
              <div className="mt-4">
                <Notice tone="danger">Ditolak: {ticket.rejection_reason}</Notice>
              </div>
            )}
            {ticket.parent_ticket_number && (
              <p className="mt-4 text-sm text-muted">
                Duplikat dari <span className="font-semibold text-ink tabular">{ticket.parent_ticket_number}</span>
              </p>
            )}
          </section>

          <section>
            <SectionTitle>Riwayat</SectionTitle>
            <ol className="flex flex-col">
              {ticket.events.map((event, i) => (
                <li key={`${event.at}-${i}`} className="relative flex gap-3 pb-5 last:pb-0">
                  {i < ticket.events.length - 1 && <span className="absolute top-3 left-[5px] h-full w-0.5 bg-line" aria-hidden />}
                  <span className="mt-1.5 size-3 shrink-0 rounded-full border-2 border-primary bg-page" aria-hidden />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{EVENT_KIND[event.kind] ?? event.kind}</p>
                    <p className="text-xs text-muted">
                      {formatDateTime(event.at)} · {event.actor_name ?? ACTOR[event.actor_type] ?? event.actor_type}
                    </p>
                    <EventNote event={event} />
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="flex flex-col gap-6">
          {OPEN_STATUSES.includes(ticket.status) && ticket.status !== "validating" && <Reassign ticket={ticket} />}
          <section>
            <h2 className="mb-3 text-heading font-semibold">Penugasan</h2>
            {ticket.assignments.length === 0 ? (
              <p className="text-sm text-muted">Belum pernah ditugaskan.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {ticket.assignments.map((a) => (
                  <li key={a.id} className="rounded-card border border-line bg-page p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{a.staff_name}</p>
                        <p className="text-xs text-muted tabular">{formatPhone(a.staff_whatsapp)}</p>
                      </div>
                      <Badge tone={ASSIGNMENT_STATUS[a.status].tone}>{ASSIGNMENT_STATUS[a.status].label}</Badge>
                    </div>
                    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                      {a.notified_at && <Row label="Dikirim" value={formatDateTime(a.notified_at)} />}
                      {a.deadline_at && !a.accepted_at && <Row label="Batas respons" value={formatDateTime(a.deadline_at)} />}
                      {a.accepted_at && <Row label="Diterima" value={formatDateTime(a.accepted_at)} />}
                      {a.closed_at && <Row label="Ditutup" value={formatDateTime(a.closed_at)} />}
                      <Row label="Oleh" value={a.assigned_by ?? "Sistem"} />
                    </dl>
                    {a.status === "pending" && (
                      <p className="mt-2 text-xs text-warning">Pesan Telegram belum terkirim. Pengiriman dicoba lagi otomatis.</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

function Photo({ id, label }: { id: string; label: string }) {
  return (
    <figure>
      <a href={photoUrl(id)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl bg-ink/[0.05]">
        <img src={photoUrl(id)} alt={label} width={1600} height={1200} loading="lazy" className="aspect-[4/3] w-full object-cover" />
      </a>
      <figcaption className="mt-1.5 text-xs text-muted">{label}</figcaption>
    </figure>
  );
}

function EventNote({ event }: { event: Schemas["EventInfo"] }) {
  const data = (event.data ?? {}) as { reason?: string };
  if (event.kind === "escalated" && data.reason && data.reason in ESCALATION_REASON) {
    return <p className="mt-0.5 text-xs">{ESCALATION_REASON[data.reason as Schemas["EscalationReason"]]}</p>;
  }
  if ((event.kind === "rejected" || event.kind === "proof_rejected") && data.reason) {
    return <p className="mt-0.5 text-xs">{data.reason}</p>;
  }
  return null;
}

/** Staff covering this toilet's area are listed first; the backend still accepts anyone active. */
function Reassign({ ticket }: { ticket: Schemas["TicketDetail"] }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const staff = useQuery(staffQuery);
  const toilets = useQuery(toiletsQuery);
  const [staffId, setStaffId] = useState("");

  const areaId = toilets.data?.find((t) => t.id === ticket.toilet.id)?.area_id;
  const current = ticket.assignments.find((a) => ["pending", "notified", "accepted"].includes(a.status))?.staff_id;
  const options = (staff.data ?? [])
    .filter((s) => s.is_active && s.id !== current)
    .map((s) => ({ ...s, local: areaId ? s.area_ids.includes(areaId) : false }))
    .sort((a, b) => Number(b.local) - Number(a.local) || a.name.localeCompare(b.name));

  const reassign = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/admin/tickets/{id}/reassign", { params: { path: { id: ticket.id } }, body: { staff_id: staffId } })),
    onSuccess: () => {
      toast(`Tiket diteruskan ke ${options.find((s) => s.id === staffId)?.name ?? "petugas"}`);
      setStaffId("");
      void queryClient.invalidateQueries({ queryKey: ["ticket", ticket.id] });
      void queryClient.invalidateQueries({ queryKey: ["tickets"] });
    },
  });

  return (
    <Panel>
      <h2 className="text-heading font-semibold">Tugaskan ulang</h2>
      <p className="mt-1 text-sm text-muted">Petugas terpilih langsung dapat pesan Telegram beserta tautan tugas.</p>
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (staffId) reassign.mutate();
        }}
      >
        <Field label="Petugas">
          {({ id }) => (
            <Select id={id} value={staffId} onChange={(e) => setStaffId(e.target.value)} required>
              <option value="">Pilih petugas</option>
              {options.map((s) => (
                <option key={s.id} value={s.id} disabled={!s.telegram_connected}>
                  {s.name}
                  {s.local ? " · area ini" : ""}
                  {s.telegram_connected ? "" : " · belum terhubung Telegram"}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {reassign.isError && <Notice tone="danger">{errorMessage(reassign.error)}</Notice>}
        <Button type="submit" loading={reassign.isPending} disabled={!staffId}>
          Tugaskan
        </Button>
      </form>
    </Panel>
  );
}
