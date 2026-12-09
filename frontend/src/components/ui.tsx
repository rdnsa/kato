import { Link, type LinkProps } from "@tanstack/react-router";
import { ChevronDown, Eye, EyeOff, LoaderCircle, type LucideIcon } from "lucide-react";
import {
  forwardRef,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { initials } from "../lib/format";
import type { Tone } from "../lib/labels";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/* Button: KaTo component "Button" — Primary / Secondary / Danger × Large (56px) / Small (32px). */

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
type ButtonSize = "lg" | "sm";

const BUTTON_BASE =
  "inline-flex select-none items-center justify-center gap-2 rounded-full font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none";
const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-ink text-page hover:bg-ink-pressed active:bg-ink-pressed disabled:bg-muted/45",
  secondary: "border border-line bg-page text-ink hover:bg-surface disabled:text-muted/60",
  danger: "bg-danger/10 text-danger hover:bg-danger/15 disabled:text-danger/40",
  ghost: "text-ink hover:bg-surface disabled:text-muted/60",
};
const BUTTON_SIZE: Record<ButtonSize, string> = {
  lg: "min-h-14 px-6 text-label-lg",
  sm: "min-h-9 shrink-0 whitespace-nowrap px-3.5 text-sm",
};

export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "lg", extra?: string) {
  return cx(BUTTON_BASE, BUTTON_VARIANT[variant], BUTTON_SIZE[size], extra);
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: LucideIcon;
}

export function Button({ variant, size, loading, icon: Icon, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={buttonClass(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : Icon && <Icon className="size-4" aria-hidden />}
      {children}
    </button>
  );
}

export function ButtonLink({
  variant,
  size,
  className,
  ...rest
}: LinkProps & { variant?: ButtonVariant; size?: ButtonSize; className?: string; children: ReactNode }) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}

/* Text field: KaTo component "Text Field" — filled surface, ink ring on focus, danger ring on error. */

const FIELD_BASE =
  "w-full bg-surface text-sm text-ink placeholder:text-muted outline-none ring-inset transition-shadow duration-150 focus:ring-[1.5px] focus:ring-ink disabled:opacity-50 aria-invalid:ring-[1.5px] aria-invalid:ring-danger";

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: (props: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
  className?: string;
}

export function Field({ label, hint, error, children, className }: FieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-xs font-semibold text-ink">
        {label}
      </label>
      {children({ id, describedBy: note ? noteId : undefined, invalid: Boolean(error) })}
      {note && (
        <p id={noteId} className={cx("text-xs", error ? "text-danger" : "text-muted")}>
          {note}
        </p>
      )}
    </div>
  );
}

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  icon?: LucideIcon;
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { icon: Icon, invalid, className, ...rest },
  ref,
) {
  return (
    <div className="relative">
      {Icon && <Icon className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" aria-hidden />}
      <input
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cx(FIELD_BASE, "h-12 rounded-full px-4", Icon && "pl-11", className)}
        {...rest}
      />
    </div>
  );
});

export function PasswordInput(props: Omit<InputProps, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={visible ? "text" : "password"} className="pr-12" />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute top-1/2 right-1.5 grid size-9 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-ink"
        aria-label={visible ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
        aria-pressed={visible}
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

export const TextArea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }
>(function TextArea({ invalid, className, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cx(FIELD_BASE, "min-h-36 resize-y rounded-area px-5 py-4 leading-relaxed", className)}
      {...rest}
    />
  );
});

export function Select({
  invalid,
  className,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <div className="relative">
      <select
        aria-invalid={invalid || undefined}
        className={cx(FIELD_BASE, "h-12 appearance-none rounded-full pr-10 pl-4", className)}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-muted" aria-hidden />
    </div>
  );
}

export function Checkbox({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <input type="checkbox" className="size-5 shrink-0 rounded accent-ink" {...rest} />
      <span>{label}</span>
    </label>
  );
}

/* Badge: KaTo component "Badge" — Neutral / Info / Warning / Success / Danger, subtle fill. */

const BADGE_TONE: Record<Tone, string> = {
  neutral: "bg-ink/[0.08] text-ink",
  info: "bg-info/12 text-info",
  warning: "bg-warning-tint/15 text-warning",
  success: "bg-success/12 text-success",
  danger: "bg-danger/10 text-danger",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-semibold", BADGE_TONE[tone], className)}>
      {children}
    </span>
  );
}

/* Tabs: KaTo component "Tabs" — surface track, ink pill on the current item. */

const TAB_ITEM =
  "flex min-h-10 flex-1 items-center justify-center rounded-full px-3 text-[13px] font-medium whitespace-nowrap text-muted transition-colors duration-150 hover:text-ink";
const TAB_ACTIVE = "bg-ink !text-page font-semibold";

export function TabLinks({ items, label }: { items: { to: LinkProps["to"]; search?: LinkProps["search"]; params?: LinkProps["params"]; label: string; exact?: boolean }[]; label: string }) {
  return (
    <nav aria-label={label} className="flex gap-1 rounded-full bg-surface p-1">
      {items.map((item) => (
        <Link
          key={item.label}
          to={item.to}
          search={item.search}
          params={item.params}
          className={TAB_ITEM}
          activeOptions={{ exact: item.exact ?? false, includeSearch: Boolean(item.search) }}
          activeProps={{ className: TAB_ACTIVE, "aria-current": "page" }}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-full bg-surface p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(TAB_ITEM, o.value === value && TAB_ACTIVE)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* Chip: KaTo component "Chip" — outlined, used for quick-fill phrases and filters. */

export function Chip({ selected, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cx(
        "min-h-10 rounded-full border px-4 text-[13px] font-medium transition-colors duration-150",
        selected ? "border-ink bg-ink text-page" : "border-line bg-page text-ink hover:bg-surface",
      )}
      {...rest}
    />
  );
}

/* Containers */

export function Panel({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={cx("rounded-card border border-line bg-page p-5", className)} {...rest}>
      {children}
    </section>
  );
}

export function Notice({ tone = "info", icon: Icon, children }: { tone?: Tone; icon?: LucideIcon; children: ReactNode }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cx("flex gap-3 rounded-2xl px-4 py-3 text-sm", BADGE_TONE[tone])}>
      {Icon && <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-2xl bg-surface", className)} aria-hidden />;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-card bg-surface px-6 py-10 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {children && <div className="mx-auto mt-1.5 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Avatar({ name }: { name: string }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-xs font-semibold text-page" aria-hidden>
      {initials(name)}
    </span>
  );
}
