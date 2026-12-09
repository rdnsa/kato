import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Camera, MessageCircle, QrCode, type LucideIcon } from "lucide-react";
import { AppHeader } from "../components/brand";
import { buttonClass } from "../components/ui";

export const Route = createFileRoute("/")({
  component: Home,
});

const STEPS: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: QrCode, title: "Pindai QR", body: "Stiker ada di pintu setiap toilet." },
  { icon: Camera, title: "Ceritakan dan foto", body: "Tulis masalahnya, ambil satu foto." },
  { icon: MessageCircle, title: "Petugas dikabari", body: "Petugas area itu menerima tugas lewat WhatsApp." },
];

/** Landing: reporter door first (no login), management second. */
function Home() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 md:max-w-xl">
      <AppHeader action={<span className="text-xs font-medium text-muted">UPI Tasikmalaya</span>} />

      <main className="flex flex-1 flex-col pt-8 pb-4 md:justify-center md:pt-0">
        <div className="anim-rise">
          <h1 className="text-[2.5rem] leading-[1.08] font-semibold tracking-[-0.035em] md:text-[3.5rem]">
            Toilet kotor atau rusak? <span className="text-primary">Lapor dari sini.</span>
          </h1>
          <p className="mt-4 max-w-md font-serif text-lg leading-relaxed text-muted">
            Laporan langsung sampai ke petugas kebersihan di gedung itu, dan Anda bisa memantau statusnya.
          </p>

          <ol className="mt-8 flex flex-col gap-4">
            {STEPS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex items-start gap-3.5">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-page text-primary ring-1 ring-line">
                  <Icon className="size-5" strokeWidth={1.75} aria-hidden />
                </span>
                <span className="pt-0.5">
                  <span className="block text-[15px] font-semibold">{title}</span>
                  <span className="block text-sm text-muted">{body}</span>
                </span>
              </li>
            ))}
          </ol>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link to="/scan" className={buttonClass("primary", "lg", "sm:px-6")}>
              Laporkan keluhan <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link to="/admin" className={buttonClass("secondary", "lg", "sm:px-6")}>
              Masuk manajemen
            </Link>
          </div>
          <p className="mt-3 text-xs text-muted">Pelapor tidak perlu login atau memasang aplikasi.</p>
        </div>
      </main>

      <p className="safe-bottom pt-10 text-center text-xs text-muted">Kepedulian kecilmu, kenyamanan untuk semua.</p>
    </div>
  );
}
