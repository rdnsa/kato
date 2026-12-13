import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, errorMessage, unwrap, type Schemas } from "../../api/client";
import { SectionTitle } from "../../components/admin";
import { useToast } from "../../components/toast";
import { Button, EmptyState, Field, Input, Notice, Panel, Skeleton } from "../../components/ui";
import { areasQuery, staffQuery, toiletsQuery } from "../../lib/admin";

/** Areas group toilets; staff are assigned per area, and dispatch picks staff by area (BR-12). */
export function AreasSection() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const areas = useQuery(areasQuery);
  const toilets = useQuery(toiletsQuery);
  const staff = useQuery(staffQuery);
  const [name, setName] = useState("");

  const create = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/admin/areas", { body: { name: name.trim() } })),
    onSuccess: (area) => {
      toast(`Area ${area.name} ditambahkan`);
      setName("");
      void queryClient.invalidateQueries({ queryKey: areasQuery.queryKey });
    },
  });

  return (
    <div className="form-and-list">
      <Panel className="mt-6">
        <h2 className="text-heading font-semibold">Tambah area</h2>
        <p className="mt-1 text-sm text-muted">Contoh: Gedung Dewi Sartika sisi utara. Petugas dan toilet dikelompokkan per area.</p>
        <form
          className="mt-4 flex flex-col gap-3 md:flex-row md:items-end lg:flex-col lg:items-stretch"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Field label="Nama area" className="md:flex-1">
            {({ id }) => <Input id={id} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Button type="submit" loading={create.isPending} className="md:min-h-12">
            Tambah area
          </Button>
        </form>
        {create.isError && (
          <div className="mt-3">
            <Notice tone="danger">{errorMessage(create.error)}</Notice>
          </div>
        )}
      </Panel>

      <div>
        <SectionTitle>Daftar area</SectionTitle>
        {areas.isPending && <Skeleton className="h-40" />}
        {areas.isError && <Notice tone="danger">{errorMessage(areas.error)}</Notice>}
        {areas.data &&
          (areas.data.length === 0 ? (
            <EmptyState title="Belum ada area">Tambahkan area dulu, lalu daftarkan toilet dan petugas ke area tersebut.</EmptyState>
          ) : (
            <ul className="grid gap-2 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {areas.data.map((area) => (
                <AreaRow
                  key={area.id}
                  area={area}
                  toilets={toilets.data?.filter((t) => t.area_id === area.id).length ?? 0}
                  staff={staff.data?.filter((s) => s.is_active && s.area_ids.includes(area.id)).length ?? 0}
                />
              ))}
            </ul>
          ))}
      </div>
    </div>
  );
}

function AreaRow({ area, toilets, staff }: { area: Schemas["AreaDto"]; toilets: number; staff: number }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(area.name);

  const rename = useMutation({
    mutationFn: () => unwrap(api.PUT("/api/v1/admin/areas/{id}", { params: { path: { id: area.id } }, body: { name: name.trim() } })),
    onSuccess: () => {
      setEditing(false);
      void queryClient.invalidateQueries({ queryKey: areasQuery.queryKey });
    },
  });

  return (
    <li className="glass rounded-card p-4">
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            rename.mutate();
          }}
        >
          <Input aria-label="Nama area" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          {rename.isError && <Notice tone="danger">{errorMessage(rename.error)}</Notice>}
          <div className="flex gap-2">
            <Button type="submit" size="sm" loading={rename.isPending}>
              Simpan
            </Button>
            <Button size="sm" variant="ghost" onClick={() => (setEditing(false), setName(area.name))}>
              Batal
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-semibold">{area.name}</p>
            <p className={`text-xs ${staff === 0 ? "text-danger" : "text-muted"}`}>
              {toilets} toilet · {staff === 0 ? "belum ada petugas aktif" : `${staff} petugas aktif`}
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            Ubah
          </Button>
        </div>
      )}
    </li>
  );
}
