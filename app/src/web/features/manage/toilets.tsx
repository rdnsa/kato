import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Printer, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { ApiError, api, errorMessage, unwrap, type Schemas } from "../../api/client";
import { SectionTitle } from "../../components/admin";
import { useToast } from "../../components/toast";
import { Badge, Button, EmptyState, Field, Input, Notice, Panel, Select, Skeleton } from "../../components/ui";
import { areasQuery, toiletsQuery } from "../../lib/admin";
import { TOILET_KIND } from "../../lib/labels";
import { printStickers, qrSvg } from "./qr-sticker";

type Toilet = Schemas["ToiletDto"];
type ToiletRequest = Schemas["ToiletRequest"];
type Area = Schemas["AreaDto"];

const KINDS = Object.entries(TOILET_KIND) as [Schemas["ToiletKind"], string][];
const KIND_ORDER = KINDS.map(([kind]) => kind);

/** One QR per toilet (BR-01): the location in a report always comes from the scanned code. */
export function ToiletsSection() {
  const toast = useToast();
  const toilets = useQuery(toiletsQuery);
  const areas = useQuery(areasQuery);
  const save = useSaveToilet();
  const [formKey, setFormKey] = useState(0);
  const buildings = useMemo(() => [...new Set(toilets.data?.map((t) => t.building))].sort(), [toilets.data]);

  const groups = useMemo(() => {
    const sorted = [...(toilets.data ?? [])].sort(
      (a, b) =>
        a.building.localeCompare(b.building, "id") ||
        a.floor - b.floor ||
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        a.label.localeCompare(b.label, "id", { numeric: true }),
    );
    const map = new Map<string, Toilet[]>();
    for (const t of sorted) map.set(t.building, [...(map.get(t.building) ?? []), t]);
    return [...map].map(([building, list]) => ({ building, list, floors: [...new Set(list.map((t) => t.floor))] }));
  }, [toilets.data]);

  return (
    <div className="form-and-list">
      <Panel className="mt-6">
        <h2 className="text-heading font-semibold">Tambah toilet</h2>
        <p className="mt-1 text-sm text-muted">Setiap toilet mendapat QR sendiri. Cetak dan tempel di pintu toilet tersebut.</p>
        <ToiletForm
          key={formKey}
          areas={areas.data ?? []}
          buildings={buildings}
          submitLabel="Tambah toilet"
          pending={save.isPending}
          error={save.error}
          onSubmit={(body) => save.mutate({ body }, { onSuccess: (t) => (toast(`Toilet ${t.label} ditambahkan`), setFormKey((k) => k + 1)) })}
        />
      </Panel>

      <div>
        {toilets.isPending && <Skeleton className="mt-8 h-64" />}
        {toilets.isError && (
          <div className="mt-8">
            <Notice tone="danger">{errorMessage(toilets.error)}</Notice>
          </div>
        )}
        {toilets.data?.length === 0 && (
          <div className="mt-8">
            <EmptyState title="Belum ada toilet">Toilet yang ditambahkan muncul di sini lengkap dengan QR-nya.</EmptyState>
          </div>
        )}
        {groups.length > 0 && <SectionTitle aside={<span className="tabular text-sm text-muted">{toilets.data?.length} toilet</span>}>Daftar toilet</SectionTitle>}
        <div className="flex flex-col gap-2">
          {groups.map(({ building, list, floors }) => (
            <details key={building} className="group glass rounded-card" open={groups.length === 1}>
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{building}</span>
                  <span className="tabular text-sm text-muted">
                    {list.length} toilet · {floors.length} lantai
                  </span>
                </span>
                <ChevronDown className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <div className="border-t border-line px-5 pt-4 pb-5">
                <Button size="sm" variant="secondary" icon={Printer} onClick={() => printStickers(list.filter((t) => t.is_active))}>
                  Cetak semua QR gedung ini
                </Button>
                {floors.map((floor) => (
                  <section key={floor} className="mt-5">
                    <h3 className="mb-2 text-sm font-semibold text-muted">Lantai {floor}</h3>
                    <ul className="grid gap-2 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                      {list
                        .filter((t) => t.floor === floor)
                        .map((t) => (
                          <ToiletRow key={t.id} toilet={t} areas={areas.data ?? []} buildings={buildings} />
                        ))}
                    </ul>
                  </section>
                ))}
              </div>
            </details>
          ))}
        </div>
      </div>
    </div>
  );
}

function useSaveToilet() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: ToiletRequest }) =>
      unwrap(id ? api.PUT("/api/v1/admin/toilets/{id}", { params: { path: { id } }, body }) : api.POST("/api/v1/admin/toilets", { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: toiletsQuery.queryKey }),
  });
}

function ToiletRow({ toilet, areas, buildings }: { toilet: Toilet; areas: Area[]; buildings: string[] }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const save = useSaveToilet();
  const [mode, setMode] = useState<"view" | "edit" | "rotate">("view");
  const body = (patch: Partial<ToiletRequest>): ToiletRequest => ({
    area_id: toilet.area_id,
    building: toilet.building,
    floor: toilet.floor,
    kind: toilet.kind,
    label: toilet.label,
    is_active: toilet.is_active,
    ...patch,
  });

  const rotate = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/admin/toilets/{id}/rotate-qr", { params: { path: { id: toilet.id } } })),
    onSuccess: () => {
      setMode("view");
      toast("QR baru dibuat. Cetak ulang dan ganti stiker lama.");
      void queryClient.invalidateQueries({ queryKey: toiletsQuery.queryKey });
    },
  });

  if (mode === "edit") {
    return (
      <li className="rounded-xl border border-line p-4 md:col-span-2">
        <p className="text-sm font-semibold">Ubah toilet {toilet.label}</p>
        <ToiletForm
          initial={toilet}
          areas={areas}
          buildings={buildings}
          submitLabel="Simpan"
          pending={save.isPending}
          error={save.error}
          onCancel={() => setMode("view")}
          onSubmit={(patch) => save.mutate({ id: toilet.id, body: body(patch) }, { onSuccess: () => (setMode("view"), toast("Data toilet disimpan")) })}
        />
      </li>
    );
  }

  return (
    <li className={`flex flex-col gap-3 rounded-lg bg-ink/[0.04] p-4 ${toilet.is_active ? "" : "opacity-70"}`}>
      <div className="flex gap-4">
        <div
          className="size-24 shrink-0 overflow-hidden rounded-lg border border-line bg-page p-1 [&_svg]:size-full"
          role="img"
          aria-label={`QR untuk toilet ${toilet.label}`}
          dangerouslySetInnerHTML={{ __html: qrSvg(toilet.report_url) }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold">
              {TOILET_KIND[toilet.kind]} · {toilet.label}
            </p>
            {!toilet.is_active && <Badge>Nonaktif</Badge>}
          </div>
          <p className="text-xs text-muted">Area {areas.find((a) => a.id === toilet.area_id)?.name}</p>
        </div>
      </div>

      {mode === "rotate" ? (
        <Notice tone="warning">
          <p>QR lama langsung tidak berlaku. Stiker di pintu harus diganti dengan cetakan baru.</p>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="danger" loading={rotate.isPending} onClick={() => rotate.mutate()}>
              Ganti QR
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode("view")}>
              Batal
            </Button>
          </div>
          {rotate.isError && <p className="mt-2 text-danger">{errorMessage(rotate.error)}</p>}
        </Notice>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={Printer} disabled={!toilet.is_active} onClick={() => printStickers([toilet])}>
            Cetak QR
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMode("edit")}>
            Ubah
          </Button>
          <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => setMode("rotate")}>
            Ganti QR
          </Button>
          <Button
            size="sm"
            variant="ghost"
            loading={save.isPending}
            onClick={() =>
              save.mutate(
                { id: toilet.id, body: body({ is_active: !toilet.is_active }) },
                { onSuccess: () => toast(toilet.is_active ? "Toilet dinonaktifkan" : "Toilet diaktifkan lagi") },
              )
            }
          >
            {toilet.is_active ? "Nonaktifkan" : "Aktifkan"}
          </Button>
        </div>
      )}
      {save.isError && <Notice tone="danger">{errorMessage(save.error)}</Notice>}
    </li>
  );
}

function ToiletForm({
  initial,
  areas,
  buildings,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial?: Toilet;
  areas: Area[];
  buildings: string[];
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (body: ToiletRequest) => void;
  onCancel?: () => void;
}) {
  const [areaId, setAreaId] = useState(initial?.area_id ?? "");
  const selectedArea = areaId || (areas.length === 1 ? areas[0]!.id : "");
  const [building, setBuilding] = useState(initial?.building ?? "");
  const [floor, setFloor] = useState(String(initial?.floor ?? 1));
  const [label, setLabel] = useState(initial?.label ?? "");
  const [kind, setKind] = useState<Schemas["ToiletKind"]>(initial?.kind ?? "male");
  const fieldError = (field: string) => (error instanceof ApiError && error.field === field ? error.message : undefined);
  const known = ["area_id", "building", "floor", "label", "kind"].some(fieldError);
  const listId = `buildings-${initial?.id ?? "new"}`;

  if (areas.length === 0) {
    return <p className="mt-4 text-sm text-muted">Belum ada area. Tambahkan area dulu, lalu kembali ke sini.</p>;
  }

  return (
    <form
      className="@container mt-4 flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ area_id: selectedArea, building: building.trim(), floor: Number(floor), label: label.trim(), kind });
      }}
    >
      <div className="grid gap-4 @lg:grid-cols-2">
        <Field label="Gedung" error={fieldError("building")}>
          {({ id, describedBy, invalid }) => (
            <>
              <Input
                id={id}
                aria-describedby={describedBy}
                invalid={invalid}
                required
                maxLength={80}
                list={listId}
                autoComplete="off"
                value={building}
                onChange={(e) => setBuilding(e.target.value)}
              />
              <datalist id={listId}>
                {buildings.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Lantai" error={fieldError("floor")}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              required
              type="number"
              inputMode="numeric"
              min={-5}
              max={50}
              step={1}
              value={floor}
              onChange={(e) => setFloor(e.target.value)}
            />
          )}
        </Field>
        <Field label="Zona" hint="Contoh: Sayap timur, dekat tangga" error={fieldError("label")}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              required
              maxLength={80}
              autoComplete="off"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          )}
        </Field>
        <Field label="Peruntukan" error={fieldError("kind")}>
          {({ id }) => (
            <Select id={id} value={kind} onChange={(e) => setKind(e.target.value as Schemas["ToiletKind"])}>
              {KINDS.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Area" hint="Petugas di area ini yang menerima tugas" error={fieldError("area_id")} className="sm:col-span-2">
          {({ id, describedBy }) => (
            <Select id={id} aria-describedby={describedBy} required value={selectedArea} onChange={(e) => setAreaId(e.target.value)}>
              <option value="" disabled>
                Pilih area
              </option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      {error && !known && <Notice tone="danger">{errorMessage(error)}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" size={onCancel ? "sm" : "lg"} loading={pending} className={onCancel ? "" : "w-full md:w-auto"}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Batal
          </Button>
        )}
      </div>
    </form>
  );
}
