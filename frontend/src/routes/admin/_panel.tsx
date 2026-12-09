import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { api, isUnauthorized, unwrap } from "../../api/client";
import { AppHeader } from "../../components/brand";
import { Button, TabLinks } from "../../components/ui";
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

/** Figma "Dashboard — …": app header, Dashboard / Rekap / Manajemen tabs, then the page. */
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
      <TabLinks
        label="Menu supervisor"
        items={[
          { to: "/admin", label: "Dashboard", exact: true },
          { to: "/admin/rekap", label: "Rekap" },
          { to: "/admin/manajemen", label: "Manajemen" },
        ]}
      />
      <Outlet />
      <p className="safe-bottom pt-16 text-center text-xs text-muted">Kepedulian kecilmu, kenyamanan untuk semua.</p>
    </div>
  );
}
