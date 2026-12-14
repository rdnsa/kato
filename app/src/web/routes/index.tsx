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
  { icon: MessageCircle, title: "Petugas dikabari", body: "Petugas area itu menerima tugas lewat Telegram." },
];

/** Landing: reporter door first (no login), management second. */
function Home() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-3 md:max-w-2xl lg:max-w-[102rem] lg:px-8">
      <AppHeader action={<span className="text-xs font-medium text-muted lg:text-sm">UPI Tasikmalaya</span>} />

      <main className="pane flex flex-1 flex-col pt-6 lg:justify-center">
        <div className="split anim-rise">
          <div className="lg:mt-auto">
            <h1 className="text-[2.5rem] leading-[1.08] font-semibold tracking-[-0.035em] md:text-[3.5rem]">
              Toilet kotor atau rusak? <span className="text-primary">Lapor dari sini.</span>
            </h1>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted lg:mt-6 lg:text-lg">
              Laporan langsung sampai ke petugas kebersihan di gedung itu, dan Anda bisa memantau statusnya.
            </p>
          </div>

          <ol className="split-side mt-8 flex flex-col gap-5">
            {STEPS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex items-start gap-3.5 lg:glass lg:items-center lg:gap-6 lg:rounded-card lg:p-7">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-page/80 text-primary ring-1 ring-line lg:size-16 lg:rounded-xl">
                  <Icon className="size-5 lg:size-7" strokeWidth={1.75} aria-hidden />
                </span>
                <span className="pt-0.5">
                  <span className="block text-[15px] font-semibold lg:text-xl">{title}</span>
                  <span className="block text-sm text-muted lg:mt-1 lg:text-base">{body}</span>
                </span>
              </li>
            ))}
          </ol>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Link to="/lapor" className={buttonClass("primary", "lg", "sm:px-6")}>
              Laporkan keluhan <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link to="/admin" className={buttonClass("secondary", "lg", "sm:px-6")}>
              Masuk manajemen
            </Link>
          </div>
        </div>
      </main>

      <div className="safe-bottom pt-10" aria-hidden />
    </div>
  );
}
