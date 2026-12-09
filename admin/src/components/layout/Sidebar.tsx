import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronRight, LogOut, ShieldCheck, X } from "lucide-react";
import { visibleSidebarConfig, isGroup, type NavItem } from "./sidebarConfig";
import { AppLogo } from "@/components/common/AppLogo";
import { useAuth } from "@/contexts/AuthContext";

export default function Sidebar({
  mobileOpen,
  onMobileClose,
  collapsed,
  onExpand,
}: {
  mobileOpen: boolean;
  onMobileClose: () => void;
  collapsed: boolean;
  onExpand: () => void;
}) {
  const location = useLocation(),
    { isSuperadmin, can, logout } = useAuth();
  const config = useMemo(
    () => visibleSidebarConfig(isSuperadmin, can),
    [isSuperadmin, can],
  );
  const asideRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onMobileClose);
  closeRef.current = onMobileClose;
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const aside = asideRef.current;
    const content = document.querySelector<HTMLElement>(".workspace-content-shell");
    if (content) content.inert = true;
    aside?.querySelector<HTMLButtonElement>(".portal-mobile-close")?.focus();
    function keys(event: KeyboardEvent) {
      if (event.key === "Escape") closeRef.current();
      if (event.key !== "Tab" || !aside) return;
      const items = Array.from(aside.querySelectorAll<HTMLElement>("a[href],button:not(:disabled)")).filter(e => e.offsetParent !== null);
      const first=items[0], last=items[items.length-1];
      if(event.shiftKey && document.activeElement===first){event.preventDefault();last?.focus();}
      else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}
    }
    document.addEventListener("keydown",keys);
    return () => { document.removeEventListener("keydown",keys); if(content)content.inert=false; previous?.focus(); };
  }, [mobileOpen]);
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
        ref={asideRef}
        aria-label="Admin navigation"
        role={mobileOpen ? "dialog" : undefined}
        aria-modal={mobileOpen || undefined}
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
              {isGroup(entry) ? (
                <>
                  <button
                    className={`portal-nav-link ${entry.items.some(active) ? "is-current-group" : ""}`}
                    title={entry.label}
                    onClick={() => {
                      if (collapsed) onExpand();
                      setOpen(open === entry.label && !collapsed ? undefined : entry.label);
                    }}
                    aria-expanded={open === entry.label && !collapsed}
                    aria-controls={`nav-group-${index}`}
                  >
                    <entry.icon size={18} strokeWidth={1.75} aria-hidden="true" />
                    <span>{entry.label}</span>
                    <ChevronRight
                      size={13}
                      className={open === entry.label ? "is-open" : ""}
                    />
                  </button>
                  {open === entry.label && (
                    <div className="portal-nav-children" id={`nav-group-${index}`}>
                      {entry.items.map((item) => (
                        <Link
                          key={item.path}
                          to={item.path}
                          className={active(item) ? "is-active" : ""}
                          aria-current={active(item) ? "page" : undefined}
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
                  aria-current={active(entry) ? "page" : undefined}
                  className={`portal-nav-link ${active(entry) ? "is-active" : ""}`}
                  onClick={onMobileClose}
                >
                  <entry.icon size={18} strokeWidth={1.75} aria-hidden="true" />
                  <span>{entry.label}</span>
                </Link>
              )}
            </div>
          ))}
          <button
            className="portal-nav-link"
            onClick={() => logout()}
            title="Sign out"
          >
            <LogOut size={17} />
            <span>Sign out</span>
          </button>
        </nav>
        <div className="portal-system-status">
          <span>
            <ShieldCheck size={20} />
          </span>
          {!collapsed && (
            <div>
              <strong>SearchCraft</strong>
              <small>Operations workspace</small>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
