import { Suspense, useState, useEffect } from "react";
import { Outlet } from "react-router-dom";
import WorkspaceSkeleton from "../../../../shared/WorkspaceSkeleton";
import Sidebar from "./Sidebar";
import AdminHeader from "./AdminHeader";
import { useTheme } from "@/contexts/ThemeContext";
import { getThemeVarsStyle } from "@/theme";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export default function AdminLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => { const wide=window.matchMedia("(min-width: 1024px)"); const close=()=>{if(wide.matches)setMobileOpen(false);}; wide.addEventListener("change",close); return ()=>wide.removeEventListener("change",close); }, []);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem("searchcraft-admin-nav") === "collapsed");
  useEffect(() => { localStorage.setItem("searchcraft-admin-nav", sidebarCollapsed ? "collapsed" : "open"); }, [sidebarCollapsed]);
  const { mode, setMode } = useTheme();
  useEffect(() => { setMode("light"); }, [setMode]);
  const sample = useQuery({ queryKey: ["sample-data-included"], queryFn: async () => (await api.get("/portal/sample-data")).data, staleTime: 60000 });

  return (
    <div
      className="portal-shell workspace-shell flex"
      style={getThemeVarsStyle(mode)}
      data-theme={mode}
    >
      <a className="skip-to-content" href="#workspace-content">Skip to content</a>
      <Sidebar
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
        collapsed={sidebarCollapsed}
        onExpand={() => setSidebarCollapsed(false)}
      />

      <div className="workspace-content-shell flex-1 flex flex-col min-w-0 min-h-0">
        <AdminHeader
          onMobileMenuOpen={() => setMobileOpen(true)}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
        />
        <main id="workspace-content" tabIndex={-1} className="portal-main portal-data-table">
          {sample.data?.included && <div className="portal-sample-note">Preview data · Sample sellers and shipments are marked “Sample”. Live courier actions are disabled for these accounts.</div>}
          <Suspense fallback={<WorkspaceSkeleton/>}><Outlet /></Suspense>
        </main>
        <footer className="portal-footer">© {new Date().getFullYear()} SEARCHCRAFT. All Rights Reserved.</footer>
      </div>
    </div>
  );
}
