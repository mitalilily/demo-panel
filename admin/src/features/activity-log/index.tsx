import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Pagination, Select, Tooltip } from "antd";
import dayjs from "dayjs";
import {
  AlertTriangle,
  Crown,
  Filter,
  History,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";

import PageHeader from "@/components/common/PageHeader";
import { DateRangeFilter, getPresetRange } from "@/components/common/DateRangeFilter";
import { Skeleton, SkeletonText } from "@/components/common/Skeleton";
import { useDebounce } from "@/hooks/useDebounce";
import { formatDateTime, timeAgo } from "@/lib/utils";
import { useActivityLog } from "./queries";
import {
  CATEGORY_DEFS,
  CATEGORY_ORDER,
  actionVerb,
  categoryFor,
  dateBucketLabel,
  isSensitive,
} from "./config";
import type { ActionCategory } from "./config";
import type { AuditLogEntry } from "./types";

const PAGE_SIZE = 50;

export default function ActivityLogPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<ActionCategory | undefined>(undefined);
  // Opens on today's activity; "All time" stays one click away in the date dropdown
  const [[defaultFrom, defaultTo]] = useState(() => getPresetRange("today"));
  const [dateFrom, setDateFrom] = useState(defaultFrom);
  const [dateTo, setDateTo] = useState(defaultTo);

  const debouncedSearch = useDebounce(search, 300);

  const filters = useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      action: category ? CATEGORY_DEFS[category].prefix : undefined,
      from: dateFrom ? dayjs(dateFrom).startOf("day").toISOString() : undefined,
      to: dateTo ? dayjs(dateTo).endOf("day").toISOString() : undefined,
    }),
    [page, category, dateFrom, dateTo],
  );

  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } = useActivityLog(filters);
  // Shimmer on first load and on every page/filter change; manual refreshes keep the list visible
  const showSkeleton = isLoading || isPlaceholderData;

  const allItems = data?.items ?? [];
  // Client-side actor/seller name search on top of the server-side filters.
  const items = useMemo(() => {
    if (!debouncedSearch.trim()) return allItems;
    const q = debouncedSearch.trim().toLowerCase();
    return allItems.filter(
      (e) =>
        e.actorName.toLowerCase().includes(q) ||
        (e.sellerName ?? "").toLowerCase().includes(q) ||
        e.action.toLowerCase().includes(q),
    );
  }, [allItems, debouncedSearch]);

  const grouped = useMemo(() => groupByDate(items), [items]);

  const total = data?.pagination.total ?? 0;
  const sensitiveCount = useMemo(
    () => allItems.filter((e) => isSensitive(e.action)).length,
    [allItems],
  );
  const uniqueActors = useMemo(
    () => new Set(allItems.map((e) => e.actorAdminId)).size,
    [allItems],
  );

  const dateChanged = dateFrom !== defaultFrom || dateTo !== defaultTo;
  const hasActiveFilters = !!category || dateChanged || !!search.trim();

  const reset = () => {
    setSearch("");
    setCategory(undefined);
    setDateFrom(defaultFrom);
    setDateTo(defaultTo);
    setPage(1);
  };

  return (
    <div className="px-3 sm:px-5 py-4 space-y-4 max-w-[1400px] mx-auto">
      <PageHeader
        icon={History}
        title="Activity Log"
        subtitle="Every admin action across the platform — searchable, filterable, audit-ready."
        stats={
          isLoading
            ? undefined
            : [
                { icon: Sparkles, iconColor: "text-primary", value: total, label: "events on page" },
                { icon: AlertTriangle, iconColor: "text-amber-500", value: sensitiveCount, label: "sensitive" },
                { icon: Users, iconColor: "text-emerald-500", value: uniqueActors, label: "actors" },
              ]
        }
        titleExtra={
          <>
          {isLoading && (
            <div className="flex items-center gap-4" aria-busy="true" aria-label="Loading summary">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-4 w-24 rounded" />
              ))}
            </div>
          )}
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-foreground bg-background-elevated border border-border-light rounded-lg hover:border-primary/40 transition-colors disabled:opacity-50"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </button>
          </>
        }
        filters={
          <div className="flex flex-col md:flex-row gap-2 md:items-center w-full">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by actor, seller, or action key…"
                className="w-full pl-9 pr-9 py-2 text-xs bg-background-elevated border border-border-light rounded-lg text-foreground placeholder:text-muted input-focus"
              />
              {search && (
                <button
                  onClick={() => setSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <Select
              value={category}
              onChange={(v) => {
                setCategory(v);
                setPage(1);
              }}
              placeholder="All categories"
              allowClear
              size="middle"
              className="w-full md:w-52"
              options={CATEGORY_ORDER.map((k) => ({
                value: k,
                label: CATEGORY_DEFS[k].label,
              }))}
              suffixIcon={<Filter className="w-3.5 h-3.5 text-muted" />}
            />

            <DateRangeFilter
              allowAllTime
              from={dateFrom}
              to={dateTo}
              onChange={(from, to) => {
                setDateFrom(from);
                setDateTo(to);
                setPage(1);
              }}
              className="w-full md:w-[380px] shrink-0"
            />
          </div>
        }
        filtersExtra={
          hasActiveFilters && (
            <button
              onClick={reset}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-muted hover:text-foreground border border-border-light rounded-lg transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              Clear filters
            </button>
          )
        }
      />

      {/* Timeline body */}
      <div className="bg-background-elevated border border-border-light rounded-xl overflow-hidden">
        {showSkeleton ? (
          <TimelineSkeleton />
        ) : isError ? (
          <div role="alert" className="flex flex-col items-center justify-center gap-3 py-14 px-6 text-center">
            <p className="text-sm font-medium text-foreground">Couldn't load the activity log</p>
            <p className="text-xs text-muted max-w-sm">{error instanceof Error ? error.message : "Please try again."}</p>
            <button
              type="button"
              onClick={() => refetch()}
              className="px-3 py-1.5 text-xs font-medium text-foreground bg-background-elevated border border-border-light rounded-lg hover:border-primary/40 transition-colors"
            >
              Retry
            </button>
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            hasFilters={hasActiveFilters}
            onReset={reset}
            onShowAllTime={
              dateFrom || dateTo
                ? () => {
                    setDateFrom("");
                    setDateTo("");
                    setPage(1);
                  }
                : undefined
            }
          />
        ) : (
          <ol className="relative">
            <AnimatePresence initial={false}>
              {grouped.map((group) => (
                <li key={group.label} className="relative">
                  {/* Sticky date divider */}
                  <div className="sticky top-0 z-10 px-3 sm:px-5 py-2.5 bg-background-elevated/95 backdrop-blur-sm border-b border-border-light">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-tertiary">
                        {group.label}
                      </span>
                      <span className="text-xs text-muted">
                        · {group.entries.length} event{group.entries.length === 1 ? "" : "s"}
                      </span>
                    </div>
                  </div>

                  <ul className="relative">
                    {/* Vertical timeline rail */}
                    <span
                      aria-hidden
                      className="absolute left-[26px] sm:left-[34px] top-2 bottom-2 w-px bg-border-light pointer-events-none"
                    />
                    {group.entries.map((entry, i) => (
                      <TimelineRow
                        key={entry._id}
                        entry={entry}
                        index={i}
                      />
                    ))}
                  </ul>
                </li>
              ))}
            </AnimatePresence>
          </ol>
        )}
      </div>

      {/* Pagination */}
      {!isLoading && data && data.pagination.totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 flex-wrap px-1">
          <p className="text-xs text-muted">
            Page {data.pagination.page} of {data.pagination.totalPages} · {data.pagination.total.toLocaleString("en-IN")} total events
          </p>
          <Pagination
            current={page}
            pageSize={PAGE_SIZE}
            total={data.pagination.total}
            onChange={setPage}
            showSizeChanger={false}
            size="small"
          />
        </div>
      )}
    </div>
  );
}

/* ── Subcomponents ───────────────────────────────────────────────────── */

function TimelineRow({ entry, index }: { entry: AuditLogEntry; index: number }) {
  const cat = categoryFor(entry.action);
  const Icon = cat.icon;
  const sensitive = isSensitive(entry.action);
  const verb = actionVerb(entry.action);
  const isStaffOp = entry.action.startsWith("staff.") || entry.action.startsWith("presets.");
  const targetEmail =
    isStaffOp && typeof entry.metadata?.email === "string"
      ? (entry.metadata.email as string)
      : null;

  return (
    <motion.li
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: Math.min(index * 0.02, 0.2) }}
      className={`group relative flex items-start gap-3 sm:gap-4 px-3 sm:px-5 py-3.5 hover:bg-primary/[0.03] transition-colors ${
        sensitive ? "bg-amber-500/[0.03]" : ""
      }`}
    >
      {/* Icon node — sits on top of the timeline rail */}
      <div className="relative shrink-0">
        <div
          className={`relative z-[1] w-7 h-7 sm:w-8 sm:h-8 rounded-full ${cat.bgClass} ring-4 ring-background-elevated flex items-center justify-center`}
        >
          <Icon size={14} className={cat.iconColor} strokeWidth={2.4} />
        </div>
        {sensitive && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-background-elevated"
          />
        )}
      </div>

      {/* Body */}
      <div className="min-w-0 flex-1">
        <div className="flex items-start sm:items-center justify-between gap-2 flex-col sm:flex-row">
          <p className="text-xs sm:text-sm text-foreground leading-snug min-w-0">
            <span className="inline-flex items-center gap-1 font-semibold">
              {entry.actorRole === "superadmin" && (
                <Crown size={11} className="text-amber-500 shrink-0" aria-label="Superadmin" />
              )}
              {entry.actorName}
            </span>{" "}
            <span className="text-muted">{verb}</span>{" "}
            {targetEmail ? (
              <span className="font-medium text-foreground break-all">{targetEmail}</span>
            ) : entry.sellerId && entry.sellerName ? (
              <Link
                to={`/users-management/${entry.sellerId}`}
                className="font-medium text-primary hover:underline"
              >
                {entry.sellerName}
              </Link>
            ) : entry.sellerName ? (
              <span className="font-medium text-foreground">{entry.sellerName}</span>
            ) : null}
          </p>

          <Tooltip title={formatDateTime(entry.createdAt)} placement="left">
            <span className="text-xs sm:text-xs text-muted whitespace-nowrap shrink-0 tabular-nums">
              {timeAgo(entry.createdAt)}
            </span>
          </Tooltip>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium ${cat.bgClass} ${cat.iconColor}`}>
            {cat.label}
          </span>
          <code className="text-xs font-mono text-tertiary bg-surface-muted px-1.5 py-0.5 rounded">
            {entry.action}
          </code>
          {sensitive && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20">
              <ShieldCheck size={10} strokeWidth={2.5} />
              Sensitive
            </span>
          )}
          {entry.ipAddress && (
            <span className="hidden sm:inline text-xs font-mono text-tertiary">
              {entry.ipAddress}
            </span>
          )}
        </div>
      </div>
    </motion.li>
  );
}

const SKELETON_SENTENCE_WIDTHS = ["w-3/4", "w-2/3", "w-4/5", "w-1/2", "w-3/5", "w-2/3", "w-3/4", "w-1/2"];

function TimelineSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading activity">
      <div className="px-3 sm:px-5 py-2.5 border-b border-border-light">
        <SkeletonText className="w-24" />
      </div>
      <ul>
        {SKELETON_SENTENCE_WIDTHS.map((width, i) => (
          <li key={i} className="flex items-start gap-3 sm:gap-4 px-3 sm:px-5 py-3.5">
            <Skeleton className="w-7 h-7 sm:w-8 sm:h-8 rounded-full shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className={`h-3.5 rounded ${width}`} />
                <SkeletonText className="w-12 shrink-0" />
              </div>
              <div className="flex items-center gap-1.5">
                <Skeleton className="h-4 w-16 rounded" />
                <Skeleton className="h-4 w-24 rounded" />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EmptyState({
  hasFilters,
  onReset,
  onShowAllTime,
}: {
  hasFilters: boolean;
  onReset: () => void;
  /** Present while a date range is applied — offers a one-click jump to all time. */
  onShowAllTime?: () => void;
}) {
  // Default view (today, no other filters) with nothing logged yet today
  if (!hasFilters && onShowAllTime) {
    return (
      <div className="py-16 sm:py-20 text-center px-4">
        <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-primary/10 flex items-center justify-center">
          <History className="w-6 h-6 text-primary" />
        </div>
        <p className="text-sm font-semibold text-foreground">No activity today</p>
        <p className="text-xs text-muted mt-1 max-w-sm mx-auto">
          No admin actions have been recorded today yet. Older activity is still available.
        </p>
        <button
          onClick={onShowAllTime}
          className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-primary border border-primary/30 rounded-lg hover:bg-primary/5 transition-colors"
        >
          <History className="w-3.5 h-3.5" />
          View all time
        </button>
      </div>
    );
  }

  return (
    <div className="py-16 sm:py-20 text-center px-4">
      <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-primary/10 flex items-center justify-center">
        <History className="w-6 h-6 text-primary" />
      </div>
      <p className="text-sm font-semibold text-foreground">
        {hasFilters ? "No matching activity" : "No activity recorded yet"}
      </p>
      <p className="text-xs text-muted mt-1 max-w-sm mx-auto">
        {hasFilters
          ? "Try widening the date range or clearing filters to see more events."
          : "Admin actions will start appearing here as your team uses the platform."}
      </p>
      {hasFilters && (
        <button
          onClick={onReset}
          className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-primary border border-primary/30 rounded-lg hover:bg-primary/5 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
          Clear filters
        </button>
      )}
    </div>
  );
}

/* ── Helpers ─────────────────────────────────────────────────────────── */

function groupByDate(items: AuditLogEntry[]): { label: string; entries: AuditLogEntry[] }[] {
  const groups: { label: string; entries: AuditLogEntry[] }[] = [];
  let current: { label: string; entries: AuditLogEntry[] } | null = null;
  for (const e of items) {
    const label = dateBucketLabel(e.createdAt);
    if (!current || current.label !== label) {
      current = { label, entries: [] };
      groups.push(current);
    }
    current.entries.push(e);
  }
  return groups;
}

// Suppress unused dayjs import warning when tree-shaking — used implicitly via Dayjs type
void dayjs;
