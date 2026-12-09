import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Emblem } from "./brand";

/** Figma "Login/Create Account Manajemen": dark top with the title, white sheet with the form. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="relative isolate flex min-h-dvh flex-col bg-ink">
      <img
        src="/hero.jpg"
        alt=""
        className="absolute inset-x-0 top-0 -z-10 h-80 w-full object-cover opacity-50"
        onError={(e) => e.currentTarget.remove()}
      />
      <div className="mx-auto w-full max-w-md px-5 pb-8 text-page">
        <header className="safe-top flex items-center justify-between gap-3 border-b border-page/40 pb-3">
          <Link to="/" className="flex items-center gap-2 font-display text-[19px] font-semibold tracking-tight">
            <Emblem className="size-7 text-page" />
            Kato Report
          </Link>
          <span className="text-[11px] font-medium tracking-[0.08em] text-page/85 uppercase">UPI Tasikmalaya</span>
        </header>
        <h1 className="mt-8 text-display font-bold">{title}</h1>
        <p className="mt-2 text-sm text-page/85">{subtitle}</p>
      </div>
      <main className="anim-rise flex flex-1 flex-col rounded-t-[32px] bg-page">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-3">
          <span className="mx-auto h-1.5 w-10 rounded-full bg-line" aria-hidden />
          <div className="flex flex-1 flex-col pt-6">{children}</div>
          <p className="safe-bottom pt-8 text-center text-xs text-muted">Kepedulian kecilmu, kenyamanan untuk semua.</p>
        </div>
      </main>
    </div>
  );
}
