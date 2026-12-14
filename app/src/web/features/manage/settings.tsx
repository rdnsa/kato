import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, api, errorMessage, unwrap, type Schemas } from "../../api/client";
import { SectionTitle } from "../../components/admin";
import { useToast } from "../../components/toast";
import { Badge, Button, buttonClass, Field, Input, Notice, Panel, Skeleton, TextArea } from "../../components/ui";
import { meQuery } from "../../lib/admin";

type Settings = Schemas["OperationalSettings"];
type NumberKey = Exclude<keyof Settings, "templates">;
type TemplateKey = keyof Settings["templates"];

const settingsQuery = { queryKey: ["settings"], queryFn: () => unwrap(api.GET("/api/v1/admin/settings")) };

export function SettingsSection() {
  return (
    <div className="form-and-list">
      <TelegramPanel />
      <div>
        <OperationalSettingsForm />
      </div>
    </div>
  );
}

/** Escalations go to the chat of each supervisor who connected one. */
function TelegramPanel() {
  const toast = useToast();
  const queryClient = useQueryClient();
  // Pressing Start happens in the Telegram app, so poll until the connection shows up.
  const { data: me } = useQuery({ ...meQuery, staleTime: 0, refetchInterval: (q) => (q.state.data?.telegram_connected ? false : 5_000) });
  const disconnect = useMutation({
    mutationFn: () => unwrap(api.DELETE("/api/v1/admin/me/telegram")),
    onSuccess: () => {
      toast("Telegram diputuskan");
      return queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
    },
  });
  if (!me) return <Skeleton className="mt-6 h-40" />;

  return (
    <Panel className="mt-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-heading font-semibold">Telegram Anda</h2>
          <p className="mt-1 text-sm text-muted">Tiket yang ditolak atau tidak direspons petugas dikirim ke sini.</p>
        </div>
        <Badge tone={me.telegram_connected ? "success" : "warning"}>{me.telegram_connected ? "Terhubung" : "Belum terhubung"}</Badge>
      </div>
      <div className="mt-4 flex flex-col gap-3">
        {me.telegram_connected ? (
          <Button variant="secondary" className="w-full md:w-auto md:self-start" loading={disconnect.isPending} onClick={() => disconnect.mutate()}>
            Putuskan Telegram
          </Button>
        ) : (
          <>
            <a href={me.telegram_link} target="_blank" rel="noreferrer" className={buttonClass("primary", "lg", "w-full md:w-auto md:self-start")}>
              Hubungkan Telegram
            </a>
            <p className="text-sm text-muted">Di Telegram, tekan Start. Halaman ini diperbarui sendiri.</p>
          </>
        )}
        {disconnect.isError && <Notice tone="danger">{errorMessage(disconnect.error)}</Notice>}
      </div>
      <p className="mt-4 text-sm text-muted">Link untuk petugas ada di bagian Petugas.</p>
    </Panel>
  );
}

const NUMBER_FIELDS: { key: NumberKey; label: string; hint: string; min: number; max: number }[] = [
  { key: "response_timeout_minutes", label: "Batas respons petugas", hint: "Menit sebelum tugas dieskalasi ke supervisor", min: 1, max: 120 },
  { key: "min_description_chars", label: "Panjang keluhan minimal", hint: "Jumlah karakter deskripsi dari pelapor", min: 5, max: 200 },
  { key: "reports_per_device_per_hour", label: "Batas laporan per ponsel", hint: "Laporan per jam dari satu perangkat", min: 1, max: 100 },
  { key: "problem_toilet_threshold", label: "Ambang toilet bermasalah", hint: "Jumlah laporan dalam satu periode rekap", min: 1, max: 1000 },
  { key: "monthly_report_day", label: "Tanggal rekap bulanan", hint: "Dikirim lewat email, tanggal 1–28", min: 1, max: 28 },
  { key: "monthly_report_hour", label: "Jam rekap bulanan", hint: "Jam WIB, 0–23", min: 0, max: 23 },
];

const TEMPLATE_FIELDS: { key: TemplateKey; label: string; placeholders: string }[] = [
  { key: "assignment", label: "Pesan tugas baru", placeholders: "{ticket} {location} {issues} {task} {link} {minutes}" },
  { key: "accepted", label: "Pesan setelah tugas diterima", placeholders: "{ticket} {location} {task} {link}" },
  { key: "escalation", label: "Pesan eskalasi ke supervisor", placeholders: "{ticket} {location} {issues} {reason} {staff} {staff_phone} {link}" },
];

function OperationalSettingsForm() {
  const settings = useQuery(settingsQuery);
  return (
    <>
      <SectionTitle>Aturan operasional</SectionTitle>
      {settings.isPending && <Skeleton className="h-96" />}
      {settings.isError && <Notice tone="danger">{errorMessage(settings.error)}</Notice>}
      {settings.data && <SettingsForm initial={settings.data} />}
    </>
  );
}

function SettingsForm({ initial }: { initial: Settings }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(initial);
  const save = useMutation({
    mutationFn: (body: Settings) => unwrap(api.PUT("/api/v1/admin/settings", { body })),
    onSuccess: (saved) => {
      queryClient.setQueryData(settingsQuery.queryKey, saved);
      setDraft(saved);
      toast("Pengaturan disimpan");
    },
  });
  const fieldError = (field: string) => (save.error instanceof ApiError && save.error.field?.endsWith(field) ? save.error.message : undefined);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(draft);
      }}
    >
      <Panel>
        <p className="text-sm text-muted">Perubahan berlaku untuk tiket baru. Tiket yang sedang berjalan memakai aturan saat tiket dibuat.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {NUMBER_FIELDS.map((f) => (
            <Field key={f.key} label={f.label} hint={f.hint} error={fieldError(f.key)}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  type="number"
                  inputMode="numeric"
                  required
                  min={f.min}
                  max={f.max}
                  step={1}
                  className="tabular"
                  value={String(draft[f.key])}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.valueAsNumber })}
                />
              )}
            </Field>
          ))}
        </div>
      </Panel>

      <Panel>
        <h3 className="font-bold">Template pesan Telegram</h3>
        <p className="mt-1 text-sm text-muted">Teks di dalam kurung kurawal diganti otomatis saat pesan dikirim. Apit kata dengan *bintang* untuk menebalkannya.</p>
        <div className="mt-4 flex flex-col gap-4">
          {TEMPLATE_FIELDS.map((f) => (
            <Field key={f.key} label={f.label} hint={`Bisa dipakai: ${f.placeholders}`} error={fieldError(f.key)}>
              {({ id, describedBy, invalid }) => (
                <TextArea
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  required
                  maxLength={2000}
                  rows={7}
                  className="field-sizing-content text-sm"
                  value={draft.templates[f.key]}
                  onChange={(e) => setDraft({ ...draft, templates: { ...draft.templates, [f.key]: e.target.value } })}
                />
              )}
            </Field>
          ))}
        </div>
      </Panel>

      {save.isError && !(save.error instanceof ApiError && save.error.field) && <Notice tone="danger">{errorMessage(save.error)}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" loading={save.isPending} disabled={!dirty} className="w-full md:w-auto">
          Simpan pengaturan
        </Button>
        {dirty && (
          <Button variant="ghost" onClick={() => setDraft(initial)}>
            Batalkan perubahan
          </Button>
        )}
      </div>
    </form>
  );
}
