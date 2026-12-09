import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { ChartColumn, LayoutGrid, Settings2, type LucideIcon } from "lucide-react";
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

  const logout = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/admin/auth/logout")),
    onSettled: () => {
      queryClient.clear();
      void navigate({ to: "/admin/login" });
    },
  });

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 md:max-w-3xl lg:max-w-5xl">
      <AppHeader
        home="/admin"
        action={
          <Button variant="secondary" size="sm" loading={logout.isPending} onClick={() => logout.mutate()}>
            Keluar
          </Button>
        }
      />
      <Outlet />
      <p className="pt-16 pb-32 text-center text-xs text-muted">Kepedulian kecilmu, kenyamanan untuk semua.</p>
      <BottomNav />
    </div>
  );
}

const NAV_SHADOW = "shadow-[0_0.7px_1.5px_rgb(0_0_0/0.015),0_3px_9px_rgb(0_0_0/0.06)]";

function SideItem({ to, label, icon: Icon }: { to: "/admin/rekap" | "/admin/manajemen"; label: string; icon: LucideIcon }) {
  return (
    <Link
      to={to}
      aria-label={label}
      title={label}
      className="group flex h-full flex-1 flex-col items-center justify-center gap-1 text-ink/35 transition-colors duration-200 hover:text-ink/60 aria-[current=page]:text-primary"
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
      <div className={`pointer-events-auto relative mx-auto flex h-16 max-w-sm items-center rounded-full border border-line bg-page ${NAV_SHADOW}`}>
        <SideItem to="/admin/rekap" label="Rekap" icon={ChartColumn} />
        <span className="w-28 shrink-0" aria-hidden />
        <SideItem to="/admin/manajemen" label="Manajemen" icon={Settings2} />

        {/* White collar behind the raised button; clipped so only the arc above the bar shows. */}
        <span
          className={`absolute -top-[26px] left-1/2 size-[76px] -translate-x-1/2 rounded-full border border-line bg-page [clip-path:inset(-12px_-12px_46px_-12px)] ${NAV_SHADOW}`}
          aria-hidden
        />
        <Link
          to="/admin"
          aria-label="Dashboard"
          title="Dashboard"
          activeOptions={{ exact: true }}
          activeProps={{ "aria-current": "page" }}
          className="group absolute -top-4 left-1/2 flex -translate-x-1/2 flex-col items-center"
        >
          <span className="grid size-14 place-items-center rounded-full bg-primary text-white shadow-[0_4px_12px_rgb(0_117_222/0.3)] transition-[background-color,transform] duration-200 group-hover:bg-primary-pressed group-active:scale-95">
            <LayoutGrid className="size-6" strokeWidth={1.75} aria-hidden />
          </span>
          <span className="mt-1.5 size-1.5 rounded-full bg-primary opacity-0 transition-opacity duration-200 group-aria-[current=page]:opacity-100" aria-hidden />
        </Link>
      </div>
    </nav>
  );
}
