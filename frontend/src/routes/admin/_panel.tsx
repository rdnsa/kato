import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { ChartColumn, LayoutGrid, LogOut, Settings2, type LucideIcon } from "lucide-react";
import { useRef } from "react";
import { api, isUnauthorized, unwrap } from "../../api/client";
import { AppHeader } from "../../components/brand";
import { Button } from "../../components/ui";
import { meQuery, useTicketEvents } from "../../lib/admin";

export const Route = createFileRoute("/admin/_panel")({
  beforeLoad: async ({ context, location }) => {
    try {
      await context.queryClient.ensureQueryData(meQuery);
    } catch (error) {
      if (isUnauthorized(error)) throw redirect({ to: "/admin/login", search: { redirect: location.href } });
      throw error;
    }
  },
  component: Panel,
});

/** Supervisor frame: app header, the page, and the bottom nav with Dashboard raised in the middle. */
function Panel() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  useTicketEvents();
  const confirmRef = useRef<HTMLDialogElement>(null);

  const logout = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/admin/auth/logout")),
    onSettled: () => {
      queryClient.clear();
      void navigate({ to: "/admin/login" });
    },
  });

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-3 md:max-w-3xl lg:max-w-[102rem] lg:px-8">
      <AppHeader
        home="/admin"
        action={
          <Button variant="secondary" size="sm" loading={logout.isPending} onClick={() => confirmRef.current?.showModal()}>
            Keluar
          </Button>
        }
      />
      <main className="pane flex-1">
        <Outlet />
      </main>
      <div className="pb-32" aria-hidden />
      <BottomNav />
      <LogoutDialog dialogRef={confirmRef} pending={logout.isPending} onConfirm={() => logout.mutate()} />
    </div>
  );
}

function SideItem({ to, label, icon: Icon }: { to: "/admin/rekap" | "/admin/manajemen"; label: string; icon: LucideIcon }) {
  return (
    <Link
      to={to}
      aria-label={label}
      title={label}
      className="group flex h-full flex-1 flex-col items-center justify-center gap-1 text-ink/55 transition-colors duration-200 hover:text-ink/80 aria-[current=page]:text-primary"
      activeProps={{ "aria-current": "page" }}
    >
      <Icon className="size-6" strokeWidth={1.75} aria-hidden />
      <span className="size-1.5 rounded-full bg-primary opacity-0 transition-opacity duration-200 group-aria-[current=page]:opacity-100" aria-hidden />
    </Link>
  );
}

function BottomNav() {
  return (
    <nav aria-label="Menu supervisor" className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="pointer-events-auto relative mx-auto flex h-16 max-w-sm items-center">
        {/* Bar and collar are siblings: a blurred element inside another blurred one gets no blur of its own.
            The collar is clipped so only the arc above the bar shows. */}
        <span className="glass-float absolute inset-0 -z-10 rounded-full" aria-hidden />
        <span
          className="glass-float absolute -top-[26px] left-1/2 -z-10 size-[76px] -translate-x-1/2 rounded-full [clip-path:inset(-12px_-12px_50px_-12px)]"
          aria-hidden
        />
        <SideItem to="/admin/rekap" label="Rekap" icon={ChartColumn} />
        <span className="w-28 shrink-0" aria-hidden />
        <SideItem to="/admin/manajemen" label="Manajemen" icon={Settings2} />

        <Link
          to="/admin"
          aria-label="Dashboard"
          title="Dashboard"
          activeOptions={{ exact: true }}
          activeProps={{ "aria-current": "page" }}
          className="group absolute -top-4 left-1/2 flex -translate-x-1/2 flex-col items-center"
        >
          <span className="grid size-14 place-items-center rounded-full bg-primary text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_6px_16px_-4px_rgb(0_117_222/0.5)] transition-[background-color,transform] duration-200 group-hover:bg-primary-pressed group-active:scale-95">
            <LayoutGrid className="size-6" strokeWidth={1.75} aria-hidden />
          </span>
          <span className="mt-1.5 size-1.5 rounded-full bg-primary opacity-0 transition-opacity duration-200 group-aria-[current=page]:opacity-100" aria-hidden />
        </Link>
      </div>
    </nav>
  );
}

/** Asks before signing out; Escape or a tap on the backdrop cancels. */
function LogoutDialog({ dialogRef, pending, onConfirm }: { dialogRef: React.RefObject<HTMLDialogElement | null>; pending: boolean; onConfirm: () => void }) {
  const { data: me } = useSuspenseQuery(meQuery);
  const close = () => dialogRef.current?.close();
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="logout-title"
      onClick={(e) => e.target === e.currentTarget && !pending && close()}
      className="m-auto w-[calc(100%-2.5rem)] max-w-sm glass-float rounded-card p-0 text-ink [--glass-alpha:0.86] backdrop:bg-ink/30"
    >
      <div className="p-5">
        <span className="grid size-10 place-items-center rounded-full bg-danger/8 text-danger">
          <LogOut className="size-5" aria-hidden />
        </span>
        <h2 id="logout-title" className="mt-4 text-heading font-semibold">
          Keluar dari akun?
        </h2>
        <p className="mt-1.5 text-sm text-muted">Anda masuk sebagai {me.name}. Setelah keluar, Anda perlu masuk lagi untuk membuka dashboard.</p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" disabled={pending} onClick={close} autoFocus>
            Batal
          </Button>
          <Button variant="danger" loading={pending} onClick={onConfirm}>
            Ya, keluar
          </Button>
        </div>
      </div>
    </dialog>
  );
}
