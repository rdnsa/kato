import type { ReactNode } from "react";
import { AppHeader } from "./brand";

/** Supervisor sign-in and sign-up: title on the warm canvas, form on a white card. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5">
      <AppHeader action={<span className="text-xs font-medium text-muted">UPI Tasikmalaya</span>} />
      <main className="anim-rise flex flex-1 flex-col pt-8">
        <h1 className="text-display font-semibold">{title}</h1>
        <p className="mt-2 font-serif text-lg leading-relaxed text-muted">{subtitle}</p>
        <div className="mt-6 flex flex-col rounded-card border border-line bg-page p-5">{children}</div>
      </main>
      <p className="safe-bottom pt-10 text-center text-xs text-muted">Kepedulian kecilmu, kenyamanan untuk semua.</p>
    </div>
  );
}
