import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { api, errorMessage, unwrap } from "../api/client";
import { AppHeader, BackNav, Footnote, Screen } from "../components/brand";
import { ButtonLink, Notice, Skeleton } from "../components/ui";
import { ReportForm } from "../features/report/report-form";

export const Route = createFileRoute("/r/$qrToken")({
  component: ScannedReport,
});

/** Opened from a sticker: the QR fixes the location, then the shared report form. */
function ScannedReport() {
  const { qrToken } = Route.useParams();

  const toilet = useQuery({
    queryKey: ["public-toilet", qrToken],
    queryFn: () => unwrap(api.GET("/api/v1/toilets/{qr_token}", { params: { path: { qr_token: qrToken } } })),
    staleTime: 60_000,
  });

  if (toilet.isPending) {
    return (
      <Screen>
        <AppHeader action={<BackNav fallback="/lapor" />} />
        <Skeleton className="mt-6 h-24" />
        <Skeleton className="mt-6 h-40" />
        <Skeleton className="mt-6 h-36" />
      </Screen>
    );
  }

  if (toilet.isError) {
    return (
      <Screen>
        <AppHeader action={<BackNav fallback="/lapor" />} />
        <main className="flex flex-1 flex-col gap-4 pt-8">
          <h1 className="text-title font-semibold">QR tidak bisa dipakai</h1>
          <Notice tone="danger">{errorMessage(toilet.error)}</Notice>
          <p className="text-sm text-muted">
            Stiker ini mungkin sudah diganti. Coba pindai QR lain di toilet yang sama, atau sampaikan ke petugas kebersihan.
          </p>
          <div className="flex flex-wrap gap-2">
            <ButtonLink to="/scan" variant="secondary">
              Pindai ulang
            </ButtonLink>
            <ButtonLink to="/lapor/manual" variant="ghost">
              Pilih lokasi manual
            </ButtonLink>
          </div>
        </main>
        <Footnote />
      </Screen>
    );
  }

  return <ReportForm place={toilet.data} minChars={toilet.data.min_description_chars} target={{ qrToken }} />;
}
