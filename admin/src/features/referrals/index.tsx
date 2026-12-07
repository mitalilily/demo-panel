import { useState, useMemo, type ReactNode } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { Tag, Input, Select, Switch, Popconfirm, Tooltip, Segmented, Pagination, message, Modal } from "antd";
import {
  Search,
  Mail,
  Phone,
  Eye,
  CheckCircle2,
  AlertCircle,
  FileCheck,
  Activity,
  UserX,
  LayoutGrid,
  List,
  Gift,
  Trash2,
  ArrowRight,
  Settings,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import CollapsibleFilters from "@/components/common/CollapsibleFilters";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { Skeleton, SkeletonBadge, SkeletonText, SkeletonListCard } from "@/components/common/Skeleton";
import SellerCard, { SellerCardGrid } from "@/components/common/SellerCard";
import { formatDate } from "@/lib/utils";
import { useDebounce } from "@/hooks/useDebounce";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { DEFAULT_PAGE_SIZE } from "@/lib/config";
import { useReferrals, useToggleReferralActive, useDeleteReferral, useReferralSettings, useUpdateReferralSettings } from "./queries";
import type { ReferralListItem, ReferralStatus, ReferralSettings, CommissionType } from "./types";

const PAGE_SIZE_STORAGE_KEY = "demopanel.admin.referrals.pageSize";
const VIEW_STORAGE_KEY = "demopanel.admin.referrals.view";
const PAGE_SIZE_VALUES = [10, 20, 50, 100];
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

type TabKey = "all" | "approved" | "pending" | "under_review" | "rejected" | "inactive";

interface TabDef {
  key: TabKey;
  label: string;
  filters: Record<string, string | undefined>;
}

const TABS: TabDef[] = [
  { key: "all", label: "All Referrals", filters: {} },
  { key: "approved", label: "Approved", filters: { status: "approved" } },
  { key: "pending", label: "Pending Review", filters: { status: "pending" } },
  { key: "under_review", label: "Under Review", filters: { status: "under_review" } },
  { key: "rejected", label: "Rejected", filters: { status: "rejected" } },
  { key: "inactive", label: "Inactive", filters: { isActive: "false" } },
];

const STATUS_TAG: Record<ReferralStatus, { color: string; label: string }> = {
  pending: { color: "orange", label: "Pending" },
  under_review: { color: "blue", label: "Under Review" },
  approved: { color: "green", label: "Approved" },
  rejected: { color: "red", label: "Rejected" },
};

export default function ReferralsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [settingsOpen, setSettingsOpen] = useState(false);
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
    } catch {
      /* ignore */
    }
  }

  const filters = useDeferredFilters(
    {
      search: "",
      status: undefined as string | undefined,
      isActive: undefined as string | undefined,
    },
    () => setPage(1),
  );
  const debouncedSearch = useDebounce(filters.applied.search);

  const currentTabDef = TABS.find((t) => t.key === activeTab)!;
  const mergedFilters = useMemo(() => {
    const base: Record<string, string | undefined> = {
      status: filters.applied.status,
      isActive: filters.applied.isActive,
    };
    return { ...base, ...currentTabDef.filters };
  }, [filters.applied.status, filters.applied.isActive, currentTabDef]);

  const { data, isLoading, isPlaceholderData } = useReferrals({
    search: debouncedSearch || undefined,
    ...mergedFilters,
    page,
    limit: pageSize,
    sortField,
    sortOrder,
  });

  const showSkeleton = isLoading || isPlaceholderData;
  const isMobile = useIsMobile();
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_CHROME_HEIGHT,
    TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS,
  );

  const toggleActive = useToggleReferralActive();
  const deleteReferral = useDeleteReferral();

  const referrals = data?.referrals ?? [];
  const pagination = data?.pagination;
  const stats = data?.stats;

  function handleToggleActive(ref: ReferralListItem) {
    const action = ref.isActive ? "deactivate" : "activate";
    toggleActive.mutate(ref.id, {
      onSuccess: () => message.success(`Referral partner ${action}d successfully`),
      onError: (err: any) => message.error(err?.response?.data?.error || `Failed to ${action} partner`),
    });
  }

  function handleDelete(ref: ReferralListItem) {
    deleteReferral.mutate(ref.id, {
      onSuccess: () => message.success("Referral lead deleted successfully"),
      onError: (err: any) => message.error(err?.response?.data?.error || "Failed to delete referral lead"),
    });
  }

  function handlePageChange(p: number, size: number) {
    if (size !== pageSize) {
      setPageSize(size);
      setPage(1);
      try {
        window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(size));
      } catch {
        /* ignore */
      }
    } else {
      setPage(p);
    }
  }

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

  const columns: ResponsiveColumnsType<ReferralListItem> = [
    {
      title: "Partner",
      key: "name",
      width: 240,
      fixed: isMobile ? undefined : "left",
      render: (_, record) => {
        const initials =
          record.name
            .trim()
            .split(/\s+/)
            .map((w) => w[0])
            .join("")
            .toUpperCase()
            .slice(0, 2) || "?";

        return (
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 ${
                record.isActive ? "bg-primary-bg text-primary" : "bg-red-50 text-red-500"
              }`}
            >
              {initials}
            </div>
            <div className="min-w-0">
              <span className="text-sm font-semibold text-foreground block truncate leading-tight">
                {record.name}
              </span>
              <span className="text-xs text-muted truncate block mt-0.5">
                {record.businessName || record.promotionChannel}
              </span>
              {(record.referredByCode || record.referredByName) && (
                <div className="mt-1 space-y-0.5">
                  <div className="flex items-center gap-1 min-w-0">
                    <ArrowRight size={10} className="text-amber-500 shrink-0" />
                    {record.referredByUserId ? (
                      <Link
                        to={`/users-management/${record.referredByUserId}`}
                        className="text-xs text-amber-700 dark:text-amber-400 font-semibold truncate hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {record.referredByName || "—"}
                      </Link>
                    ) : (
                      <span className="text-xs text-amber-700 dark:text-amber-400 font-semibold truncate">
                        {record.referredByName || "—"}
                      </span>
                    )}
                  </div>
                  {record.referredByCode && (
                    <span className="text-xs text-amber-600 dark:text-amber-500">
                      Seller Code:{" "}
                      <code className="font-mono font-bold">{record.referredByCode}</code>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      },
    },
    {
      title: "Contact",
      key: "contact",
      width: 230,
      render: (_, record) => (
        <div className="min-w-0 space-y-0.5">
          <div className="text-sm text-foreground flex items-center gap-1.5 min-w-0">
            <Mail size={13} className="text-muted shrink-0" />
            <span className="truncate" title={record.email}>
              {record.email}
            </span>
          </div>
          <div className="text-xs text-muted flex items-center gap-1.5">
            <Phone size={12} className="shrink-0" />
            {record.phone}
          </div>
        </div>
      ),
    },
    {
      title: "KYC / Documents",
      key: "kyc",
      width: 170,
      render: (_, record) => (
        <div className="text-xs space-y-0.5">
          <div className="text-foreground">
            PAN: <code className="font-mono">{record.panNumber}</code>
          </div>
          <div className="text-muted">
            AAD:{" "}
            <code className="font-mono">
              {record.aadhaarNumber
                ? record.aadhaarNumber.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ")
                : "—"}
            </code>
          </div>
        </div>
      ),
    },
    {
      title: "Status",
      key: "status",
      width: 150,
      render: (_, record) => {
        const tag = STATUS_TAG[record.status] || STATUS_TAG.pending;
        return (
          <div className="flex flex-wrap gap-1">
            {!record.isActive && (
              <Tag bordered={false} color="red" className="!text-xs">
                Inactive
              </Tag>
            )}
            <Tag bordered={false} color={tag.color} className="!text-xs font-medium">
              {tag.label}
            </Tag>
          </div>
        );
      },
    },
    {
      title: "Commission",
      key: "commissionRate",
      width: 120,
      render: (_, record) => (
        <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full">
          {record.commissionRate}%
        </span>
      ),
    },
    {
      title: "Applied",
      key: "createdAt",
      width: 140,
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, record) => <span className="text-sm text-muted">{formatDate(record.createdAt)}</span>,
    },
    {
      title: "Action",
      key: "actions",
      width: 120,
      fixed: "right",
      align: "right",
      render: (_, record) => (
        <div className="flex items-center justify-end gap-2">
          <Tooltip title="View referral details">
            <button
              className="p-1 rounded hover:bg-background transition-colors text-muted hover:text-foreground cursor-pointer"
              onClick={() => navigate(`/referrals/${record.id}`)}
            >
              <Eye size={15} />
            </button>
          </Tooltip>
          <Popconfirm
            title={`${record.isActive ? "Deactivate" : "Activate"} partner?`}
            description={`Are you sure you want to ${record.isActive ? "deactivate" : "activate"} ${record.name}?`}
            onConfirm={() => handleToggleActive(record)}
            okText={record.isActive ? "Deactivate" : "Activate"}
            okButtonProps={{ danger: record.isActive }}
          >
            <Switch
              checked={record.isActive}
              size="small"
              loading={toggleActive.isPending && toggleActive.variables === record.id}
            />
          </Popconfirm>
          <Popconfirm
            title="Delete referral lead?"
            description={`Are you sure you want to delete ${record.name}? This will revoke their access permanently.`}
            onConfirm={() => handleDelete(record)}
            okText="Delete"
            okButtonProps={{ danger: true, loading: deleteReferral.isPending && deleteReferral.variables === record.id }}
          >
            <Tooltip title="Delete referral lead">
              <button
                className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors text-muted hover:text-red-500 cursor-pointer"
                disabled={deleteReferral.isPending && deleteReferral.variables === record.id}
              >
                <Trash2 size={15} />
              </button>
            </Tooltip>
          </Popconfirm>
        </div>
      ),
    },
  ];

  const skeletonCells: Record<string, ReactNode> = {
    name: (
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
    referralCode: <SkeletonText className="w-24" />,
    kyc: <SkeletonText className="w-28" />,
    status: (
      <div className="flex gap-1">
        <SkeletonBadge className="h-5 w-20" />
      </div>
    ),
    commissionRate: <SkeletonBadge className="h-5 w-14" />,
    createdAt: <SkeletonText className="w-20" />,
    actions: <Skeleton className="h-5 w-16" />,
  };

  const skeletonColumns: ResponsiveColumnsType<ReferralListItem> = columns.map((col) => ({
    ...col,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));
  const skeletonRows: ReferralListItem[] = Array.from({ length: pageSize }, (_, i) => ({
    id: `skel-${i}`,
    referralId: "",
    name: "",
    email: "",
    phone: "",
    promotionChannel: "",
    referralCode: "",
    status: "pending",
    commissionRate: 10,
    isActive: true,
    panNumber: "",
    aadhaarNumber: "",
    createdAt: "",
    updatedAt: "",
  }));

  const tabItems = [
    { key: "all", label: `All Referrals ${stats?.total ?? ""}` },
    { key: "approved", label: `Approved ${stats?.approved ?? ""}` },
    { key: "pending", label: `Pending Review ${stats?.pending ?? ""}` },
    { key: "under_review", label: `Under Review ${stats?.underReview ?? ""}` },
    { key: "rejected", label: `Rejected ${stats?.rejected ?? ""}` },
    { key: "inactive", label: `Inactive ${stats?.inactive ?? ""}` },
  ];

  return (
    <div className="space-y-4">
      {/* ── Commission Settings Modal ── */}
      <CommissionSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {/* ── Page Header ── */}
      <PageHeader
        icon={Gift}
        title="Referrals"
        subtitle="Manage all registered referral partners and affiliate applications"
        titleExtra={
          <button
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-background-elevated border border-border-light text-foreground hover:border-primary/40 transition-colors"
          >
            <Settings size={13} /> Commission Settings
          </button>
        }
        stats={
          stats
            ? [
                { icon: Gift, iconColor: "text-indigo-500", value: stats.total, label: "total" },
                { icon: CheckCircle2, iconColor: "text-emerald-500", value: stats.approved, label: "Approved" },
                { icon: AlertCircle, iconColor: "text-orange-500", value: stats.pending, label: "Pending Review" },
                { icon: FileCheck, iconColor: "text-blue-500", value: stats.underReview, label: "Under Review" },
                { icon: Activity, iconColor: "text-amber-500", value: stats.active, label: "active" },
                { icon: UserX, iconColor: "text-red-500", value: stats.inactive, label: "inactive" },
              ]
            : undefined
        }
        filters={
          <CollapsibleFilters
            activeCount={[filters.draft.status, filters.draft.isActive].filter(Boolean).length}
            onApply={filters.apply}
            onClearAll={filters.clearAll}
            primary={[
              {
                key: "search",
                label: "Search",
                width: "280px",
                render: (
                  <Input
                    allowClear
                    prefix={<Search size={14} className="text-muted" />}
                    placeholder="Name, email, phone, referral code..."
                    value={filters.draft.search}
                    onChange={(e) => filters.setFilter("search", e.target.value)}
                    onPressEnter={filters.apply}
                    className="w-full"
                    size="middle"
                  />
                ),
              },
              {
                key: "status",
                label: "Status",
                width: "160px",
                render: (
                  <Select
                    allowClear
                    placeholder="All statuses"
                    value={filters.draft.status}
                    onChange={(val) => filters.setFilter("status", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "Approved", value: "approved" },
                      { label: "Pending", value: "pending" },
                      { label: "Under Review", value: "under_review" },
                      { label: "Rejected", value: "rejected" },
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

      {/* ── Tabs & View Toggle ── */}
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border-light">
        <nav className="flex gap-0 -mb-px overflow-x-auto min-w-0">
          {tabItems.map((tab) => (
            <button
              key={tab.key}
              onClick={() => handleTabChange(tab.key)}
              className={`px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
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

      {/* ── Content View ── */}
      {view === "grid" ? (
        <div className="space-y-4">
          <SellerCardGrid
            loading={showSkeleton}
            skeletonCount={Math.min(pageSize, 9)}
            isEmpty={referrals.length === 0}
            empty="No referral partners found"
          >
            {referrals.map((ref) => (
              <ReferralCard
                key={ref.id}
                referral={ref}
                onOpen={() => navigate(`/referrals/${ref.id}`)}
                onToggleActive={() => handleToggleActive(ref)}
                toggling={toggleActive.isPending && toggleActive.variables === ref.id}
                onDelete={() => handleDelete(ref)}
                deleting={deleteReferral.isPending && deleteReferral.variables === ref.id}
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
            <div
              className="rounded-xl border border-border-light bg-background-elevated overflow-hidden"
              aria-busy="true"
            >
              {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => (
                <SkeletonListCard key={i} />
              ))}
            </div>
          ) : (
            <ResponsiveTable
              columns={showSkeleton ? skeletonColumns : columns}
              dataSource={showSkeleton ? skeletonRows : referrals}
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
              locale={{ emptyText: "No referral partners found" }}
              scroll={isMobile ? { x: 1100 } : { x: 1100, y: tableBodyHeight }}
              mobileHref={showSkeleton ? undefined : (record) => `/referrals/${record.id}`}
              onRow={(record) =>
                showSkeleton
                  ? {}
                  : {
                      className: !record.isActive ? "opacity-60 cursor-pointer" : "cursor-pointer",
                      onClick: (e) => {
                        const target = e.target as HTMLElement;
                        if (target.closest("button, .ant-switch, .ant-popover, .ant-popconfirm")) return;
                        navigate(`/referrals/${record.id}`);
                      },
                    }
              }
            />
          )}
        </div>
      )}
    </div>
  );
}

function ReferralCard({
  referral,
  onOpen,
  onToggleActive,
  toggling,
  onDelete,
  deleting,
}: {
  referral: ReferralListItem;
  onOpen: () => void;
  onToggleActive: () => void;
  toggling: boolean;
  onDelete: () => void;
  deleting: boolean;
}) {
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const statusCfg = STATUS_TAG[referral.status] || STATUS_TAG.pending;

  return (
    <SellerCard
      title={referral.name}
      subtitle={referral.businessName || referral.promotionChannel || referral.email}
      dimmed={!referral.isActive}
      onClick={onOpen}
      aside={
        <div onClick={stop} className="flex items-center gap-1.5">
          <Popconfirm
            title={`${referral.isActive ? "Deactivate" : "Activate"} partner?`}
            description={`Are you sure you want to ${referral.isActive ? "deactivate" : "activate"} ${referral.name}?`}
            onConfirm={onToggleActive}
            okText={referral.isActive ? "Deactivate" : "Activate"}
            okButtonProps={{ danger: referral.isActive }}
          >
            <Switch checked={referral.isActive} size="small" loading={toggling} />
          </Popconfirm>
          <Popconfirm
            title="Delete referral lead?"
            description={`Are you sure you want to delete ${referral.name}? This will revoke their access permanently.`}
            onConfirm={onDelete}
            okText="Delete"
            okButtonProps={{ danger: true, loading: deleting }}
          >
            <Tooltip title="Delete referral lead">
              <button
                className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors text-muted hover:text-red-500 cursor-pointer"
                disabled={deleting}
              >
                <Trash2 size={15} />
              </button>
            </Tooltip>
          </Popconfirm>
        </div>
      }
      meta={
        <div className="flex flex-wrap gap-1.5 items-center min-h-[30px]">
          {!referral.isActive && (
            <Tag bordered={false} color="red" className="!text-xs font-medium !m-0">
              Inactive
            </Tag>
          )}
          <Tag bordered={false} color={statusCfg.color} className="!text-xs font-semibold !m-0">
            {statusCfg.label}
          </Tag>
          {referral.promotionChannel && (
            <Tag bordered={false} color="blue" className="!text-xs !m-0 max-w-[170px] truncate" title={referral.promotionChannel}>
              {referral.promotionChannel}
            </Tag>
          )}
          <Tag bordered={false} color="green" className="!text-xs font-semibold !m-0">
            {referral.commissionRate}% Comm.
          </Tag>
        </div>
      }
      footer={
        (referral.email || referral.phone) && (
          <div className="min-w-0 w-full text-xs text-muted space-y-1">
            {referral.email && (
              <div className="flex items-center gap-1.5 min-w-0">
                <Mail size={12} className="shrink-0 text-muted" />
                <span className="truncate" title={referral.email}>
                  {referral.email}
                </span>
              </div>
            )}
            {referral.phone && (
              <div className="flex items-center gap-1.5">
                <Phone size={12} className="shrink-0 text-muted" />
                <span>{referral.phone}</span>
              </div>
            )}
          </div>
        )
      }
    >
      <div className="space-y-2">
        {/* Referred By - shown only if present */}
        {(referral.referredByCode || referral.referredByName) && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-800/40 px-3 py-2">
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">Lead Source</span>
              <ArrowRight size={10} className="text-amber-500 shrink-0" />
              {referral.referredByUserId ? (
                <Link
                  to={`/users-management/${referral.referredByUserId}`}
                  className="text-xs font-semibold text-amber-800 dark:text-amber-300 truncate hover:underline"
                  onClick={(e) => e.stopPropagation()}
                >
                  {referral.referredByName || "—"}
                </Link>
              ) : (
                <span className="text-xs font-semibold text-amber-800 dark:text-amber-300 truncate">
                  {referral.referredByName || "—"}
                </span>
              )}
            </div>
            {referral.referredByCode && (
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-amber-600 dark:text-amber-500 uppercase tracking-wider font-medium">Seller Ref. Code</span>
                <code className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 rounded">
                  {referral.referredByCode}
                </code>
              </div>
            )}
          </div>
        )}

        {/* 2-Column Stats - plenty of room so KYC/PAN and Joined date never truncate */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-surface-muted/60 border border-border-light px-2.5 py-2 text-center min-w-0">
            <div className="text-xs text-muted font-medium uppercase tracking-wide mb-0.5">KYC / PAN</div>
            <div className="font-mono text-xs font-semibold text-foreground truncate">
              {referral.panNumber || "—"}
            </div>
          </div>
          <div className="rounded-xl bg-surface-muted/60 border border-border-light px-2.5 py-2 text-center min-w-0">
            <div className="text-xs text-muted font-medium uppercase tracking-wide mb-0.5">Joined</div>
            <div className="text-xs font-semibold text-foreground truncate" title={formatDate(referral.createdAt)}>
              {formatDate(referral.createdAt)}
            </div>
          </div>
        </div>
      </div>
    </SellerCard>
  );
}

function CommissionRow({
  label,
  description,
  field,
  local,
  setLocal,
}: {
  label: string;
  description: string;
  field: keyof ReferralSettings;
  local: ReferralSettings;
  setLocal: (updater: (prev: ReferralSettings) => ReferralSettings) => void;
}) {
  const val: CommissionType = local[field];
  const isInr = val.commissionUnit === "inr";
  return (
    <div className="flex items-start justify-between gap-4 py-3 border-b border-border-light last:border-0">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <Switch
            size="small"
            checked={val.enabled}
            onChange={(checked) => setLocal((prev) => ({ ...prev, [field]: { ...prev[field], enabled: checked } }))}
          />
          <span className="text-sm font-semibold text-foreground">{label}</span>
        </div>
        <p className="text-xs text-muted">{description}</p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex rounded-lg border border-border-light overflow-hidden text-xs font-semibold">
          <button
            type="button"
            disabled={!val.enabled}
            onClick={() => setLocal((prev) => ({ ...prev, [field]: { ...prev[field], commissionUnit: "percent" } }))}
            className={`px-2 py-1 transition-colors disabled:opacity-40 ${!isInr ? "bg-primary text-white" : "bg-background text-muted hover:bg-surface-muted"}`}
          >
            %
          </button>
          <button
            type="button"
            disabled={!val.enabled}
            onClick={() => setLocal((prev) => ({ ...prev, [field]: { ...prev[field], commissionUnit: "inr" } }))}
            className={`px-2 py-1 transition-colors disabled:opacity-40 ${isInr ? "bg-primary text-white" : "bg-background text-muted hover:bg-surface-muted"}`}
          >
            ₹
          </button>
        </div>
        <div className="relative flex items-center">
          {isInr && (
            <span className="absolute left-2 text-xs text-muted pointer-events-none select-none font-semibold">₹</span>
          )}
          <input
            type="number"
            min={0}
            step={0.01}
            value={val.rate === 0 ? "" : val.rate}
            placeholder="0"
            disabled={!val.enabled}
            onFocus={(e) => { const t = e.target; setTimeout(() => t.select(), 0); }}
            onChange={(e) => {
              const raw = e.target.value;
              const parsed = raw === "" ? 0 : parseFloat(raw);
              setLocal((prev) => ({ ...prev, [field]: { ...prev[field], rate: isNaN(parsed) ? 0 : parsed } }));
            }}
            className={`w-24 py-1 text-sm font-bold rounded-lg border border-border-light bg-background text-foreground text-right focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-40 disabled:cursor-not-allowed ${isInr ? "pl-6 pr-2" : "px-2"}`}
          />
          {!isInr && <span className="ml-1 text-xs text-muted font-semibold">%</span>}
        </div>
      </div>
    </div>
  );
}

function CommissionSettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, isLoading } = useReferralSettings();
  const updateSettings = useUpdateReferralSettings();

  const [local, setLocal] = useState<ReferralSettings>({
    perOrderCommission: { enabled: false, rate: 0, commissionUnit: "percent" },
    perReferralCommission: { enabled: false, rate: 0, commissionUnit: "percent" },
    billingCommission: { enabled: false, rate: 0, commissionUnit: "percent" },
  });

  const initialized = useState(false);
  if (data?.settings && !initialized[0]) {
    initialized[1](true);
    setLocal({
      perOrderCommission: { ...data.settings.perOrderCommission, commissionUnit: data.settings.perOrderCommission.commissionUnit ?? "percent" },
      perReferralCommission: { ...data.settings.perReferralCommission, commissionUnit: data.settings.perReferralCommission.commissionUnit ?? "percent" },
      billingCommission: { ...data.settings.billingCommission, commissionUnit: data.settings.billingCommission.commissionUnit ?? "percent" },
    });
  }

  const handleSave = async () => {
    try {
      await updateSettings.mutateAsync(local);
      message.success("Commission settings saved");
      onClose();
    } catch {
      message.error("Failed to save settings");
    }
  };

  const handleOpen = () => {
    if (data?.settings) {
      setLocal({
        perOrderCommission: { ...data.settings.perOrderCommission, commissionUnit: data.settings.perOrderCommission.commissionUnit ?? "percent" },
        perReferralCommission: { ...data.settings.perReferralCommission, commissionUnit: data.settings.perReferralCommission.commissionUnit ?? "percent" },
        billingCommission: { ...data.settings.billingCommission, commissionUnit: data.settings.billingCommission.commissionUnit ?? "percent" },
      });
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      afterOpenChange={(o) => { if (o) handleOpen(); }}
      title={
        <div className="flex items-center gap-2">
          <Settings size={16} className="text-primary" />
          <span>Commission Settings</span>
        </div>
      }
      footer={null}
      width={480}
    >
      {isLoading ? (
        <div className="py-8 text-center text-muted text-sm">Loading…</div>
      ) : (
        <div className="py-2">
          <p className="text-xs text-muted mb-4">
            Toggle each type on or off and choose <strong>%</strong> for a percentage or <strong>₹</strong> for a fixed INR amount per order. Only enabled types appear on the affiliate partner dashboard.
          </p>
          <CommissionRow
            field="perOrderCommission"
            label="Per Order Commission"
            description="Affiliate earns this % on every fulfilled shipment by their referred merchants"
            local={local}
            setLocal={setLocal}
          />
          <CommissionRow
            field="perReferralCommission"
            label="Per Referral Commission"
            description="One-time % bonus when a referred merchant completes their first order"
            local={local}
            setLocal={setLocal}
          />
          <CommissionRow
            field="billingCommission"
            label="Billing Commission"
            description="% of the merchant's monthly billing amount paid to the affiliate"
            local={local}
            setLocal={setLocal}
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              onClick={onClose}
              className="px-4 py-1.5 text-sm rounded-lg border border-border-light text-muted hover:text-foreground transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={updateSettings.isPending}
              className="px-4 py-1.5 text-sm font-semibold rounded-lg bg-primary text-white hover:bg-primary/90 transition-colors disabled:opacity-60"
            >
              {updateSettings.isPending ? "Saving…" : "Save Settings"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
