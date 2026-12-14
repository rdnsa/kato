import { Link, type LinkProps } from "@tanstack/react-router";
import { type ButtonHTMLAttributes } from "react";
import { cx } from "./cx";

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
