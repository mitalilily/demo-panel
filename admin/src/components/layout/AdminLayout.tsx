import { useState, useEffect } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "./Sidebar";
import AdminHeader from "./AdminHeader";
import { useTheme } from "@/contexts/ThemeContext";
import { getThemeVarsStyle } from "@/theme";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export default function AdminLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { mode, setMode } = useTheme();
  useEffect(() => { setMode("light"); }, [setMode]);
  const sample = useQuery({ queryKey: ["sample-data-included"], queryFn: async () => (await api.get("/portal/sample-data")).data, staleTime: 60000 });

  return (
    <div
      className="portal-shell flex"
      style={getThemeVarsStyle(mode)}
      data-theme={mode}
    >
      <Sidebar
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
        collapsed={sidebarCollapsed}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <AdminHeader
          onMobileMenuOpen={() => setMobileOpen(true)}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
        />
        <main className="portal-main portal-data-table">
          {sample.data?.included && <div className="portal-sample-note">Preview data · Sample sellers and shipments are marked “Sample”. Live courier actions are disabled for these accounts.</div>}
          <Outlet />
        </main>
        <footer className="portal-footer">© {new Date().getFullYear()} SEARCHCRAFT. All Rights Reserved.</footer>
      </div>
    </div>
  );
}
