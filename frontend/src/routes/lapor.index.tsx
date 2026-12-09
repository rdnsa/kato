import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight, MapPin, QrCode, type LucideIcon } from "lucide-react";
import { AppHeader, BackNav, Footnote, Screen } from "../components/brand";

export const Route = createFileRoute("/lapor/")({
  component: ChooseMethod,
});

/** Two ways to name the toilet: scan its sticker, or pick it from the list. */
function ChooseMethod() {
  return (
    <Screen>
      <AppHeader action={<BackNav />} />
      <main className="flex flex-1 flex-col pt-4">
        <h1 className="text-display font-semibold">Laporkan keluhan</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted">Pilih cara menentukan lokasi toilet.</p>

        <div className="mt-8 flex flex-col gap-3">
          <Choice
            to="/scan"
            icon={QrCode}
            title="Pindai QR di pintu toilet"
            body="Lokasi terisi otomatis. Paling cepat dan tepat."
            primary
          />
          <Choice to="/lapor/manual" icon={MapPin} title="Pilih lokasi manual" body="Pilih gedung, lantai, dan toilet sendiri." />
        </div>
      </main>
      <Footnote />
    </Screen>
  );
}

function Choice({ to, icon: Icon, title, body, primary }: { to: "/scan" | "/lapor/manual"; icon: LucideIcon; title: string; body: string; primary?: boolean }) {
  return (
    <Link
      to={to}
      className={`group flex items-center gap-4 rounded-card border bg-page p-4 transition-[border-color] duration-200 ${
        primary ? "border-primary/40 hover:border-primary" : "border-line hover:border-line-strong"
      }`}
    >
      <span className={`grid size-12 shrink-0 place-items-center rounded-lg ${primary ? "bg-primary text-white" : "bg-primary-tint text-primary"}`}>
        <Icon className="size-6" strokeWidth={1.75} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-sm text-muted">{body}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink/35 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}
