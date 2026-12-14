import { Link, type LinkProps } from "@tanstack/react-router";
import { Check, ChevronDown, CircleAlert, Eye, EyeOff, LoaderCircle, type LucideIcon } from "lucide-react";
import {
  Children,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type FormEvent,
  type KeyboardEvent,
  type ReactElement,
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
  primary:
    "bg-primary text-white hover:bg-primary-pressed active:bg-primary-pressed shadow-[inset_0_1px_0_rgb(255_255_255/0.3),0_6px_16px_-6px_rgb(0_117_222/0.55)] disabled:bg-ink/20 disabled:shadow-none",
  secondary: "border border-line-strong bg-page/60 text-ink/95 hover:bg-page/90 disabled:text-ink/40",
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
    <button type="button" className={buttonClass(variant, size, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : Icon && <Icon className="size-4" aria-hidden />}
      {children}
    </button>
  );
}

export function ButtonLink({ variant, size, className, ...rest }: LinkProps & { variant?: ButtonVariant; size?: ButtonSize; className?: string; children: ReactNode }) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}

/* Text field: near-white glass with a hairline border, blue ring on focus, danger ring on error. */

const FIELD_BASE =
  "w-full border border-line-strong bg-page/70 text-sm text-ink placeholder:text-ink/60 outline-none transition-[border-color,box-shadow] duration-200 focus:border-primary focus:ring-3 focus:ring-primary/15 disabled:opacity-50 aria-invalid:border-danger aria-invalid:ring-3 aria-invalid:ring-danger/12";

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: (props: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
  className?: string;
}

/** Indonesian text for the browser's own constraint checks, shown under the field instead of its English bubble. */
function validityMessage(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): string {
  const v = el.validity;
  if (v.valueMissing) return el instanceof HTMLSelectElement || el.type === "radio" ? "Pilih salah satu dulu." : "Wajib diisi.";
  if (v.typeMismatch && el.type === "email") return "Alamat e-mail belum lengkap. Contoh: nama@upi.edu";
  if (v.typeMismatch) return "Format isian belum benar.";
  if (v.tooShort) return `Minimal ${(el as HTMLInputElement).minLength} karakter.`;
  if (v.rangeUnderflow) return `Minimal ${(el as HTMLInputElement).min}.`;
  if (v.rangeOverflow) return `Maksimal ${(el as HTMLInputElement).max}.`;
  if (v.stepMismatch || v.badInput) return "Isi dengan angka bulat.";
  if (v.patternMismatch) return "Format isian belum sesuai.";
  return "Isian belum benar.";
}

export function Field({ label, hint, error, children, className }: FieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const [local, setLocal] = useState<string | null>(null);
  const shown = error ?? local;
  const note = shown ?? hint;

  const onInvalid = (e: FormEvent) => {
    const target = e.target as HTMLInputElement;
    e.preventDefault();
    setLocal(validityMessage(target));
    // The first invalid field of a submit gets focus, as the browser would have done.
    if (!document.activeElement?.closest("[data-field-invalid]")) (target.dataset.focusProxy ? document.getElementById(target.dataset.focusProxy) : target)?.focus();
  };

  return (
    <div
      className={cx("flex flex-col gap-1.5", className)}
      data-field-invalid={local ? "" : undefined}
      onInvalidCapture={onInvalid}
      onInputCapture={() => local && setLocal(null)}
      onChangeCapture={() => local && setLocal(null)}
    >
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      {children({ id, describedBy: note ? noteId : undefined, invalid: Boolean(shown) })}
      {note && (
        <p id={noteId} className={cx("flex items-start gap-1.5 text-xs", shown ? "text-danger" : "text-muted")}>
          {shown && <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden />}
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

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ icon: Icon, invalid, className, ...rest }, ref) {
  return (
    <div className="relative">
      {Icon && <Icon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />}
      <input ref={ref} aria-invalid={invalid || undefined} className={cx(FIELD_BASE, "h-11 rounded-lg px-3.5", Icon && "pl-10", className)} {...rest} />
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

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function TextArea(
  { invalid, className, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cx(FIELD_BASE, "min-h-36 resize-y rounded-area px-3.5 py-3 leading-relaxed", className)}
      {...rest}
    />
  );
});

interface Option {
  value: string;
  label: ReactNode;
  disabled: boolean;
}

/**
 * Drop-in for `<select>` (same props, `<option>` children, `onChange(e.target.value)`),
 * drawn as a designed list instead of the OS menu. A visually hidden native select
 * keeps `required` and form validation working.
 */
export function Select({
  id,
  value,
  onChange,
  disabled,
  required,
  invalid,
  className,
  children,
  "aria-describedby": describedBy,
}: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  const options: Option[] = Children.toArray(children)
    .filter((c): c is ReactElement<{ value?: string; disabled?: boolean; children?: ReactNode }> => isValidElement(c))
    .map((c) => ({ value: String(c.props.value ?? ""), label: c.props.children, disabled: Boolean(c.props.disabled) }));
  const current = String(value ?? "");
  const selected = options.find((o) => o.value === current);
  const placeholder = options.find((o) => o.value === "");
  const choices = options.filter((o) => !(o.value === "" && o.disabled));

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [up, setUp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = `${id ?? "select"}-list`;

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !rootRef.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  useEffect(() => {
    if (open) rootRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const show = () => {
    if (disabled) return;
    const rect = rootRef.current!.getBoundingClientRect();
    setUp(window.innerHeight - rect.bottom < 280 && rect.top > window.innerHeight - rect.bottom);
    setActive(
      Math.max(
        0,
        choices.findIndex((o) => o.value === current),
      ),
    );
    setOpen(true);
  };

  const pick = (option: Option) => {
    if (option.disabled) return;
    setOpen(false);
    rootRef.current?.querySelector("button")?.focus();
    if (option.value !== current) onChange?.({ target: { value: option.value } } as ChangeEvent<HTMLSelectElement>);
  };

  const move = (step: number) => {
    let next = active;
    for (let i = 0; i < choices.length; i++) {
      next = (next + step + choices.length) % choices.length;
      if (!choices[next]!.disabled) break;
    }
    setActive(next);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return show();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (open && choices[active]) pick(choices[active]!);
      else show();
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className={cx("relative", className)}>
      <button
        type="button"
        id={id}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        className={cx(
          FIELD_BASE,
          "flex h-11 items-center rounded-lg pr-10 pl-3.5 text-left",
          open && "border-primary ring-3 ring-primary/15",
          !selected?.value && "text-ink/60",
        )}
      >
        <span className="truncate">{selected?.label ?? placeholder?.label ?? "Pilih"}</span>
      </button>
      <ChevronDown
        className={cx("pointer-events-none absolute top-[22px] right-3.5 size-4 -translate-y-1/2 text-muted transition-transform duration-200", open && "rotate-180")}
        aria-hidden
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-labelledby={id}
          className={cx(
            "anim-toast absolute inset-x-0 z-40 max-h-64 overflow-y-auto glass-float rounded-xl p-1 [--glass-alpha:0.86]",
            up ? "bottom-full mb-1.5" : "top-full mt-1.5",
          )}
        >
          {choices.map((option, i) => {
            const isSelected = option.value === current;
            return (
              <li
                key={option.value}
                id={`${listId}-${i}`}
                data-index={i}
                role="option"
                aria-selected={isSelected}
                aria-disabled={option.disabled || undefined}
                onPointerEnter={() => setActive(i)}
                onClick={() => pick(option)}
                className={cx(
                  "flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm",
                  i === active && "bg-ink/[0.05]",
                  isSelected && "font-medium text-primary",
                  option.disabled && "cursor-not-allowed opacity-40",
                )}
              >
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {isSelected && <Check className="size-4 shrink-0" aria-hidden />}
              </li>
            );
          })}
        </ul>
      )}
      {/* Mirrors the value for `required` checks; never seen or focused. */}
      <select
        tabIndex={-1}
        aria-hidden
        required={required}
        value={current}
        onChange={() => {}}
        data-focus-proxy={id}
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={false}>
            {typeof o.label === "string" ? o.label : o.value}
          </option>
        ))}
      </select>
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

/* Section tabs: floating pills that stay under the thumb while the page scrolls. */

const TAB_ITEM =
  "flex min-h-9 flex-1 items-center justify-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-ink/65 transition-colors duration-200 hover:text-ink";
const TAB_ACTIVE = "bg-page !text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)] ring-1 ring-line";

const PILL = "flex h-9 shrink-0 items-center rounded-full glass px-4 text-sm font-medium whitespace-nowrap text-ink/75 transition-colors duration-200 hover:text-ink";
const PILL_ACTIVE = "!border-ink !bg-ink !bg-none !text-white !shadow-none";

export function TabLinks({
  items,
  label,
}: {
  items: { to: LinkProps["to"]; search?: LinkProps["search"]; params?: LinkProps["params"]; label: string; exact?: boolean }[];
  label: string;
}) {
  return (
    <nav
      aria-label={label}
      className="sticky top-0 z-20 mx-[calc(-1*var(--pane-x))] mt-3 px-(--pane-x) pt-[max(0.5rem,env(safe-area-inset-top))] pb-3 before:absolute before:inset-x-1 before:inset-y-0 before:-z-10 before:mask-b-from-85% before:backdrop-blur-lg"
    >
      <div className="mx-[calc(-1*var(--pane-x))] flex gap-2 overflow-x-auto px-(--pane-x) py-1 [scrollbar-width:none]">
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
        selected ? "border-primary bg-primary-tint text-primary" : "border-line-strong bg-page/60 text-ink/90 hover:bg-page/90",
      )}
      {...rest}
    />
  );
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
