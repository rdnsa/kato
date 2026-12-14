import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Building2, Check, ChevronRight } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { errorMessage, NetworkError, type Schemas } from "../api/client";
import { AppHeader, BackNav, Footnote, Screen } from "../components/brand";
import { Button, ButtonLink, Notice, Skeleton } from "../components/ui";
import { ReportForm } from "../features/report/report-form";
import { TOILET_KIND } from "../lib/labels";

export const Route = createFileRoute("/lapor/manual")({
  component: ManualReport,
});

interface PublicToiletItem {
  id: string;
  building: string;
  floor: number;
  kind: Schemas["ToiletKind"];
  label: string;
}

const KIND_ORDER = Object.keys(TOILET_KIND);

/** Reporter picks building, floor and toilet by hand, then fills the same form a QR scan opens. */
function ManualReport() {
  const list = useQuery({
    queryKey: ["public-toilets"],
    queryFn: async () => {
      const response = await fetch("/api/v1/toilets").catch(() => {
        throw new NetworkError();
      });
      if (!response.ok) throw new Error("Daftar toilet gagal dimuat. Coba lagi.");
      return (await response.json()) as { min_description_chars: number; toilets: PublicToiletItem[] };
    },
    staleTime: 60_000,
  });
  const [building, setBuilding] = useState("");
  const [floor, setFloor] = useState("");
  const [toiletId, setToiletId] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const toilets = list.data?.toilets ?? [];
  const buildings = useMemo(() => [...new Set(toilets.map((t) => t.building))].sort((a, b) => a.localeCompare(b, "id")), [toilets]);
  const floors = useMemo(() => [...new Set(toilets.filter((t) => t.building === building).map((t) => t.floor))].sort((a, b) => a - b), [toilets, building]);
  const choices = toilets
    .filter((t) => t.building === building && String(t.floor) === floor)
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.label.localeCompare(b.label, "id", { numeric: true }));
  const picked = toilets.find((t) => t.id === toiletId);

  // Single-floor buildings skip the floor question.
  const chooseBuilding = (b: string) => {
    const only = [...new Set(toilets.filter((t) => t.building === b).map((t) => t.floor))];
    setBuilding(b);
    setFloor(only.length === 1 ? String(only[0]) : "");
    setToiletId("");
  };

  if (picked && confirmed && list.data) {
    return <ReportForm place={picked} minChars={list.data.min_description_chars} target={{ toiletId: picked.id }} onChangePlace={() => setConfirmed(false)} />;
  }

  return (
    <Screen>
      <AppHeader action={<BackNav fallback="/lapor" />} />
      <main className="pane flex flex-1 flex-col pt-6 lg:justify-center">
        <div className="split">
          <div>
            <h1 className="text-display font-semibold">Pilih lokasi toilet</h1>
            <p className="mt-2 text-[15px] leading-relaxed text-muted lg:mt-4 lg:text-lg">Pilih gedung, lantai, lalu toilet yang ingin kamu laporkan.</p>
          </div>

          <div className="split-side">
            {list.isPending && <Skeleton className="mt-6 h-56" />}
            {list.isError && (
              <div className="mt-6 flex flex-col gap-3">
                <Notice tone="danger">{errorMessage(list.error)}</Notice>
                <Button variant="secondary" className="self-start" onClick={() => void list.refetch()}>
                  Coba lagi
                </Button>
              </div>
            )}

            {list.data && (
              <div className="mt-6 flex flex-col gap-6">
                <Step n={1} title="Gedung" done={building ? building : undefined} onEdit={building ? () => (setBuilding(""), setFloor(""), setToiletId("")) : undefined}>
                  <div className="flex flex-col gap-2">
                    {buildings.map((b) => (
                      <ChoiceCard key={b} name="building" checked={false} onSelect={() => chooseBuilding(b)}>
                        <Building2 className="size-5 shrink-0 text-primary" strokeWidth={1.75} aria-hidden />
                        <span className="min-w-0 flex-1 truncate font-medium">{b}</span>
                        <ChevronRight className="size-4 shrink-0 text-ink/35" aria-hidden />
                      </ChoiceCard>
                    ))}
                  </div>
                </Step>

                {building && (
                  <Step n={2} title="Lantai" done={floor ? `Lantai ${floor}` : undefined} onEdit={floor ? () => (setFloor(""), setToiletId("")) : undefined}>
                    <div className="flex flex-wrap gap-2">
                      {floors.map((f) => (
                        <ChoiceCard key={f} name="floor" checked={false} compact onSelect={() => setFloor(String(f))}>
                          Lantai {f}
                        </ChoiceCard>
                      ))}
                    </div>
                  </Step>
                )}

                {floor && (
                  <Step n={3} title="Toilet">
                    <div className="grid grid-cols-2 gap-2">
                      {choices.map((t) => (
                        <ChoiceCard key={t.id} name="toilet" checked={t.id === toiletId} onSelect={() => setToiletId(t.id)}>
                          <span className="min-w-0">
                            <span className="block font-medium">{TOILET_KIND[t.kind]}</span>
                            <span className="block text-xs text-muted">{t.label}</span>
                          </span>
                        </ChoiceCard>
                      ))}
                    </div>
                  </Step>
                )}

                {floor && (
                  <Button className="w-full" disabled={!picked} onClick={() => setConfirmed(true)}>
                    Lanjut isi laporan
                  </Button>
                )}
              </div>
            )}
          </div>

          <p className="mt-6 text-sm text-muted">
            Sedang di depan toilet?{" "}
            <ButtonLink to="/scan" variant="ghost" size="sm" className="-ml-1 !text-primary-pressed">
              Pindai QR saja
            </ButtonLink>
          </p>
        </div>
      </main>
      <Footnote />
    </Screen>
  );
}

/** One question of the picker; once answered it collapses to the answer with a "Ubah" link. */
function Step({ n, title, done, onEdit, children }: { n: number; title: string; done?: string; onEdit?: () => void; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="flex items-center gap-2.5">
        <span
          className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular ${done ? "bg-primary text-white" : "bg-ink/[0.07] text-ink/70"}`}
          aria-hidden
        >
          {done ? <Check className="size-3.5" strokeWidth={3} /> : n}
        </span>
        <h2 className="text-[15px] font-semibold">{title}</h2>
      </div>
      <div className="mt-3 pl-[34px]">
        {done ? (
          <div className="flex min-h-12 items-center justify-between gap-3 rounded-lg border border-line bg-page/70 px-3.5">
            <span className="truncate text-sm font-medium">{done}</span>
            <button type="button" onClick={onEdit} className="shrink-0 rounded-md px-2 py-1 text-sm font-medium text-primary hover:bg-primary-tint">
              Ubah
            </button>
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

function ChoiceCard({ name, checked, compact, onSelect, children }: { name: string; checked: boolean; compact?: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <label
      className={`flex cursor-pointer items-center gap-3 rounded-lg border text-sm transition-[background-color,border-color] duration-200 has-focus-visible:ring-3 has-focus-visible:ring-primary/20 ${
        compact ? "min-h-11 px-4" : "min-h-14 px-3.5 py-2.5"
      } ${checked ? "border-primary bg-primary-tint text-primary" : "border-line bg-page/70 hover:border-line-strong"}`}
    >
      <input type="radio" name={name} checked={checked} onChange={onSelect} onClick={onSelect} className="sr-only" />
      {children}
    </label>
  );
}
