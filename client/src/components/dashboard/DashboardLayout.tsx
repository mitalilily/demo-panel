import { Suspense, useState, useEffect } from "react";
import { Outlet } from "react-router-dom";
import WorkspaceSkeleton from "../../../../shared/WorkspaceSkeleton";
import { ConfigProvider } from "antd";
import { Sidebar } from "./Sidebar";
import { DashboardHeader } from "./DashboardHeader";
import { useTheme } from "@/contexts/ThemeContext";
import { getThemeVarsStyle, getAntdTheme } from "@/theme";

export function DashboardLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => { const wide=window.matchMedia("(min-width: 1024px)"); const close=()=>{if(wide.matches)setMobileOpen(false);}; wide.addEventListener("change",close); return ()=>wide.removeEventListener("change",close); }, []);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { mode } = useTheme();

  return (
    <ConfigProvider theme={getAntdTheme(mode)}>
      <div
        className="workspace-shell seller-shell min-h-screen bg-background flex"
        style={getThemeVarsStyle(mode)}
        data-theme={mode}
      >
        <a className="skip-to-content" href="#workspace-content">Skip to content</a>
        <Sidebar
          mobileOpen={mobileOpen}
          onMobileClose={() => setMobileOpen(false)}
          collapsed={sidebarCollapsed}
        />

        <div className="flex-1 flex flex-col min-w-0">
          <DashboardHeader
            onMobileMenuOpen={() => setMobileOpen(true)}
            sidebarCollapsed={sidebarCollapsed}
            onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
          />
          <main id="workspace-content" tabIndex={-1} className="flex-1 overflow-y-auto p-4 sm:p-6">
            <Suspense fallback={<WorkspaceSkeleton/>}><Outlet /></Suspense>
          </main>
        </div>

      </div>
    </ConfigProvider>
  );
}
