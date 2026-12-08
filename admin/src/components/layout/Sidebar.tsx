import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronRight, LogOut, ShieldCheck, X } from "lucide-react";
import { visibleSidebarConfig, isGroup, type NavItem } from "./sidebarConfig";
import { AppLogo } from "@/components/common/AppLogo";
import { useAuth } from "@/contexts/AuthContext";

export default function Sidebar({
  mobileOpen,
  onMobileClose,
  collapsed,
}: {
  mobileOpen: boolean;
  onMobileClose: () => void;
  collapsed: boolean;
}) {
  const location = useLocation(),
    { isSuperadmin, can, logout } = useAuth();
  const config = useMemo(
    () => visibleSidebarConfig(isSuperadmin, can),
    [isSuperadmin, can],
  );
  const active = (item: NavItem) => {
    const [path, query] = item.path.split("?");
    return (
      location.pathname === path && (!query || location.search === `?${query}`)
    );
  };
  const [open, setOpen] = useState<string>();
  useEffect(() => {
    const group = config.find(
      (entry) => isGroup(entry) && entry.items.some(active),
    );
    if (group) setOpen(group.label);
  }, [location.pathname, location.search, config]);
  return (
    <>
      {mobileOpen && (
        <button
          className="portal-nav-backdrop"
          aria-label="Close navigation"
          onClick={onMobileClose}
        />
      )}
      <aside
        className={`portal-sidebar ${mobileOpen ? "is-mobile-open" : ""} ${collapsed ? "is-collapsed" : ""}`}
      >
        <div className="portal-brand">
          <AppLogo size="sm" showText={!collapsed} />
          <button
            className="portal-mobile-close"
            onClick={onMobileClose}
            aria-label="Close menu"
          >
            <X size={20} />
          </button>
        </div>
        <nav className="portal-nav" aria-label="Main navigation">
          {config.map((entry, index) => (
            <div key={entry.label}>
              {[0, 2, 4, 10].includes(index) && (
                <div className="portal-nav-section">
                  {index === 0
                    ? "MAIN"
                    : index === 2
                      ? "OPERATIONS"
                      : index === 4
                        ? "MANAGEMENT"
                        : "INSIGHTS"}
                </div>
              )}
              {isGroup(entry) ? (
                <>
                  <button
                    className={`portal-nav-link ${entry.items.some(active) ? "is-current-group" : ""}`}
                    title={entry.label}
                    onClick={() =>
                      setOpen(open === entry.label ? undefined : entry.label)
                    }
                    aria-expanded={open === entry.label}
                  >
                    <entry.icon size={17} />
                    <span>{entry.label}</span>
                    <ChevronRight
                      size={13}
                      className={open === entry.label ? "is-open" : ""}
                    />
                  </button>
                  {open === entry.label && (
                    <div className="portal-nav-children">
                      {entry.items.map((item) => (
                        <Link
                          key={item.path}
                          to={item.path}
                          className={active(item) ? "is-active" : ""}
                          onClick={onMobileClose}
                        >
                          {item.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <Link
                  to={entry.path}
                  title={entry.label}
                  className={`portal-nav-link ${active(entry) ? "is-active" : ""}`}
                  onClick={onMobileClose}
                >
                  <entry.icon size={17} />
                  <span>{entry.label}</span>
                </Link>
              )}
            </div>
          ))}
          <button
            className="portal-nav-link"
            onClick={() => logout()}
            title="Logout"
          >
            <LogOut size={17} />
            <span>Logout</span>
          </button>
        </nav>
        <div className="portal-system-status">
          <span>
            <ShieldCheck size={20} />
          </span>
          {!collapsed && (
            <div>
              <strong>SearchCraft</strong>
              <small>Logistics command center</small>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
