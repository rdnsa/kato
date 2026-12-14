import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { Button, ButtonLink } from "../components/ui";
import { Footnote, Screen } from "../components/brand";
import { useToast } from "../components/toast";
import { flushPendingReports } from "../features/report/offline-queue";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Root,
  notFoundComponent: NotFound,
  errorComponent: RouteError,
});

function Root() {
  useQueuedReportsFlush();
  return <Outlet />;
}

/** Sends reports parked while offline as soon as the browser is back online. */
function useQueuedReportsFlush() {
  const toast = useToast();
  useEffect(() => {
    let running = false;
    const flush = async () => {
      if (running || !navigator.onLine) return;
      running = true;
      try {
        const { sent, failed } = await flushPendingReports();
        for (const receipt of sent) toast(`Laporan tertunda terkirim: ${receipt.ticket_number}`);
        for (const { message } of failed) toast(`Laporan tertunda ditolak: ${message}`, "danger");
      } finally {
        running = false;
      }
    };
    void flush();
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, [toast]);
}

function NotFound() {
  return (
    <Screen>
      <main className="pane flex flex-1 flex-col my-3 justify-center gap-4">
        <h1 className="text-title font-semibold">Halaman tidak ditemukan</h1>
        <p className="text-muted">Tautan ini mungkin salah ketik atau sudah tidak berlaku.</p>
        <ButtonLink to="/" variant="secondary" className="self-start">
          Kembali ke beranda
        </ButtonLink>
      </main>
      <Footnote />
    </Screen>
  );
}

/** Last-resort screen for render errors; queries handle their own API errors inline. */
function RouteError({ error, reset }: ErrorComponentProps) {
  return (
    <Screen>
      <main className="pane flex flex-1 flex-col my-3 justify-center gap-4">
        <h1 className="text-title font-semibold">Halaman gagal dimuat</h1>
        <p className="text-muted">Coba muat ulang. Kalau masih gagal, laporkan ke administrator dengan pesan berikut.</p>
        <p className="rounded-lg bg-ink/[0.04] px-4 py-3 text-sm break-words">{error instanceof Error ? error.message : String(error)}</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => (reset(), location.reload())}>Muat ulang</Button>
          <ButtonLink to="/" variant="secondary">
            Kembali ke beranda
          </ButtonLink>
        </div>
      </main>
      <Footnote />
    </Screen>
  );
}
