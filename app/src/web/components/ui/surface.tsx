import { type LucideIcon } from "lucide-react";
import { type ReactNode } from "react";
import { cx } from "./cx";
import { initials } from "../../lib/format";
import type { Tone } from "../../lib/labels";

/* Badge: pill tag with a subtle tone fill. Opaque, so the coloured canvas cannot lower the text contrast. */

const BADGE_TONE: Record<Tone, string> = {
  neutral: "bg-[#eae8e6] text-ink/80",
  info: "bg-primary-tint text-primary",
  warning: "bg-[#fff1d0] text-warning",
  success: "bg-[#e2f4e8] text-success",
  danger: "bg-[#fdecea] text-danger",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-medium", BADGE_TONE[tone], className)}>{children}</span>;
}

/* Containers */

export function Panel({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={cx("glass rounded-card p-4 sm:p-5", className)} {...rest}>
      {children}
    </section>
  );
}

export function Notice({ tone = "info", icon: Icon, children }: { tone?: Tone; icon?: LucideIcon; children: ReactNode }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cx("flex gap-3 rounded-lg px-4 py-3 text-sm", BADGE_TONE[tone])}>
      {Icon && <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-card bg-ink/[0.05]", className)} aria-hidden />;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-card border border-dashed border-line-strong px-6 py-10 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {children && <div className="mx-auto mt-1.5 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Avatar({ name }: { name: string }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-tint text-xs font-semibold text-primary" aria-hidden>
      {initials(name)}
    </span>
  );
}
