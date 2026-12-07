import { useState, useMemo, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Tag, Input, Select, Switch, Popconfirm, Tooltip, Segmented, Pagination, message } from "antd";
import {
  Users,
  Search,
  Mail,
  Phone,
  Clock,
  Eye,
  ClipboardCheck,
  Activity,
  ShieldCheck,
  ShieldAlert,
  UserX,
  LayoutGrid,
  List,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import CollapsibleFilters from "@/components/common/CollapsibleFilters";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { Skeleton, SkeletonBadge, SkeletonText, SkeletonListCard } from "@/components/common/Skeleton";
import { CopyButton } from "@/components/common/CopyButton";
import SellerCard, { SellerCardGrid, SellerCardStats } from "@/components/common/SellerCard";
import { formatDate, timeAgo } from "@/lib/utils";
import { useDebounce } from "@/hooks/useDebounce";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { DEFAULT_PAGE_SIZE, PLAN_COLORS } from "@/lib/config";
import { useUsers, useToggleUserActive } from "./queries";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import type { UserListItem } from "./types";

const PAGE_SIZE_STORAGE_KEY = "demopanel.admin.users.pageSize";
const VIEW_STORAGE_KEY = "demopanel.admin.users.view";
const PAGE_SIZE_VALUES = [10, 20, 50, 100];
// Table header + pagination bar + page bottom padding sit outside the scrolling rows
const TABLE_CHROME_HEIGHT = 150;
const TABLE_ROW_HEIGHT = 64;
const TABLE_MIN_VISIBLE_ROWS = 10;
const SKELETON_ROW_COUNT = 8;

function readStoredPageSize(): number {
  try {
    const stored = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
    return PAGE_SIZE_VALUES.includes(stored) ? stored : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

type ViewMode = "grid" | "table";

function readStoredView(): ViewMode {
  try {
    return window.localStorage.getItem(VIEW_STORAGE_KEY) === "table" ? "table" : "grid";
  } catch {
    return "grid";
  }
}

// ── Tab definitions ──

type TabKey = "all" | "verified" | "pending_kyc" | "kyc_not_started" | "not_onboarded" | "inactive";

interface TabDef {
  key: TabKey;
  label: string;
  /** Server-side filter overrides applied when this tab is active */
  filters: Record<string, string | undefined>;
}

const TABS: TabDef[] = [
  { key: "all", label: "All Users", filters: {} },
  { key: "verified", label: "Verified", filters: { kycStatus: "verified" } },
  { key: "pending_kyc", label: "Pending KYC", filters: { kycStatus: "pending,verification_in_progress" } },
  { key: "kyc_not_started", label: "KYC Not Started", filters: { kycStatus: "not_started" } },
  { key: "not_onboarded", label: "Not Onboarded", filters: { onboardingComplete: "false", kycStatus: "not_started" } },
  { key: "inactive", label: "Inactive", filters: { isActive: "false" } },
];

// ── KYC status tag colors ──
const KYC_TAG: Record<string, { color: string; label: string }> = {
  not_started: { color: "default", label: "KYC Not Started" },
  pending: { color: "orange", label: "KYC Pending" },
  verification_in_progress: { color: "blue", label: "KYC In Review" },
  verified: { color: "green", label: "KYC Verified" },
  rejected: { color: "red", label: "KYC Rejected" },
};

export default function UsersPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readStoredPageSize);
  const [activeTab, setActiveTab] = useState<TabKey>(
    () => (TABS.some((t) => t.key === searchParams.get("tab")) ? (searchParams.get("tab") as TabKey) : "all"),
  );
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();
  const [view, setView] = useState<ViewMode>(readStoredView);

  function handleViewChange(next: ViewMode) {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch { /* preference just won't persist */ }
  }

  const filters = useDeferredFilters(
    { search: "" as string, status: undefined as string | undefined, isActive: undefined as string | undefined, plan: undefined as string | undefined },
    () => setPage(1),
  );
  const debouncedSearch = useDebounce(filters.applied.search);

  // Map combined status filter to individual params
  const filterParams = useMemo(() => {
    const params: Record<string, string | undefined> = {};
    if (filters.applied.status === "onboarded") params.onboardingComplete = "true";
    else if (filters.applied.status === "pending") params.onboardingComplete = "false";
    return params;
  }, [filters.applied.status]);

  // Merge tab-level filters with user-selected filters
  const currentTabDef = TABS.find((t) => t.key === activeTab)!;
  const mergedFilters = useMemo(() => {
    const base: Record<string, string | undefined> = {
      ...filterParams,
      isActive: filters.applied.isActive,
      plan: filters.applied.plan,
    };
    // Tab filters override collapsible filter equivalents
    return { ...base, ...currentTabDef.filters };
  }, [filterParams, filters.applied.isActive, filters.applied.plan, currentTabDef]);

  const { data, isLoading, isPlaceholderData } = useUsers({
    search: debouncedSearch || undefined,
    ...mergedFilters,
    page,
    limit: pageSize,
    sortField,
    sortOrder,
  });
  // Shimmer on first load and on every tab/page/filter/sort change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;
  const isMobile = useIsMobile();
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_CHROME_HEIGHT,
    TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS,
  );

  const canToggleActive = useCan(PERMISSIONS.SELLER_TOGGLE_ACTIVE);
  const toggleActive = useToggleUserActive();

  const users = data?.users ?? [];
  const pagination = data?.pagination;
  const stats = data?.stats;

  function handleToggleActive(user: UserListItem) {
    const action = user.isActive ? "deactivate" : "activate";
    toggleActive.mutate(user.id, {
      onSuccess: () => message.success(`User ${action}d`),
    });
  }

  function handlePageChange(p: number, size: number) {
    if (size !== pageSize) {
      setPageSize(size);
      setPage(1);
      try {
        window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(size));
      } catch { /* preference just won't persist */ }
    } else {
      setPage(p);
    }
  }

  // Local state so the pager moves immediately while the next page loads
  const paginationProps = pagination && {
    current: page,
    pageSize,
    total: pagination.total,
    onChange: handlePageChange,
    showSizeChanger: true,
    pageSizeOptions: PAGE_SIZE_VALUES,
    showTotal: (total: number, range: [number, number]) => `${range[0]}–${range[1]} of ${total}`,
  };

  function handleTabChange(key: string) {
    setActiveTab(key as TabKey);
    setPage(1);
  }

  const columns: ResponsiveColumnsType<UserListItem> = [
    {
      title: "User",
      key: "user",
      width: 230,
      fixed: isMobile ? undefined : "left",
      render: (_, record) => {
        const displayName = displayNameOf(record);
        const initials =
          displayName !== "—"
            ? displayName.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2)
            : "?";

        return (
          <div className="flex items-center gap-2.5">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${record.isActive
                ? "bg-primary-bg text-primary"
                : "bg-red-50 text-red-400"
                }`}
            >
              {initials}
            </div>
            <div className="min-w-0">
              <span className="text-sm font-medium text-foreground block truncate leading-tight">
                {displayName}
              </span>
              {record.businessName && (
                <span className="text-xs text-muted truncate block mt-0.5">
                  {record.businessName}
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      // Email + phone stacked in one column — less horizontal scrolling
      title: "Contact",
      key: "contact",
      width: 240,
      render: (_, record) =>
        record.email || record.phone ? (
          <div className="min-w-0 space-y-0.5">
            {record.email && (
              <span className="text-sm text-foreground flex items-center gap-1.5 min-w-0">
                <Mail size={13} className="text-muted shrink-0" />
                <span className="truncate" title={record.email}>{record.email}</span>
              </span>
            )}
            {record.phone && (
              <span className="text-xs text-muted flex items-center gap-1.5">
                <Phone size={12} className="shrink-0" />
                {record.phone}
              </span>
            )}
          </div>
        ) : (
          <span className="text-sm text-muted/40">—</span>
        ),
    },
    {
      title: "Merchant ID",
      key: "merchantId",
      width: 170,
      render: (_, record) => (
        record.merchantId ? (
          <span className="inline-flex items-center gap-1">
            <code className="text-xs font-semibold text-foreground">{record.merchantId}</code>
            <CopyButton text={record.merchantId} title="Copy Merchant ID" />
          </span>
        ) : (
          <span className="text-sm text-muted/40">—</span>
        )
      ),
    },
    {
      title: "Status",
      key: "status",
      width: 200,
      render: (_, record) => <StatusTags user={record} />,
    },
    {
      title: "Plan",
      key: "plan",
      width: 100,
      render: (_, record) => {
        const plan = record.plan ?? "basic";
        return (
          <Tag color={PLAN_COLORS[plan] ?? "default"} bordered={false} className="!text-xs capitalize">
            {plan}
          </Tag>
        );
      },
    },
    {
      title: "Last Login",
      key: "lastLogin",
      width: 150,
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, record) =>
        record.lastLogin ? (
          <Tooltip title={formatDate(record.lastLogin)}>
            <span className="text-sm text-foreground flex items-center gap-1">
              <Clock size={12} className="text-muted" />
              {timeAgo(record.lastLogin)}
            </span>
          </Tooltip>
        ) : (
          <span className="text-sm text-muted/40">Never</span>
        ),
    },
    {
      title: "Joined",
      key: "createdAt",
      width: 150,
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, record) => (
        <span className="text-sm text-muted">{formatDate(record.createdAt)}</span>
      ),
    },
    {
      title: "Action",
      key: "actions",
      width: 100,
      fixed: "right",
      align: "right",
      render: (_, record) => (
        <div className="flex items-center justify-end gap-2">
          <Tooltip title="View details">
            <button
              className="p-1 rounded hover:bg-background transition-colors text-muted hover:text-foreground"
              onClick={() => navigate(`/users-management/${record.id}`)}
            >
              <Eye size={15} />
            </button>
          </Tooltip>
          {canToggleActive && (
            <ActiveSwitch
              user={record}
              onConfirm={() => handleToggleActive(record)}
              loading={toggleActive.isPending && toggleActive.variables === record.id}
            />
          )}
        </div>
      ),
    },
  ];

  // ── Shimmer placeholders (same columns/widths as the real table) ──
  const skeletonCells: Record<string, ReactNode> = {
    user: (
      <div className="flex items-center gap-2.5">
        <Skeleton className="w-8 h-8 !rounded-full shrink-0" />
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-28 rounded" />
          <SkeletonText className="w-20" />
        </div>
      </div>
    ),
    contact: (
      <div className="space-y-1.5">
        <SkeletonText className="w-40" />
        <SkeletonText className="w-24" />
      </div>
    ),
    merchantId: <SkeletonText className="w-24" />,
    status: (
      <div className="flex gap-1">
        <SkeletonBadge className="h-5 w-20" />
        <SkeletonBadge className="h-5 w-24" />
      </div>
    ),
    plan: <SkeletonBadge className="h-5 w-14" />,
    lastLogin: <SkeletonText className="w-20" />,
    createdAt: <SkeletonText className="w-20" />,
    actions: (
      <div className="flex justify-end items-center gap-2">
        <Skeleton className="h-5 w-5 rounded" />
        <SkeletonBadge className="h-4 w-7" />
      </div>
    ),
  };
  const skeletonColumns: ResponsiveColumnsType<UserListItem> = columns.map((col) => ({
    ...col,
    sorter: undefined,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));
  const skeletonRows = Array.from(
    { length: Math.min(pageSize, SKELETON_ROW_COUNT) },
    (_, i) => ({ id: `skeleton-${i}`, isActive: true }) as UserListItem,
  );

  // Build tab items with badge counts from stats (shimmer pill until stats arrive)
  const tabItems = useMemo(() => {
    if (!stats)
      return TABS.map((t) => ({
        key: t.key,
        label: (
          <span className="flex items-center gap-1.5">
            {t.label}
            <SkeletonBadge className="h-5 w-7" />
          </span>
        ),
      }));

    const countMap: Record<TabKey, number | undefined> = {
      all: stats.total,
      verified: stats.kycVerified,
      pending_kyc: stats.kycPending,
      kyc_not_started: stats.kycNotStarted,
      not_onboarded: stats.notOnboarded,
      inactive: stats.inactive,
    };

    return TABS.map((t) => ({
      key: t.key,
      label: (
        <span className="flex items-center gap-1.5">
          {t.label}
          {countMap[t.key] != null && (
            <span
              className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-xs font-medium ${
                t.key === activeTab
                  ? "bg-primary text-white"
                  : "bg-surface-muted text-muted"
              }`}
            >
              {countMap[t.key]}
            </span>
          )}
        </span>
      ),
    }));
  }, [stats, activeTab]);

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Users}
        title="Users"
        subtitle="Manage all registered users"
        stats={
          stats
            ? [
              { icon: Users, iconColor: "text-indigo-500", value: stats.total, label: "total" },
              { icon: ShieldCheck, iconColor: "text-emerald-500", value: stats.kycVerified, label: "KYC verified" },
              { icon: ShieldAlert, iconColor: "text-orange-500", value: stats.kycPending, label: "KYC pending" },
              { icon: ClipboardCheck, iconColor: "text-blue-500", value: stats.onboarded, label: "onboarded" },
              { icon: Activity, iconColor: "text-amber-500", value: stats.active, label: "active" },
              { icon: UserX, iconColor: "text-red-500", value: stats.inactive, label: "inactive" },
            ]
            : undefined
        }
        filters={
          <CollapsibleFilters
            activeCount={[filters.draft.status, filters.draft.isActive, filters.draft.plan].filter(Boolean).length}
            onApply={filters.apply}
            onClearAll={filters.clearAll}
            primary={[
              {
                key: "search",
                label: "Search",
                width: "240px",
                render: (
                  <Input
                    prefix={<Search size={14} className="text-muted" />}
                    placeholder="Name, email, phone, merchant ID..."
                    value={filters.draft.search}
                    onChange={(e) => filters.setFilter("search", e.target.value)}
                    allowClear
                    className="w-full"
                    size="middle"
                  />
                ),
              },
              {
                key: "status",
                label: "Status",
                width: "150px",
                render: (
                  <Select
                    allowClear
                    placeholder="All statuses"
                    value={filters.draft.status}
                    onChange={(val) => filters.setFilter("status", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "Onboarded", value: "onboarded" },
                      { label: "Pending", value: "pending" },
                    ]}
                  />
                ),
              },
              {
                key: "plan",
                label: "Plan",
                width: "140px",
                render: (
                  <Select
                    allowClear
                    placeholder="All Plans"
                    value={filters.draft.plan}
                    onChange={(val) => filters.setFilter("plan", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "Basic", value: "basic" },
                      { label: "Gold", value: "gold" },
                      { label: "Platinum", value: "platinum" },
                      { label: "Diamond", value: "diamond" },
                    ]}
                  />
                ),
              },
              {
                key: "active",
                label: "Active",
                width: "130px",
                render: (
                  <Select
                    allowClear
                    placeholder="All"
                    value={filters.draft.isActive}
                    onChange={(val) => filters.setFilter("isActive", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "Active", value: "true" },
                      { label: "Inactive", value: "false" },
                    ]}
                  />
                ),
              },
            ]}
          />
        }
      />

      {/* ── Tabs ── */}
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border-light">
        <nav className="flex gap-0 -mb-px overflow-x-auto min-w-0">
          {tabItems.map((tab) => (
            <button
              key={tab.key}
              onClick={() => handleTabChange(tab.key)}
              className={`px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab.key
                  ? "border-primary text-primary"
                  : "border-transparent text-muted hover:text-foreground hover:border-border"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
        <div className="pb-2">
          <Segmented<ViewMode>
            size="small"
            value={view}
            onChange={handleViewChange}
            options={[
              { value: "grid", icon: <LayoutGrid size={14} className="inline -mt-0.5" />, title: "Grid view" },
              { value: "table", icon: <List size={14} className="inline -mt-0.5" />, title: "Table view" },
            ]}
          />
        </div>
      </div>

      {view === "grid" ? (
        <div className="space-y-4">
          <SellerCardGrid
            loading={showSkeleton}
            skeletonCount={Math.min(pageSize, 9)}
            isEmpty={users.length === 0}
            empty="No users found"
          >
            {users.map((u) => (
              <UserCard
                key={u.id}
                user={u}
                onOpen={() => navigate(`/users-management/${u.id}`)}
                onToggleActive={() => handleToggleActive(u)}
                toggling={toggleActive.isPending && toggleActive.variables === u.id}
                canToggleActive={canToggleActive}
              />
            ))}
          </SellerCardGrid>
          {paginationProps && paginationProps.total > 0 && (
            <div className="flex justify-end">
              <Pagination {...paginationProps} />
            </div>
          )}
        </div>
      ) : (
      <div ref={tableAreaRef}>
      {showSkeleton && isMobile ? (
        <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading users">
          {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <SkeletonListCard key={i} />)}
        </div>
      ) : (
      <ResponsiveTable
        columns={showSkeleton ? skeletonColumns : columns}
        dataSource={showSkeleton ? skeletonRows : users}
        rowKey="id"
        loading={false}
        size="middle"
        onChange={(_p, _f, sorter) => {
          if (!Array.isArray(sorter) && sorter.order) {
            setSortField(sorter.columnKey as string);
            setSortOrder(sorter.order === "ascend" ? "asc" : "desc");
          } else {
            setSortField(undefined);
            setSortOrder(undefined);
          }
        }}
        pagination={paginationProps ?? false}
        locale={{ emptyText: "No users found" }}
        scroll={isMobile ? { x: 1200 } : { x: 1200, y: tableBodyHeight }}
        mobileHref={showSkeleton ? undefined : (record) => `/users-management/${record.id}`}
        onRow={(record) => (showSkeleton ? {} : {
          className: !record.isActive ? "opacity-60" : "",
          style: { cursor: "pointer" },
          onClick: (e) => {
            const target = e.target as HTMLElement;
            if (target.closest("button, .ant-switch, .ant-popover, .ant-popconfirm")) return;
            navigate(`/users-management/${record.id}`);
          },
        })}
      />
      )}
      </div>
      )}
    </div>
  );
}

// ── Shared by the table and the grid ──

function displayNameOf(user: UserListItem) {
  return user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || "—";
}

function StatusTags({ user }: { user: UserListItem }) {
  const kyc = KYC_TAG[user.kycStatus] ?? KYC_TAG.not_started;
  return (
    <div className="flex flex-wrap gap-1">
      {!user.isActive ? (
        <Tag bordered={false} color="red" className="!text-xs">
          Inactive
        </Tag>
      ) : (
        <Tag bordered={false} color={user.onboardingComplete ? "green" : "orange"} className="!text-xs">
          {user.onboardingComplete ? "Onboarded" : "Not Onboarded"}
        </Tag>
      )}
      <Tag bordered={false} color={kyc.color} className="!text-xs">
        {kyc.label}
      </Tag>
    </div>
  );
}

function ActiveSwitch({ user, onConfirm, loading }: { user: UserListItem; onConfirm: () => void; loading: boolean }) {
  const action = user.isActive ? "Deactivate" : "Activate";
  return (
    <Popconfirm
      title={`${action} user?`}
      description={`This will ${action.toLowerCase()} "${user.name || user.email || user.phone || "this user"}".`}
      onConfirm={onConfirm}
      okText={action}
      okButtonProps={{ danger: user.isActive }}
    >
      <Switch checked={user.isActive} size="small" loading={loading} />
    </Popconfirm>
  );
}

// ── Grid card ──

function UserCard({
  user,
  onOpen,
  onToggleActive,
  toggling,
  canToggleActive,
}: {
  user: UserListItem;
  onOpen: () => void;
  onToggleActive: () => void;
  toggling: boolean;
  canToggleActive: boolean;
}) {
  const plan = user.plan ?? "basic";
  // Clicks on these controls must not open the seller
  const stop = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <SellerCard
      title={displayNameOf(user)}
      subtitle={user.businessName || user.email || user.phone || "—"}
      dimmed={!user.isActive}
      onClick={onOpen}
      aside={
        canToggleActive ? (
          <div onClick={stop}>
            <ActiveSwitch user={user} onConfirm={onToggleActive} loading={toggling} />
          </div>
        ) : undefined
      }
      meta={
        <div className="flex flex-wrap gap-1">
          <StatusTags user={user} />
          <Tag color={PLAN_COLORS[plan] ?? "default"} bordered={false} className="!text-xs capitalize">
            {plan}
          </Tag>
        </div>
      }
      footer={
        (user.email || user.phone) && (
          <div className="min-w-0 text-xs text-muted space-y-0.5">
            {user.email && (
              <div className="flex items-center gap-1.5 min-w-0">
                <Mail size={12} className="shrink-0" />
                <span className="truncate" title={user.email}>{user.email}</span>
              </div>
            )}
            {user.phone && (
              <div className="flex items-center gap-1.5">
                <Phone size={12} className="shrink-0" />
                {user.phone}
              </div>
            )}
          </div>
        )
      }
    >
      <SellerCardStats
        stats={[
          {
            label: "Merchant ID",
            value: user.merchantId ? (
              <span className="inline-flex items-center gap-0.5 max-w-full" onClick={stop}>
                <span className="truncate">{user.merchantId}</span>
                <CopyButton text={user.merchantId} title="Copy Merchant ID" />
              </span>
            ) : (
              "—"
            ),
            muted: !user.merchantId,
          },
          {
            label: "Last login",
            value: user.lastLogin ? (
              <Tooltip title={formatDate(user.lastLogin)}>
                <span>{timeAgo(user.lastLogin)}</span>
              </Tooltip>
            ) : (
              "Never"
            ),
            muted: !user.lastLogin,
          },
          { label: "Joined", value: formatDate(user.createdAt) },
        ]}
      />
    </SellerCard>
  );
}
