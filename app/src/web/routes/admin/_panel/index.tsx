import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useState } from "react";
import { errorMessage, type Schemas } from "../../../api/client";
import { PageHeader, SectionTitle, StatTile, TicketCard } from "../../../features/admin/components";
import { Button, EmptyState, Field, Input, Notice, Panel, Segmented, Select, Skeleton, TabLinks } from "../../../components/ui";
import { recapQuery, summaryQuery, ticketsQuery, toiletsQuery } from "../../../features/admin/queries";
import { formatMinutes, shiftDay, todayWib } from "../../../lib/format";
import { TICKET_STATUS } from "../../../lib/labels";

type Tab = "ringkasan" | "keluhan" | "petugas";

interface DashboardSearch {
  tab?: Tab;
  status?: Schemas["TicketStatus"];
  building?: string;
  from?: string;
  to?: string;
  q?: string;
  page?: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export const Route = createFileRoute("/admin/_panel/")({
  validateSearch: (s: Record<string, unknown>): DashboardSearch => ({
    tab: s.tab === "keluhan" || s.tab === "petugas" ? s.tab : undefined,
    status: typeof s.status === "string" && s.status in TICKET_STATUS ? (s.status as Schemas["TicketStatus"]) : undefined,
    building: str(s.building),
    from: str(s.from) && DAY.test(s.from as string) ? (s.from as string) : undefined,
    to: str(s.to) && DAY.test(s.to as string) ? (s.to as string) : undefined,
    q: str(s.q),
    page: typeof s.page === "number" && s.page > 1 ? Math.floor(s.page) : undefined,
  }),
  component: Dashboard,
});

function Dashboard() {
  const { tab = "ringkasan" } = Route.useSearch();
  return (
    <>
      <PageHeader title="Dashboard" />
      <TabLinks
        label="Bagian dashboard"
        items={[
          { to: "/admin", search: {}, label: "Ringkasan", exact: true },
          { to: "/admin", search: { tab: "keluhan" }, label: "Keluhan", exact: true },
          { to: "/admin", search: { tab: "petugas" }, label: "Kinerja petugas", exact: true },
        ]}
      />
      {tab === "ringkasan" && <Overview />}
      {tab === "keluhan" && <Complaints />}
      {tab === "petugas" && <StaffPerformance />}
    </>
  );
}

/** The decision on this screen: which escalated tickets need a supervisor now. */
function Overview() {
  const summary = useQuery(summaryQuery);
  const escalated = useQuery(ticketsQuery({ status: "escalated", per_page: 20 }));
  const open = summary.data?.open.reduce((sum, s) => sum + s.count, 0) ?? 0;

  return (
    <div className="grid gap-x-8 lg:grid-cols-2">
      <section>
        <SectionTitle aside={escalated.data && <span className="text-sm text-muted tabular">{escalated.data.total} tiket</span>}>Perlu keputusan</SectionTitle>
        {escalated.isPending && <Skeleton className="h-32" />}
        {escalated.isError && <Notice tone="danger">{errorMessage(escalated.error)}</Notice>}
        {escalated.data &&
          (escalated.data.items.length === 0 ? (
            <EmptyState title="Tidak ada eskalasi">
              Tiket yang tidak direspons petugas, ditolak, atau tidak punya PIC akan muncul di sini untuk ditugaskan ulang.
            </EmptyState>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-1">
              {escalated.data.items.map((t) => (
                <TicketCard key={t.id} ticket={t} />
              ))}
            </div>
          ))}
      </section>
      <section>
        <SectionTitle>Ringkasan hari ini</SectionTitle>
        {summary.isPending && <Skeleton className="h-40" />}
        {summary.isError && <Notice tone="danger">{errorMessage(summary.error)}</Notice>}
        {summary.data && (
          <Panel>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-2">
              <StatTile label="Laporan masuk" value={summary.data.received_today} tone="info" />
              <StatTile label="Selesai" value={summary.data.resolved_today} tone="success" />
              <StatTile label="Rata-rata respons" value={formatMinutes(summary.data.avg_response_minutes_7d)} note="7 hari terakhir" />
              <StatTile label="Rata-rata selesai" value={formatMinutes(summary.data.avg_resolution_minutes_7d)} note="7 hari terakhir" />
            </div>
            <p className="mt-5 text-xs font-semibold">Masih terbuka · {open} tiket</p>
            {summary.data.open.length === 0 ? (
              <p className="mt-2 text-sm text-muted">Tidak ada tiket terbuka. Semua laporan sudah ditangani.</p>
            ) : (
              <ul className="mt-2 flex flex-wrap gap-2">
                {summary.data.open.map((s) => (
                  <li key={s.status}>
                    <Link
                      to="/admin"
                      search={{ tab: "keluhan", status: s.status }}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line-strong bg-page/60 px-3.5 text-xs hover:bg-page/90"
                    >
                      <span className="font-bold tabular">{s.count}</span> {TICKET_STATUS[s.status].label.toLowerCase()}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
      </section>
    </div>
  );
}

function Complaints() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const toilets = useQuery(toiletsQuery);
  const [q, setQ] = useState(search.q ?? "");
  const page = search.page ?? 1;
  const perPage = 20;

  const tickets = useQuery(
    ticketsQuery({
      status: search.status,
      building: search.building,
      from: search.from,
      to: search.to,
      search: search.q,
      page,
      per_page: perPage,
    }),
  );
  const buildings = [...new Set((toilets.data ?? []).map((t) => t.building))].sort();
  const update = (patch: Partial<DashboardSearch>) => void navigate({ search: (prev) => ({ ...prev, ...patch, page: undefined }), replace: true });
  const pages = tickets.data ? Math.max(1, Math.ceil(tickets.data.total / perPage)) : 1;

  return (
    <>
      <Panel className="mt-6" aria-label="Filter keluhan">
        <h2 className="text-heading font-semibold">Filter periode</h2>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Dari tanggal">
            {({ id }) => (
              <Input id={id} type="date" value={search.from ?? ""} max={search.to ?? todayWib()} onChange={(e) => update({ from: e.target.value || undefined })} />
            )}
          </Field>
          <Field label="Sampai tanggal">
            {({ id }) => (
              <Input id={id} type="date" value={search.to ?? ""} min={search.from} max={todayWib()} onChange={(e) => update({ to: e.target.value || undefined })} />
            )}
          </Field>
          <Field label="Status">
            {({ id }) => (
              <Select id={id} value={search.status ?? ""} onChange={(e) => update({ status: (e.target.value || undefined) as Schemas["TicketStatus"] | undefined })}>
                <option value="">Semua status</option>
                {Object.entries(TICKET_STATUS).map(([value, s]) => (
                  <option key={value} value={value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Gedung">
            {({ id }) => (
              <Select id={id} value={search.building ?? ""} onChange={(e) => update({ building: e.target.value || undefined })}>
                <option value="">Semua gedung</option>
                {buildings.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <form
          className="mt-3 flex gap-2"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            update({ q: q.trim() || undefined });
          }}
        >
          <div className="flex-1">
            <Input
              icon={Search}
              aria-label="Cari nomor tiket atau isi keluhan"
              placeholder="Cari nomor tiket atau isi keluhan"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <Button type="submit" variant="secondary" className="min-h-12">
            Cari
          </Button>
        </form>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" onClick={() => update({ from: todayWib(), to: todayWib() })}>
            Hari ini
          </Button>
          <Button variant="ghost" size="sm" onClick={() => update({ from: shiftDay(todayWib(), -6), to: todayWib() })}>
            7 hari
          </Button>
          <Button variant="ghost" size="sm" onClick={() => update({ from: shiftDay(todayWib(), -29), to: todayWib() })}>
            30 hari
          </Button>
          {(search.from || search.to || search.status || search.building || search.q) && (
            <Button
              variant="ghost"
              size="sm"
              className="text-danger"
              onClick={() => {
                setQ("");
                void navigate({ search: { tab: "keluhan" }, replace: true });
              }}
            >
              Hapus filter
            </Button>
          )}
        </div>
      </Panel>

      <SectionTitle aside={tickets.data && <span className="text-sm text-muted tabular">{tickets.data.total} tiket</span>}>Keluhan</SectionTitle>
      {tickets.isPending && <Skeleton className="h-64" />}
      {tickets.isError && <Notice tone="danger">{errorMessage(tickets.error)}</Notice>}
      {tickets.data &&
        (tickets.data.items.length === 0 ? (
          <EmptyState title="Tidak ada keluhan yang cocok">Ubah rentang tanggal atau hapus filter untuk melihat keluhan lain.</EmptyState>
        ) : (
          <div className={`grid gap-3 md:grid-cols-2 xl:grid-cols-3 ${tickets.isPlaceholderData ? "opacity-60" : ""}`}>
            {tickets.data.items.map((t) => (
              <TicketCard key={t.id} ticket={t} />
            ))}
          </div>
        ))}
      {pages > 1 && (
        <nav className="mt-5 flex items-center justify-between gap-3" aria-label="Halaman">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => void navigate({ search: (p) => ({ ...p, page: page - 1 > 1 ? page - 1 : undefined }) })}
          >
            Sebelumnya
          </Button>
          <span className="text-sm text-muted tabular">
            Halaman {page} dari {pages}
          </span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => void navigate({ search: (p) => ({ ...p, page: page + 1 }) })}>
            Berikutnya
          </Button>
        </nav>
      )}
    </>
  );
}

const PERIODS: { value: Schemas["RecapPeriod"]; label: string }[] = [
  { value: "day", label: "Hari ini" },
  { value: "week", label: "Minggu ini" },
  { value: "month", label: "Bulan ini" },
];

function StaffPerformance() {
  const [period, setPeriod] = useState<Schemas["RecapPeriod"]>("week");
  const recap = useQuery(recapQuery(period, todayWib()));

  return (
    <>
      <div className="mt-6 lg:max-w-md">
        <Segmented label="Periode" value={period} options={PERIODS} onChange={setPeriod} />
      </div>
      <SectionTitle>Kinerja petugas</SectionTitle>
      {recap.isPending && <Skeleton className="h-64" />}
      {recap.isError && <Notice tone="danger">{errorMessage(recap.error)}</Notice>}
      {recap.data &&
        (recap.data.by_staff.length === 0 ? (
          <EmptyState title="Belum ada penugasan pada periode ini">Penugasan muncul setelah laporan lolos validasi dan diteruskan ke petugas.</EmptyState>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {recap.data.by_staff.map((s) => (
              <li key={s.staff_id} className="glass rounded-card p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-semibold">{s.name}</p>
                  <p className="text-xs text-muted">Respons rata-rata {formatMinutes(s.avg_response_minutes)}</p>
                </div>
                <dl className="mt-3 grid grid-cols-5 gap-1 text-center">
                  {[
                    ["Tugas", s.assigned],
                    ["Diterima", s.accepted],
                    ["Selesai", s.completed],
                    ["Ditolak", s.declined],
                    ["Lewat", s.expired],
                  ].map(([label, value]) => (
                    <div key={label} className="flex flex-col-reverse rounded-lg bg-ink/[0.04] px-1 py-2">
                      <dt className="text-[11px] text-muted">{label}</dt>
                      <dd className={`text-lg font-bold tabular ${label === "Lewat" && Number(value) > 0 ? "text-danger" : ""}`}>{value}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        ))}
    </>
  );
}
