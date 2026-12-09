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

/* Buttons per DESIGN.md: blue fill for the one primary action, sky-tint ghost, text buttons; 8px corners. */

type ButtonVariant = "primary" | "secondary" | "tint" | "danger" | "ghost";
type ButtonSize = "lg" | "sm";

const BUTTON_BASE =
  "inline-flex select-none items-center justify-center gap-2 rounded-lg font-medium transition-[background-color,color,transform] duration-200 ease-out active:scale-[0.98] disabled:pointer-events-none";
const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-primary text-white hover:bg-primary-pressed active:bg-primary-pressed disabled:bg-ink/20",
  secondary: "border border-line-strong bg-page text-ink/95 hover:bg-canvas disabled:text-ink/40",
  tint: "bg-primary-tint text-primary hover:bg-[#d5eafd] disabled:text-primary/40",
  danger: "bg-danger/10 text-danger hover:bg-danger/15 disabled:text-danger/40",
  ghost: "text-ink/95 hover:bg-ink/[0.05] disabled:text-ink/40",
};
const BUTTON_SIZE: Record<ButtonSize, string> = {
  lg: "min-h-12 px-5 text-label-lg",
  sm: "min-h-9 shrink-0 whitespace-nowrap px-3 text-sm",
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

/* Text field: white with a hairline border, blue ring on focus, danger ring on error. */

const FIELD_BASE =
  "w-full border border-line-strong bg-page text-sm text-ink placeholder:text-ink/40 outline-none transition-[border-color,box-shadow] duration-200 focus:border-primary focus:ring-3 focus:ring-primary/15 disabled:opacity-50 aria-invalid:border-danger aria-invalid:ring-3 aria-invalid:ring-danger/12";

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
      <label htmlFor={id} className="text-sm font-medium text-ink">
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
      {Icon && <Icon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />}
      <input
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cx(FIELD_BASE, "h-11 rounded-lg px-3.5", Icon && "pl-10", className)}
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
        className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-md text-muted hover:text-ink"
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
      className={cx(FIELD_BASE, "min-h-36 resize-y rounded-area px-3.5 py-3 leading-relaxed", className)}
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
        className={cx(FIELD_BASE, "h-11 appearance-none rounded-lg pr-10 pl-3.5", className)}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
    </div>
  );
}

export function Checkbox({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <input type="checkbox" className="size-5 shrink-0 rounded accent-primary" {...rest} />
      <span>{label}</span>
    </label>
  );
}

/* Badge: pill tag with a subtle tone fill. */

const BADGE_TONE: Record<Tone, string> = {
  neutral: "bg-ink/[0.06] text-ink/80",
  info: "bg-primary-tint text-primary",
  warning: "bg-warning-tint/20 text-warning",
  success: "bg-success/10 text-success",
  danger: "bg-danger/8 text-danger",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-medium", BADGE_TONE[tone], className)}>
      {children}
    </span>
  );
}

/* Section tabs: floating pills that stay under the thumb while the page scrolls. */

const TAB_ITEM =
  "flex min-h-9 flex-1 items-center justify-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-ink/55 transition-colors duration-200 hover:text-ink";
const TAB_ACTIVE = "bg-page !text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)] ring-1 ring-line";

const PILL =
  "flex h-9 shrink-0 items-center rounded-full border border-line bg-page px-4 text-sm font-medium whitespace-nowrap text-ink/70 shadow-[0_0.7px_1.5px_rgb(0_0_0/0.015),0_3px_9px_rgb(0_0_0/0.05)] transition-colors duration-200 hover:text-ink";
const PILL_ACTIVE = "!border-ink !bg-ink !text-white";

export function TabLinks({ items, label }: { items: { to: LinkProps["to"]; search?: LinkProps["search"]; params?: LinkProps["params"]; label: string; exact?: boolean }[]; label: string }) {
  return (
    <nav aria-label={label} className="sticky top-0 z-20 -mx-5 mt-3 bg-canvas/85 px-5 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 backdrop-blur-md">
      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 py-1 [scrollbar-width:none]">
        {items.map((item) => (
          <Link
            key={item.label}
            to={item.to}
            search={item.search}
            params={item.params}
            className={PILL}
            activeOptions={{ exact: item.exact ?? false, includeSearch: Boolean(item.search) }}
            activeProps={{ className: PILL_ACTIVE, "aria-current": "page" }}
          >
            {item.label}
          </Link>
        ))}
      </div>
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
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-lg bg-ink/[0.05] p-1">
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

/* Chip: pill, used for quick-fill phrases and filters. */

export function Chip({ selected, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cx(
        "min-h-9 rounded-full border px-3.5 text-[13px] font-medium transition-colors duration-200",
        selected ? "border-primary bg-primary-tint text-primary" : "border-line-strong bg-page text-ink/90 hover:bg-ink/[0.04]",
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
