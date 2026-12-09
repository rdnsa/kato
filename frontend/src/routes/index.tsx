import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Emblem } from "../components/brand";

export const Route = createFileRoute("/")({
  component: Home,
});

/** Figma "Home Page FIX": one dark screen, two doors (reporter, management). */
function Home() {
  return (
    <div className="relative isolate min-h-dvh overflow-hidden bg-ink text-page">
      {/* Optional campus photo (public/hero.jpg); without it the ink ground stands alone. */}
      <img
        src="/hero.jpg"
        alt=""
        fetchPriority="high"
        className="absolute inset-0 -z-10 size-full object-cover opacity-55"
        onError={(e) => e.currentTarget.remove()}
      />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-ink/30 via-ink/55 to-ink/90" aria-hidden />

      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 md:max-w-xl">
        <header className="safe-top flex items-center justify-between gap-3 border-b border-page/40 pb-3">
          <Link to="/" className="flex items-center gap-2 font-display text-[19px] font-semibold tracking-tight">
            <Emblem className="size-7 text-page" />
            Kato Report
          </Link>
          <span className="text-xs font-medium text-page/85">UPI Tasikmalaya</span>
        </header>

        <main className="flex flex-1 flex-col pt-10 md:justify-center md:pt-0">
          <h1 className="text-display font-bold">Lapor toilet kotor dalam 3 langkah.</h1>
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-page/85">
            Pindai QR di pintu toilet, ceritakan masalahnya, lalu kirim fotonya. Petugas di area itu langsung dapat kabar lewat
            WhatsApp.
          </p>

          <div className="mt-10 flex flex-col gap-3">
            <Link
              to="/scan"
              className="flex min-h-14 items-center justify-center gap-2 rounded-full bg-page px-6 text-label-lg font-semibold text-ink transition-transform active:scale-[0.98]"
            >
              Pelapor · Laporkan keluhan <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link
              to="/admin"
              className="flex min-h-14 items-center justify-center rounded-full border border-page/80 px-6 text-label-lg font-semibold text-page transition-colors hover:bg-page/10"
            >
              Manajemen · Melihat laporan
            </Link>
            <p className="text-center text-xs text-page/75">Untuk pelapor, tanpa login.</p>
          </div>
        </main>

        <p className="safe-bottom pt-10 text-center text-xs text-page/75">Kepedulian kecilmu, kenyamanan untuk semua.</p>
      </div>
    </div>
  );
}
