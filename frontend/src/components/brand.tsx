import { Link, useRouter } from "@tanstack/react-router";
import { ChevronLeft, House } from "lucide-react";
import type { ReactNode } from "react";
import { buttonClass } from "./ui";

/**
 * UPI emblem (Lambang almamater, from logo-upi.svg). The black half follows
 * `currentColor` so the mark stays visible on the dark hero.
 */
export function Emblem({ className }: { className?: string }) {
  return (
    <svg viewBox="86 79 2312 2312" className={className} role="img" aria-label="Universitas Pendidikan Indonesia">
      <g fill="currentColor">
        <path d="M1219 1884c-231,5 -472,61 -714,228 -59,-50 -114,-106 -162,-167 215,-170 481,-276 876,-289l0 228z" />
        <path d="M771 2280c-81,-37 -157,-83 -227,-137 238,-163 484,-207 675,-212l0 223c-113,0 -289,34 -448,126z" />
        <path d="M1219 2380c-138,-2 -270,-30 -392,-77 115,-58 241,-96 392,-102l0 179z" />
        <path d="M1656 2303c-121,48 -253,75 -390,77l0 -179c150,6 276,44 390,102z" />
        <path d="M1266 1931c191,6 436,49 674,213 -70,53 -146,99 -227,136 -159,-91 -335,-125 -447,-126l0 -223z" />
        <path d="M1266 1656c394,13 660,120 875,290 -48,61 -103,117 -163,167 -241,-168 -481,-224 -712,-229l0 -228z" />
        <path d="M1116 1613c-348,25 -614,141 -802,294 -137,-189 -218,-421 -218,-672 0,-75 7,-147 21,-218 240,-6 779,112 999,596z" />
        <path d="M2368 1017c13,71 20,143 20,218 0,251 -81,484 -218,673 -188,-154 -453,-269 -801,-295 219,-484 758,-602 999,-596z" />
      </g>
      <path fill="#FFF400" d="M1242 89c63,0 114,51 114,114 0,63 -51,114 -114,114 -63,0 -114,-51 -114,-114 0,-63 51,-114 114,-114z" />
      <path
        fill="#F00"
        d="M1592 143c331,106 596,358 720,680 -280,22 -823,168 -1070,543 -246,-375 -789,-522 -1070,-543 126,-325 395,-579 731,-683l-36 274c252,47 253,311 267,605 29,2 54,-2 83,0 1,-140 -2,-276 0,-416 22,0 35,0 57,0 2,139 -1,277 0,416 22,1 57,-1 79,0 14,-291 35,-560 264,-605l-25 -271z"
      />
    </svg>
  );
}

export function Wordmark({ to = "/" }: { to?: string }) {
  return (
    <Link to={to} className="flex items-center gap-2 rounded-full font-display text-[17px] font-semibold tracking-[-0.01em]">
      <Emblem className="size-7" />
      {/* Below 400px the header buttons need the room; the emblem stays as the home link. */}
      <span className="whitespace-nowrap max-[399px]:sr-only">Kato Report</span>
    </Link>
  );
}

/** App bar used on every light screen (KaTo component "App Header"). */
export function AppHeader({ action, home = "/" }: { action?: ReactNode; home?: string }) {
  return (
    <header className="safe-top flex items-center justify-between gap-3 pb-4">
      <Wordmark to={home} />
      {action}
    </header>
  );
}

export function Footnote() {
  return <div className="safe-bottom pt-10" aria-hidden />;
}

/** Narrow single-column frame: the Figma screens are 402px wide; desktop keeps the same measure. */
export function Screen({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className={`mx-auto flex min-h-dvh w-full flex-col px-5 ${wide ? "max-w-5xl" : "max-w-md"}`}>{children}</div>
  );
}

/**
 * Header actions: "Kembali" returns to the previous screen (or `fallback` when the page
 * was opened directly), plus a home shortcut on screens deeper than one step.
 */
export function BackNav({ fallback = "/", onBack, home = fallback !== "/" }: { fallback?: string; onBack?: () => void; home?: boolean }) {
  const router = useRouter();
  const back = () => {
    if (onBack) return onBack();
    if (router.history.canGoBack()) return router.history.back();
    void router.navigate({ to: fallback });
  };
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={back} className={buttonClass("secondary", "sm", "gap-1 pl-2")}>
        <ChevronLeft className="size-4" aria-hidden />
        Kembali
      </button>
      {home && (
        <Link to="/" className={buttonClass("secondary", "sm", "gap-1.5")}>
          <House className="size-4" aria-hidden />
          Beranda
        </Link>
      )}
    </div>
  );
}
