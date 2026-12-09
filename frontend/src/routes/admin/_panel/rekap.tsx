import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { useState } from "react";
import { errorMessage, type Schemas } from "../../../api/client";
import { Bars, PageHeader, SectionTitle, StatTile } from "../../../components/admin";
import { buttonClass, EmptyState, Field, Input, Notice, Panel, Segmented, Skeleton } from "../../../components/ui";
import { recapQuery } from "../../../lib/admin";
import { formatDate, formatMinutes, todayWib } from "../../../lib/format";
import { ISSUE_CATEGORY } from "../../../lib/labels";

export const Route = createFileRoute("/admin/_panel/rekap")({
  component: RecapPage,
});

const PERIODS: { value: Schemas["RecapPeriod"]; label: string }[] = [
  { value: "day", label: "Harian" },
  { value: "week", label: "Mingguan" },
  { value: "month", label: "Bulanan" },
];

function RecapPage() {
  const [period, setPeriod] = useState<Schemas["RecapPeriod"]>("month");
  const [date, setDate] = useState(todayWib());
  const recap = useQuery({ ...recapQuery(period, date), placeholderData: (previous) => previous });
  const exportUrl = `/api/v1/admin/recap/export?period=${period}&date=${date}`;

  return (
    <>
      <PageHeader title="Rekap" />
      <Panel className="mt-6" aria-label="Periode rekap">
        <div className="flex flex-col gap-4 md:flex-row md:items-end">
          <div className="md:flex-1">
            <p className="mb-1.5 text-xs font-semibold">Periode</p>
            <Segmented label="Periode rekap" value={period} options={PERIODS} onChange={setPeriod} />
          </div>
          <Field label="Tanggal acuan" className="md:w-48">
            {({ id }) => <Input id={id} type="date" value={date} max={todayWib()} onChange={(e) => e.target.value && setDate(e.target.value)} />}
          </Field>
          <a href={exportUrl} download className={buttonClass("primary", "lg", "md:min-h-12")}>
            <Download className="size-4" aria-hidden /> Unduh Excel
          </a>
        </div>
        {recap.data && (
          <p className="mt-3 text-sm text-muted">
            {formatDate(recap.data.from)} – {formatDate(new Date(Date.parse(recap.data.to) - 1).toISOString())}
          </p>
        )}
      </Panel>

      {recap.isPending && <Skeleton className="mt-6 h-96" />}
      {recap.isError && (
        <div className="mt-6">
          <Notice tone="danger">{errorMessage(recap.error)}</Notice>
        </div>
      )}
      {recap.data && <RecapBody recap={recap.data} stale={recap.isPlaceholderData} />}
    </>
  );
}

function RecapBody({ recap, stale }: { recap: Schemas["Recap"]; stale: boolean }) {
  const t = recap.totals;
  if (t.received === 0) {
    return (
      <div className="mt-6">
        <EmptyState title="Tidak ada laporan pada periode ini">Pilih periode lain, atau tunggu laporan pertama dari pengguna toilet.</EmptyState>
      </div>
    );
  }

  const toilets = [...recap.by_toilet].sort((a, b) => b.reports - a.reports).slice(0, 10);
  const flagged = recap.by_toilet.filter((r) => r.flagged).length;

  return (
    <div className={stale ? "opacity-60 transition-opacity" : undefined}>
      <SectionTitle>Ringkasan</SectionTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Laporan masuk" value={t.received} tone="info" />
        <StatTile label="Selesai" value={t.resolved} tone="success" note={`${Math.round((t.resolved / t.received) * 100)}% dari laporan masuk`} />
        <StatTile label="Masih terbuka" value={t.still_open} tone="warning" />
        <StatTile label="Ditolak AI" value={t.rejected} tone="danger" note={`${t.duplicate} duplikat`} />
        <StatTile label="Eskalasi" value={t.escalations} tone="danger" />
        <StatTile label="Respons terlambat" value={t.late_responses} tone="warning" />
        <StatTile label="Rata-rata respons" value={formatMinutes(recap.avg_response_minutes)} />
        <StatTile label="Rata-rata selesai" value={formatMinutes(recap.avg_resolution_minutes)} />
      </div>

      <div className="grid gap-x-8 md:grid-cols-2">
        <section>
          <SectionTitle aside={flagged > 0 && <span className="text-xs font-semibold text-danger">{flagged} bermasalah</span>}>
            Toilet paling sering dilaporkan
          </SectionTitle>
          <Bars
            rows={toilets.map((r) => ({ label: r.location, value: r.reports, flagged: r.flagged }))}
            empty="Belum ada laporan per toilet."
          />
          <p className="mt-3 text-xs text-muted">Merah: {recap.problem_toilet_threshold} laporan atau lebih pada periode ini.</p>
        </section>
        <section>
          <SectionTitle>Jenis masalah</SectionTitle>
          <Bars
            rows={[...recap.by_category].sort((a, b) => b.count - a.count).map((c) => ({ label: ISSUE_CATEGORY[c.category], value: c.count }))}
            empty="Belum ada kategori dari validasi AI."
          />
        </section>
        <section>
          <SectionTitle>Per gedung</SectionTitle>
          <Bars rows={recap.by_building.map((b) => ({ label: b.name, value: b.count }))} empty="Belum ada laporan per gedung." />
        </section>
        {recap.daily.length > 1 && (
          <section>
            <SectionTitle>Masuk dan selesai per hari</SectionTitle>
            <DailyChart rows={recap.daily} />
          </section>
        )}
      </div>
    </div>
  );
}

function DailyChart({ rows }: { rows: Schemas["DailyRow"][] }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.received, r.resolved)));
  return (
    <figure>
      <div className="flex h-36 items-end gap-[3px]" aria-hidden>
        {rows.map((r) => (
          <div key={r.date} className="flex h-full flex-1 items-end gap-px" title={`${formatDate(r.date)}: ${r.received} masuk, ${r.resolved} selesai`}>
            <span className="flex-1 rounded-t-sm bg-primary" style={{ height: `${(r.received / max) * 100}%` }} />
            <span className="flex-1 rounded-t-sm bg-success" style={{ height: `${(r.resolved / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted tabular" aria-hidden>
        <span>{formatDate(rows[0]!.date)}</span>
        <span>{formatDate(rows[rows.length - 1]!.date)}</span>
      </div>
      <figcaption className="mt-2 flex gap-4 text-xs">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-primary" aria-hidden /> Masuk
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-success" aria-hidden /> Selesai
        </span>
      </figcaption>
      <table className="sr-only">
        <caption>Laporan masuk dan selesai per hari</caption>
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Masuk</th>
            <th>Selesai</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.date}>
              <td>{formatDate(r.date)}</td>
              <td>{r.received}</td>
              <td>{r.resolved}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
