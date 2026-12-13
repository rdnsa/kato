import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Check, Clock, MapPin } from "lucide-react";
import { useState } from "react";
import { api, ApiError, errorMessage, postForm, taskPhotoUrl, unwrap, type Schemas } from "../api/client";
import { AppHeader, Footnote, Screen } from "../components/brand";
import { CameraCapture } from "../components/camera";
import { Badge, Button, Notice, Skeleton } from "../components/ui";
import { formatDateTime, relativeDeadline } from "../lib/format";
import { ISSUE_CATEGORY, TICKET_STATUS, TOILET_KIND } from "../lib/labels";

export const Route = createFileRoute("/t/$token")({
  component: TaskPage,
});

/** Opened from the Telegram link: accept, then send the proof photo (Figma "Petugas take photo"). */
function TaskPage() {
  const { token } = Route.useParams();
  const queryClient = useQueryClient();
  const [camera, setCamera] = useState(false);
  const key = ["task", token];

  const task = useQuery({
    queryKey: key,
    queryFn: () => unwrap(api.GET("/api/v1/tasks/{token}", { params: { path: { token } } })),
  });

  const accept = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/tasks/{token}/accept", { params: { path: { token } } })),
    onSuccess: (view) => queryClient.setQueryData(key, view),
  });

  const sendProof = async (photo: Blob) => {
    const form = new FormData();
    form.set("photo", photo, "bukti.jpg");
    const view = await postForm<Schemas["TaskView"]>(`/api/v1/tasks/${encodeURIComponent(token)}/proof`, form);
    queryClient.setQueryData(key, view);
    setCamera(false);
  };

  if (task.isPending) {
    return (
      <Screen>
        <AppHeader />
        <Skeleton className="mt-6 h-10 w-2/3" />
        <Skeleton className="mt-6 aspect-[4/3]" />
        <Skeleton className="mt-6 h-32" />
      </Screen>
    );
  }

  if (task.isError) {
    const gone = task.error instanceof ApiError && (task.error.status === 410 || task.error.status === 404);
    return (
      <Screen>
        <AppHeader />
        <main className="pane flex flex-1 flex-col gap-4 pt-6">
          <h1 className="text-title font-semibold">{gone ? "Tautan tugas tidak berlaku" : "Tugas belum bisa dibuka"}</h1>
          <p className="text-muted">
            {gone ? "Tugas ini sudah dialihkan ke petugas lain atau sudah ditutup. Tidak ada yang perlu dikerjakan dari tautan ini." : errorMessage(task.error)}
          </p>
        </main>
        <Footnote />
      </Screen>
    );
  }

  const view = task.data;
  if (view.status === "resolved") return <Finished ticket={view.ticket_number} />;

  return (
    <Screen>
      <AppHeader />
      <main className="pane flex flex-1 flex-col pt-6 lg:justify-center">
        <div className="split">
          <div>
            <p className="text-sm text-muted">Halo, {view.staff_name}</p>
            <h1 className="mt-1 text-title font-semibold">
              Tugas <span className="whitespace-nowrap tabular">{view.ticket_number}</span>
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge tone={TICKET_STATUS[view.status].tone}>{TICKET_STATUS[view.status].label}</Badge>
              {view.deadline_at && !view.accepted_at && (
                <span className="flex items-center gap-1 text-sm text-warning">
                  <Clock className="size-4" aria-hidden /> {relativeDeadline(view.deadline_at)}
                </span>
              )}
            </div>

            <p className="mt-5 flex items-start gap-2 font-semibold">
              <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
              {view.building} · Lt. {view.floor} · {view.toilet_label} · {TOILET_KIND[view.toilet_kind]}
            </p>
          </div>

          <img
            src={taskPhotoUrl(token)}
            alt="Foto dari pelapor"
            width={1600}
            height={1200}
            className="split-side mt-4 aspect-[4/3] w-full rounded-card bg-ink/[0.05] object-cover"
          />

          <section className="mt-5 flex flex-col gap-4">
            <div>
              <h2 className="text-xs font-semibold text-muted">Keluhan pelapor</h2>
              <p className="mt-1 leading-relaxed">{view.description}</p>
            </div>
            {view.issue_categories.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {view.issue_categories.map((c) => (
                  <Badge key={c}>{ISSUE_CATEGORY[c]}</Badge>
                ))}
              </div>
            )}
            {view.task_suggestion && (
              <div className="rounded-lg bg-ink/[0.04] px-4 py-3">
                <h2 className="text-xs font-semibold text-muted">Yang perlu dikerjakan</h2>
                <p className="mt-1 leading-relaxed">{view.task_suggestion}</p>
              </div>
            )}
            {view.accepted_at && <p className="text-sm text-muted">Diterima {formatDateTime(view.accepted_at)}</p>}
          </section>

          <div className="mt-8 flex flex-col gap-3">
            {accept.isError && <Notice tone="danger">{errorMessage(accept.error)}</Notice>}
            {view.can_accept && (
              <Button loading={accept.isPending} onClick={() => accept.mutate()}>
                Terima tugas
              </Button>
            )}
            {view.can_complete && <Button onClick={() => setCamera(true)}>Ambil foto bukti</Button>}
            {view.can_complete && <p className="text-center text-xs text-muted">Foto kondisi toilet setelah dibersihkan, dari sudut yang mirip foto pelapor.</p>}
            {!view.can_accept && !view.can_complete && <Notice tone="neutral">Tugas ini sedang tidak menunggu tindakan darimu.</Notice>}
          </div>
        </div>
      </main>
      <Footnote />

      {camera && <CameraCapture onClose={() => setCamera(false)} onConfirm={sendProof} />}
    </Screen>
  );
}

/** Figma "Petugas · Laporan sudah diterima". */
function Finished({ ticket }: { ticket: string }) {
  return (
    <div className="grid min-h-dvh place-items-center px-5">
      <div className="w-full max-w-sm overflow-hidden pane !p-0 text-center">
        <div className="grid place-items-center bg-success/10 pt-8 pb-6">
          <span className="anim-pop grid size-20 place-items-center rounded-full bg-success text-white">
            <Check className="size-10" strokeWidth={3} aria-hidden />
          </span>
        </div>
        <div className="px-6 pt-5 pb-6">
          <h1 className="text-heading font-semibold">Laporan terselesaikan</h1>
          <p className="mt-2 text-sm text-muted">
            Tiket <span className="font-semibold text-ink tabular">{ticket}</span> selesai ditangani. Terima kasih atas kerja Anda!
          </p>
          <p className="mt-6 text-xs text-muted">Halaman ini boleh ditutup.</p>
        </div>
      </div>
    </div>
  );
}
