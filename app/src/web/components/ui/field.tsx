import { CircleAlert, Eye, EyeOff, type LucideIcon } from "lucide-react";
import { forwardRef, useId, useState, type InputHTMLAttributes, type FormEvent, type ReactNode, type TextareaHTMLAttributes } from "react";
import { cx } from "./cx";

/* Text field: near-white glass with a hairline border, blue ring on focus, danger ring on error. */

export const FIELD_BASE =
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

export function Checkbox({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <input type="checkbox" className="size-5 shrink-0 rounded accent-primary" {...rest} />
      <span>{label}</span>
    </label>
  );
}
