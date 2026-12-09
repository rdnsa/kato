import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "../../../components/admin";
import { TabLinks } from "../../../components/ui";
import { AreasSection } from "../../../features/manage/areas";
import { SettingsSection } from "../../../features/manage/settings";
import { StaffSection } from "../../../features/manage/staff";
import { ToiletsSection } from "../../../features/manage/toilets";

type Tab = "petugas" | "toilet" | "area" | "pengaturan";
const TABS: Tab[] = ["petugas", "toilet", "area", "pengaturan"];

export const Route = createFileRoute("/admin/_panel/manajemen")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } =>
    TABS.includes(s.tab as Tab) && s.tab !== "petugas" ? { tab: s.tab as Tab } : {},
  component: Manage,
});

function Manage() {
  const { tab = "petugas" } = Route.useSearch();
  return (
    <>
      <PageHeader title="Manajemen">
        <TabLinks
          label="Bagian manajemen"
          items={[
            { to: "/admin/manajemen", search: {}, label: "Petugas", exact: true },
            { to: "/admin/manajemen", search: { tab: "toilet" }, label: "Toilet & QR", exact: true },
            { to: "/admin/manajemen", search: { tab: "area" }, label: "Area", exact: true },
            { to: "/admin/manajemen", search: { tab: "pengaturan" }, label: "Pengaturan", exact: true },
          ]}
        />
      </PageHeader>
      {tab === "petugas" && <StaffSection />}
      {tab === "toilet" && <ToiletsSection />}
      {tab === "area" && <AreasSection />}
      {tab === "pengaturan" && <SettingsSection />}
    </>
  );
}
