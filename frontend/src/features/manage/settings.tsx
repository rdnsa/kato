import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, api, errorMessage, unwrap, type Schemas } from "../../api/client";
import { SectionTitle } from "../../components/admin";
import { useToast } from "../../components/toast";
import { Badge, Button, Field, Input, Notice, Panel, Skeleton, TextArea } from "../../components/ui";
import { formatPhone } from "../../lib/format";
import type { Tone } from "../../lib/labels";
import { qrSvg } from "./qr-sticker";

type Settings = Schemas["OperationalSettings"];
type NumberKey = Exclude<keyof Settings, "templates">;
type TemplateKey = keyof Settings["templates"];

const settingsQuery = { queryKey: ["settings"], queryFn: () => unwrap(api.GET("/api/v1/admin/settings")) };

export function SettingsSection() {
  return (
    <>
      <WhatsAppPanel />
      <OperationalSettingsForm />
    </>
  );
}

const WA_STATUS: Record<string, { label: string; tone: Tone }> = {
  ready: { label: "Terhubung", tone: "success" },
  qr_ready: { label: "Menunggu pindai QR", tone: "warning" },
  created: { label: "Menyiapkan sesi", tone: "info" },
  initializing: { label: "Menyiapkan sesi", tone: "info" },
  authenticating: { label: "Memverifikasi", tone: "info" },
  disconnected: { label: "Terputus", tone: "danger" },
  action_required: { label: "Perlu tindakan", tone: "danger" },
  failed: { label: "Gagal", tone: "danger" },
};

/** Every task and escalation goes out over this session, so a disconnect stalls dispatch. */
function WhatsAppPanel() {
  const queryClient = useQueryClient();
  const session = useQuery({
    queryKey: ["whatsapp"],
    queryFn: () => unwrap(api.GET("/api/v1/admin/whatsapp")),
    refetchInterval: (q) => (q.state.data?.status === "ready" ? 60_000 : 5_000),
  });
  const connect = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/admin/whatsapp/connect")),
    onSuccess: (data) => queryClient.setQueryData(["whatsapp"], data),
  });
  const s = session.data;
  const status = s ? (WA_STATUS[s.status] ?? { label: s.status, tone: "neutral" as Tone }) : null;
  const canConnect = s && ["disconnected", "failed", "action_required", "created"].includes(s.status);

  return (
    <Panel className="mt-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-heading font-semibold">WhatsApp pengirim</h2>
          <p className="mt-1 text-sm text-muted">Nomor ini mengirim tugas ke petugas dan eskalasi ke supervisor.</p>
        </div>
        {status && <Badge tone={status.tone}>{status.label}</Badge>}
      </div>

      {session.isPending && <Skeleton className="mt-4 h-16" />}
      {session.isError && (
        <div className="mt-4">
          <Notice tone="danger">{errorMessage(session.error)}</Notice>
        </div>
      )}
      {s?.status === "ready" && s.phone && <p className="tabular mt-4 font-semibold">{formatPhone(s.phone)}</p>}
      {s?.status === "qr_ready" && s.qr && (
        <div className="mt-4 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          {s.qr.startsWith("data:") ? (
            <img src={s.qr} alt="QR untuk menautkan WhatsApp" className="size-56 rounded-xl border border-line" />
          ) : (
            <div
              className="size-56 rounded-xl border border-line p-2 [&_svg]:size-full"
              role="img"
              aria-label="QR untuk menautkan WhatsApp"
              dangerouslySetInnerHTML={{ __html: qrSvg(s.qr) }}
            />
          )}
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
            <li>Buka WhatsApp di ponsel pengirim.</li>
            <li>Ketuk Perangkat tertaut, lalu Tautkan perangkat.</li>
            <li>Arahkan kamera ke QR ini. Halaman ini diperbarui sendiri.</li>
          </ol>
        </div>
      )}
      {canConnect && (
        <div className="mt-4 flex flex-col gap-3">
          <Notice tone="warning">Selama WhatsApp terputus, tugas baru tidak sampai ke petugas.</Notice>
          <Button className="w-full md:w-auto md:self-start" loading={connect.isPending} onClick={() => connect.mutate()}>
            Hubungkan WhatsApp
          </Button>
          {connect.isError && <Notice tone="danger">{errorMessage(connect.error)}</Notice>}
        </div>
      )}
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
  const fieldError = (field: string) =>
    save.error instanceof ApiError && save.error.field?.endsWith(field) ? save.error.message : undefined;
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
        <h3 className="font-bold">Template pesan WhatsApp</h3>
        <p className="mt-1 text-sm text-muted">Teks di dalam kurung kurawal diganti otomatis saat pesan dikirim.</p>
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
