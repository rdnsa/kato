import { Check, ChevronDown } from "lucide-react";
import { Children, isValidElement, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactElement, type ReactNode, type SelectHTMLAttributes } from "react";
import { cx } from "./cx";
import { FIELD_BASE } from "./field";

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
