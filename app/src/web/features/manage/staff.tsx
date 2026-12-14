import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, api, errorMessage, unwrap, type Schemas } from "../../api/client";
import { SectionTitle } from "../../components/admin";
import { useToast } from "../../components/toast";
import { Check } from "lucide-react";
import { Avatar, Badge, Button, Chip, EmptyState, Field, Input, Notice, Panel, Skeleton } from "../../components/ui";
import { areasQuery, staffQuery } from "../../lib/admin";
import { formatPhone } from "../../lib/format";

type StaffRequest = Schemas["StaffRequest"];
type Staff = Schemas["StaffView"];

/** Staff are never deleted: past assignments reference them, so they are deactivated instead. */
export function StaffSection() {
  const toast = useToast();
  const staff = useQuery(staffQuery);
  const areas = useQuery(areasQuery);
  const save = useSaveStaff();
  const [formKey, setFormKey] = useState(0);

  return (
    <div className="form-and-list">
      <Panel className="mt-6">
        <h2 className="text-heading font-semibold">Tambah petugas</h2>
        <p className="mt-1 text-sm text-muted">
          Setelah ditambahkan, kirim link Telegram ke petugas. Tugas baru bisa dikirim setelah ia membuka link itu dan menekan Start.
        </p>
        <StaffForm
          key={formKey}
          areas={areas.data ?? []}
          submitLabel="Tambah petugas"
          pending={save.isPending}
          error={save.error}
          onSubmit={(body) =>
            save.mutate(
              { body },
              {
                onSuccess: (s) => {
                  toast(`${s.name} ditambahkan`);
                  setFormKey((k) => k + 1);
                },
              },
            )
          }
        />
      </Panel>

      <div>
        <SectionTitle aside={staff.data && <span className="tabular text-sm text-muted">{staff.data.filter((s) => s.is_active).length} aktif</span>}>
          Daftar petugas
        </SectionTitle>
        {staff.isPending && <Skeleton className="h-48" />}
        {staff.isError && <Notice tone="danger">{errorMessage(staff.error)}</Notice>}
        {staff.data &&
          (staff.data.length === 0 ? (
            <EmptyState title="Belum ada petugas">Petugas yang ditambahkan akan menerima tugas sesuai areanya.</EmptyState>
          ) : (
            <ul className="grid gap-2 md:grid-cols-2 lg:grid-cols-1 lg:gap-3 xl:grid-cols-2">
              {[...staff.data]
                .sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name, "id"))
                .map((s) => (
                  <StaffRow key={s.id} staff={s} areas={areas.data ?? []} />
                ))}
            </ul>
          ))}
      </div>
    </div>
  );
}

function useSaveStaff() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: StaffRequest }) =>
      unwrap(id ? api.PUT("/api/v1/admin/staff/{id}", { params: { path: { id } }, body }) : api.POST("/api/v1/admin/staff", { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: staffQuery.queryKey }),
  });
}

function StaffRow({ staff, areas }: { staff: Staff; areas: Schemas["AreaDto"][] }) {
  const toast = useToast();
  const save = useSaveStaff();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const disconnect = useMutation({
    mutationFn: () => unwrap(api.DELETE("/api/v1/admin/staff/{id}/telegram", { params: { path: { id: staff.id } } })),
    onSuccess: () => {
      toast(`Telegram ${staff.name} diputuskan`);
      return queryClient.invalidateQueries({ queryKey: staffQuery.queryKey });
    },
  });
  const [showLink, setShowLink] = useState(false);
  const copyLink = () =>
    navigator.clipboard.writeText(staff.telegram_link).then(
      () => toast(`Link Telegram ${staff.name} disalin`),
      () => setShowLink(true),
    );
  const body = (patch: Partial<StaffRequest>): StaffRequest => ({
    name: staff.name,
    whatsapp: staff.whatsapp,
    area_ids: staff.area_ids,
    is_active: staff.is_active,
    ...patch,
  });

  if (editing) {
    return (
      <li className="rounded-xl border border-line p-4 md:col-span-2">
        <p className="text-sm font-semibold">Ubah {staff.name}</p>
        <StaffForm
          initial={staff}
          areas={areas}
          submitLabel="Simpan"
          pending={save.isPending}
          error={save.error}
          onCancel={() => setEditing(false)}
          onSubmit={(patch) => save.mutate({ id: staff.id, body: body(patch) }, { onSuccess: () => (setEditing(false), toast("Data petugas disimpan")) })}
        />
      </li>
    );
  }

  return (
    <li className={`flex flex-col gap-3 glass rounded-card p-4 ${staff.is_active ? "" : "opacity-70"}`}>
      <div className="flex items-start gap-3">
        <Avatar name={staff.name} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{staff.name}</p>
          <p className="tabular text-sm text-muted">{formatPhone(staff.whatsapp)}</p>
        </div>
        <Badge tone={staff.is_active ? "success" : "neutral"}>{staff.is_active ? "Aktif" : "Nonaktif"}</Badge>
      </div>
      <p className="text-xs text-muted">{staff.area_ids.length === 0 ? "Belum ditugaskan ke area mana pun" : areaSummary(staff.area_ids, areas)}</p>
      <p className={`text-xs ${staff.telegram_connected ? "text-success" : "text-warning"}`}>
        {staff.telegram_connected ? "Telegram terhubung" : "Telegram belum terhubung, belum bisa menerima tugas"}
      </p>
      {showLink && <p className="text-xs break-all select-all">{staff.telegram_link}</p>}
      {(save.error ?? disconnect.error) && <Notice tone="danger">{errorMessage(save.error ?? disconnect.error)}</Notice>}
      <div className="flex flex-wrap gap-2">
        {staff.telegram_connected ? (
          <Button size="sm" variant="secondary" loading={disconnect.isPending} onClick={() => disconnect.mutate()}>
            Putuskan
          </Button>
        ) : (
          <Button size="sm" variant="tint" onClick={() => void copyLink()}>
            Salin link
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
          Ubah
        </Button>
        <Button
          size="sm"
          variant="ghost"
          loading={save.isPending}
          onClick={() =>
            save.mutate(
              { id: staff.id, body: body({ is_active: !staff.is_active }) },
              { onSuccess: () => toast(staff.is_active ? `${staff.name} dinonaktifkan` : `${staff.name} diaktifkan lagi`) },
            )
          }
        >
          {staff.is_active ? "Nonaktifkan" : "Aktifkan"}
        </Button>
      </div>
    </li>
  );
}

function StaffForm({
  initial,
  areas,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial?: Staff;
  areas: Schemas["AreaDto"][];
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (body: StaffRequest) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [whatsapp, setWhatsapp] = useState(initial?.whatsapp.replace(/^62/, "0") ?? "");
  const [areaIds, setAreaIds] = useState<string[]>(initial?.area_ids ?? []);
  const fieldError = (field: string) => (error instanceof ApiError && error.field === field ? error.message : undefined);

  return (
    <form
      className="@container mt-4 flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ name: name.trim(), whatsapp: whatsapp.trim(), area_ids: areaIds });
      }}
    >
      <div className="grid gap-4 @lg:grid-cols-2">
        <Field label="Nama" error={fieldError("name")}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              required
              maxLength={80}
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="Nomor HP" hint="Contoh: 0812 3456 7890" error={fieldError("whatsapp")}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              required
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
            />
          )}
        </Field>
      </div>
      <AreaPicker areas={areas} value={areaIds} onChange={setAreaIds} />
      {error && !fieldError("name") && !fieldError("whatsapp") && <Notice tone="danger">{errorMessage(error)}</Notice>}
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

/** "Gedung A – Isola Lt. 2–4" splits into the building and "Lt. 2–4"; a name without "Lt." covers the whole building. */
function splitArea(name: string): [building: string, floors: string] {
  const m = /^(.*?)\s+(Lt\.?\s.*)$/i.exec(name);
  return m ? [m[1]!, m[2]!] : [name, "Semua lantai"];
}

/** Every building on its own row with its floors as toggles, so several buildings and floors are picked in one pass. */
function AreaPicker({ areas, value, onChange }: { areas: Schemas["AreaDto"][]; value: string[]; onChange: (ids: string[]) => void }) {
  const groups = new Map<string, Schemas["AreaDto"][]>();
  for (const a of [...areas].sort((x, y) => x.name.localeCompare(y.name, "id", { numeric: true }))) {
    const building = splitArea(a.name)[0];
    groups.set(building, [...(groups.get(building) ?? []), a]);
  }
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const toggleAll = (ids: string[], on: boolean) => onChange(on ? [...new Set([...value, ...ids])] : value.filter((x) => !ids.includes(x)));
  const count = value.filter((id) => areas.some((a) => a.id === id)).length;

  if (areas.length === 0) {
    return (
      <div>
        <p className="text-sm font-semibold">Area tugas</p>
        <p className="mt-1 text-sm text-muted">Belum ada area. Tambahkan dulu di bagian Area.</p>
      </div>
    );
  }
  return (
    <fieldset className="border-t border-line pt-3">
      <legend className="pr-2 text-sm font-semibold">Area tugas</legend>
      <p className="text-xs text-muted">{count === 0 ? "Belum ada yang dipilih. Petugas tanpa area tidak menerima tugas." : `${count} area dipilih. Tekan lantai untuk memilih atau membatalkan.`}</p>
      <ul className="mt-2 divide-y divide-line">
        {[...groups].map(([building, list]) => {
          const ids = list.map((a) => a.id);
          const all = ids.every((id) => value.includes(id));
          return (
            <li key={building} className="flex flex-col gap-2 py-2.5 @lg:flex-row @lg:items-center @lg:gap-4">
              <p className="text-sm font-medium @lg:w-56 @lg:shrink-0">{building}</p>
              <div className="flex flex-wrap gap-2">
                {list.length > 1 && (
                  <Chip selected={all} onClick={() => toggleAll(ids, !all)}>
                    {all && <Check className="mr-1 inline size-3.5 align-[-2px]" strokeWidth={2.5} aria-hidden />}
                    Semua lantai
                  </Chip>
                )}
                {list.map((a) => (
                  <Chip key={a.id} selected={value.includes(a.id)} onClick={() => toggle(a.id)} aria-label={`${building}, ${splitArea(a.name)[1]}`}>
                    {value.includes(a.id) && <Check className="mr-1 inline size-3.5 align-[-2px]" strokeWidth={2.5} aria-hidden />}
                    {splitArea(a.name)[1]}
                  </Chip>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

/** "Gedung A – Isola Lt. 2, 3, 4 · Gedung B – Masjid At-Tarbiyah"; "(semua lantai)" when every floor of a building is covered. */
function areaSummary(ids: string[], areas: Schemas["AreaDto"][]): string {
  const byBuilding = new Map<string, string[]>();
  for (const a of areas.filter((x) => ids.includes(x.id))) {
    const [building, floors] = splitArea(a.name);
    byBuilding.set(building, [...(byBuilding.get(building) ?? []), floors.replace(/^Lt\.?\s*/i, "")]);
  }
  return [...byBuilding]
    .sort(([a], [b]) => a.localeCompare(b, "id"))
    .map(([building, floors]) => {
      const total = areas.filter((a) => splitArea(a.name)[0] === building).length;
      if (floors.includes("Semua lantai")) return building;
      if (total > 1 && floors.length === total) return `${building} (semua lantai)`;
      return `${building} Lt. ${floors.sort((a, b) => a.localeCompare(b, "id", { numeric: true })).join(", ")}`;
    })
    .join(" · ");
}
