import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { AppHeader } from "../components/brand";
import { buttonClass } from "../components/ui";

export const Route = createFileRoute("/")({
  component: Home,
});

const STEPS = ["Pindai QR di pintu toilet.", "Ceritakan masalahnya dan ambil foto.", "Petugas di area itu dapat kabar lewat WhatsApp."];

/** Landing: two doors, reporter first (no login) and management second. */
function Home() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 md:max-w-xl">
      <AppHeader action={<span className="text-xs font-medium text-muted">UPI Tasikmalaya</span>} />

      <main className="flex flex-1 flex-col pt-10 md:justify-center md:pt-0">
        <h1 className="text-[2.75rem] leading-[1.06] font-semibold tracking-[-0.035em] md:text-[3.375rem]">
          <span className="-mx-1 inline-block rounded-full bg-warning-tint px-3 leading-[1.15]">Lapor</span> toilet kotor dalam 3 langkah.
        </h1>

        <ol className="mt-8 flex flex-col gap-3">
          {STEPS.map((step, i) => (
            <li key={step} className="flex items-baseline gap-3 font-serif text-lg leading-snug text-ink/80">
              <span className="w-4 shrink-0 font-sans text-sm font-semibold text-muted tabular">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>

        <div className="mt-10 flex flex-col gap-3">
          <Link to="/scan" className={buttonClass("primary", "lg")}>
            Laporkan keluhan <ArrowRight className="size-4" aria-hidden />
          </Link>
          <p className="text-center text-xs text-muted">Untuk pelapor, tanpa login.</p>
          <Link to="/admin" className={buttonClass("secondary", "lg", "mt-4")}>
            Masuk sebagai manajemen
          </Link>
        </div>
      </main>

      <p className="safe-bottom pt-10 text-center text-xs text-muted">Kepedulian kecilmu, kenyamanan untuk semua.</p>
    </div>
  );
}
