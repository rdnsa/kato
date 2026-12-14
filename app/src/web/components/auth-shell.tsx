import { useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AppHeader, BackNav } from "./brand";

/** Supervisor sign-in and sign-up: title and form on the glass pane. */
/** `backTo` is fixed, not history: history.back() would land on /admin, which redirects straight here again. */
export function AuthShell({ title, subtitle, backTo, children }: { title: string; subtitle: string; backTo: "/" | "/admin/login"; children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-3 md:max-w-2xl lg:max-w-[102rem] lg:px-8">
      <AppHeader action={<BackNav onBack={() => void navigate({ to: backTo })} />} />
      <main className="pane anim-rise flex flex-1 flex-col pt-6 lg:justify-center">
        <div className="split">
          <div className="lg:self-center lg:row-span-full">
            <h1 className="text-display font-semibold">{title}</h1>
            <p className="mt-2 text-[15px] leading-relaxed text-muted lg:mt-4 lg:max-w-md lg:text-lg">{subtitle}</p>
          </div>
          <div className="split-side mt-6 flex flex-col lg:glass lg:rounded-card lg:p-8">{children}</div>
        </div>
      </main>
      <div className="safe-bottom pt-10" aria-hidden />
    </div>
  );
}
