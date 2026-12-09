import { Drawer } from "antd";
import { SidebarNavGroup } from "./SidebarNavGroup";
import { AppLogo } from "@/components/common/AppLogo";
import { SidebarNavItem } from "./SidebarNavItem";
import { SidebarUserMenu } from "./SidebarUserMenu";
import { useAuth } from "@/contexts/AuthContext";
import {
  navGroups,
  bottomNavItems,
  referralNavGroups,
  referralBottomNavItems,
} from "./sidebarConfig";

interface SidebarProps {
  mobileOpen: boolean;
  onMobileClose: () => void;
  collapsed: boolean;
}

function SidebarContent({
  collapsed,
  onItemClick,
}: {
  collapsed?: boolean;
  onItemClick?: () => void;
}) {
  const { user } = useAuth();
  const activeNavGroups = user?.isReferralOnly ? referralNavGroups : navGroups;
  const activeBottomItems = user?.isReferralOnly ? referralBottomNavItems : bottomNavItems;

  return (
    <>
      {/* Scrollable nav groups */}
      <nav className={`sidebar-scrollbar-minimal flex-1 overflow-y-auto px-3 ${collapsed ? "pt-3" : "pt-1"}`}>
        {activeNavGroups.map((group) => (
          <SidebarNavGroup
            key={group.label}
            label={group.label}
            items={group.items}
            collapsed={collapsed}
            onItemClick={onItemClick}
          />
        ))}
      </nav>

      {/* Bottom pinned items */}
      <div className={`border-t border-[#D6E7EA] px-3 pt-2 pb-1 shrink-0 space-y-0.5 ${collapsed ? "flex flex-col items-center" : ""}`}>
        {activeBottomItems.map((item) => (
          <SidebarNavItem
            key={item.href}
            label={item.label}
            href={item.href}
            icon={item.icon}
            collapsed={collapsed}
            onClick={onItemClick}
          />
        ))}
      </div>

      {/* User section */}
      <SidebarUserMenu collapsed={collapsed} />
    </>
  );
}

export function Sidebar({ mobileOpen, onMobileClose, collapsed }: SidebarProps) {
  return (
    <>
      {/* Desktop sidebar */}
      <aside aria-label="Seller navigation"
        className={`hidden lg:flex flex-col overflow-hidden bg-white dark:bg-[var(--color-bg-elevated)] border-r border-[#D6E7EA] dark:border-border-light h-screen sticky top-0 shrink-0 transition-[width] duration-200 ease-in-out ${
          collapsed ? "w-[68px]" : "w-[248px]"
        }`}
      >
        {/* Header */}
        <div className={`flex items-center h-[76px] px-3 border-b border-[#D6E7EA] shrink-0 ${collapsed ? "justify-center" : ""}`}>
          <AppLogo size="sm" showText={!collapsed} to="/home" />
        </div>

        <SidebarContent collapsed={collapsed} />
      </aside>

      <Drawer open={mobileOpen} onClose={onMobileClose} placement="left" width={264} title={<AppLogo size="sm" to="/home"/>} rootClassName="seller-mobile-drawer" styles={{body:{padding:0,display:"flex",flexDirection:"column"},header:{padding:16}}}>
        <SidebarContent onItemClick={onMobileClose}/>
      </Drawer>
    </>
  );
}
