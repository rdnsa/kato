import { Link, type LinkProps } from "@tanstack/react-router";
import { LoaderCircle, type LucideIcon } from "lucide-react";
import { type ButtonHTMLAttributes, type ReactNode } from "react";
import { cx } from "./cx";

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
