import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Pagination } from "antd";
import { Bell, CheckCheck, Settings as SettingsIcon } from "lucide-react";
import {
  useNotifications,
  useUnreadCount,
  useMarkAllRead,
  useMarkRead,
} from "./queries";
import { formatKeyword, timeAgo } from "@/lib/utils";
import { Skeleton, SkeletonText } from "@/components/common/Skeleton";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";

const CATEGORY_COLORS: Record<string, string> = {
  orders: "text-primary bg-primary/10",
  payments: "text-accent bg-accent/10",
  account: "text-emerald-600 bg-emerald-500/10",
  support: "text-sky-600 bg-sky-500/10",
  system: "text-muted bg-muted/10",
};

const DEFAULT_PAGE_SIZE = 20;
const PAGE_SIZE_STORAGE_KEY = "demopanel.admin.notifications.pageSize";
const PAGE_SIZE_VALUES = [10, 20, 50, 100];
// Pagination bar + page bottom padding sit below the scrolling list
const LIST_RESERVED_BELOW = 110;
const ROW_HEIGHT = 76;
const MIN_VISIBLE_ROWS = 10;
const SKELETON_TITLE_WIDTHS = ["w-48", "w-64", "w-40", "w-56", "w-52", "w-44", "w-60", "w-36"];

function readStoredPageSize(): number {
  try {
    const stored = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
    return PAGE_SIZE_VALUES.includes(stored) ? stored : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

function NotificationSkeleton() {
  return (
    <ul className="divide-y divide-border-light" aria-busy="true" aria-label="Loading notifications">
      {SKELETON_TITLE_WIDTHS.map((width, i) => (
        <li key={i} className="px-4 sm:px-5 py-4">
          <div className="flex items-start gap-3">
            <Skeleton className="mt-1.5 w-2 h-2 rounded-full shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Skeleton className="h-4 w-14 rounded shrink-0" />
                  <Skeleton className={`h-3.5 rounded ${width}`} />
                </div>
                <SkeletonText className="w-12 shrink-0" />
              </div>
              <SkeletonText className="w-4/5" />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function NotificationsInboxPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readStoredPageSize);
  const { ref: listRef, height: listMaxHeight } = useAvailableHeight<HTMLDivElement>(
    LIST_RESERVED_BELOW,
    ROW_HEIGHT * MIN_VISIBLE_ROWS,
  );

  const { data, isLoading, isPlaceholderData } = useNotifications(
    { page, limit: pageSize },
    { keepPrevious: true },
  );
  // Shimmer on first load and on every page change; the 30s background poll stays silent
  const showSkeleton = isLoading || isPlaceholderData;

  const { data: unreadCount = 0 } = useUnreadCount();
  const markAllRead = useMarkAllRead();
  const markRead = useMarkRead();
  const navigate = useNavigate();

  const items = data?.items ?? [];
  const total = data?.pagination?.total ?? 0;

  const handleClick = (id: string, readAt: string | null, link?: string) => {
    if (!readAt) markRead.mutate(id);
    if (link) navigate(link);
  };

  const handlePageChange = (nextPage: number, size: number) => {
    if (size !== pageSize) {
      setPageSize(size);
      setPage(1);
      try {
        window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(size));
      } catch { /* preference just won't persist */ }
    } else {
      setPage(nextPage);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-foreground">Notifications</h1>
          <p className="text-xs text-muted mt-1">
            {unreadCount > 0 ? `${unreadCount} unread` : "You're all caught up"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <button
              onClick={() => markAllRead.mutate()}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-foreground bg-background-elevated border border-border-light rounded-lg hover:border-primary/40 transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          )}
          <Link
            to="/notifications/settings"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-foreground bg-background-elevated border border-border-light rounded-lg hover:border-primary/40 transition-colors no-underline"
          >
            <SettingsIcon className="w-3.5 h-3.5" />
            Preferences
          </Link>
        </div>
      </div>

      <div className="bg-background-elevated border border-border-light rounded-xl overflow-hidden">
        {/* The list scrolls inside the card; the pagination bar stays visible below it */}
        <div ref={listRef} className="overflow-y-auto scroll-themed" style={{ maxHeight: listMaxHeight }}>
          {showSkeleton ? (
            <NotificationSkeleton />
          ) : items.length === 0 ? (
            <div className="py-20 text-center">
              <Bell className="w-10 h-10 text-muted mx-auto mb-3 opacity-40" />
              <p className="text-sm text-foreground font-medium">No notifications yet</p>
              <p className="text-xs text-muted mt-1">
                Updates about orders, sellers and account events will appear here.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border-light">
              {items.map((n) => (
                <li
                  key={n._id}
                  onClick={() => handleClick(n._id, n.readAt, n.link)}
                  className={`px-4 sm:px-5 py-4 cursor-pointer transition-colors hover:bg-primary/[0.03] ${
                    !n.readAt ? "bg-primary/[0.02]" : ""
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                        !n.readAt ? "bg-accent" : "bg-transparent"
                      }`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-xs font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${
                              CATEGORY_COLORS[n.category] ?? CATEGORY_COLORS.system
                            }`}
                          >
                            {formatKeyword(n.category)}
                          </span>
                          <p className="text-sm font-semibold text-foreground">{n.title}</p>
                        </div>
                        <span className="text-xs text-muted shrink-0">{timeAgo(n.createdAt)}</span>
                      </div>
                      <p className="text-xs text-muted mt-1">{n.body}</p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {total > 0 && (
          <div className="flex items-center justify-end px-4 sm:px-5 py-3 border-t border-border-light">
            <Pagination
              size="small"
              // Local state so the pager moves immediately while the next page loads
              current={page}
              pageSize={pageSize}
              total={total}
              onChange={handlePageChange}
              showSizeChanger
              pageSizeOptions={PAGE_SIZE_VALUES}
              showTotal={(t, range) => `${range[0]}–${range[1]} of ${t}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
