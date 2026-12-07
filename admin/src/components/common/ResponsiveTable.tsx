import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Table, Spin, Pagination, Dropdown } from "antd";
import type { TableProps, MenuProps } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ChevronDown, ChevronRight, EllipsisVertical } from "lucide-react";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { SkeletonListCard, SkeletonText } from "./Skeleton";

/**
 * Extended column type that adds mobile-specific hints.
 *
 * - `mobileTitle`: renders as the card header (defaults to first column)
 * - `mobileHidden`: skip this column in card view
 * - `mobileActions`: marks this column as the action column for mobile cards
 * - `mobileMenu`: function returning Dropdown menu items for the three-dot menu
 *    If provided, renders a proper labeled Dropdown on mobile.
 */
export interface ResponsiveColumn {
  mobileTitle?: boolean;
  mobileHidden?: boolean;
  mobileActions?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mobileMenu?: (record: any, index: number) => MenuProps["items"];
  /** Custom shimmer placeholder for this column while `skeleton` is on (defaults to a text bar). */
  skeleton?: ReactNode;
}

export type ResponsiveColumnsType<T> = (ColumnsType<T>[number] & ResponsiveColumn)[];

interface ResponsiveTableProps<T> extends Omit<TableProps<T>, "columns"> {
  columns: ResponsiveColumnsType<T>;
  /** Optional fully-custom mobile card renderer. If provided, auto-card is skipped. */
  mobileCard?: (record: T, index: number) => ReactNode;
  /** URL builder for mobile card tap-to-navigate. When provided, the whole card becomes tappable with a chevron indicator. */
  mobileHref?: (record: T) => string;
  /**
   * Show shimmer placeholder rows shaped by the columns (use for first load and page/filter changes).
   * Replaces the spinner; rows are non-interactive while on.
   */
  skeleton?: boolean;
  /** Number of placeholder rows while `skeleton` is on. */
  skeletonRows?: number;
  /**
   * Desktop only: rows scroll inside the table (fixed header) and the table fills the remaining
   * viewport height, never shorter than `minRows` rows of `rowHeight` px.
   */
  fitHeight?: { rowHeight: number; minRows?: number; reservedBelow?: number };
}

const SKELETON_WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-3/5", "w-4/5"];
const SKELETON_ROW_KEY = "__skeletonKey";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function ResponsiveTable<T extends Record<string, any>>({
  columns,
  mobileCard,
  mobileHref,
  dataSource,
  loading,
  pagination: paginationProp,
  locale,
  onRow,
  rowKey,
  expandable,
  skeleton = false,
  skeletonRows = 8,
  fitHeight,
  ...rest
}: ResponsiveTableProps<T>) {
  const isMobile = useIsMobile();
  const { ref: fitRef, height: fitBodyHeight } = useAvailableHeight<HTMLDivElement>(
    fitHeight?.reservedBelow ?? 150,
    (fitHeight?.rowHeight ?? 0) * (fitHeight?.minRows ?? 10),
  );

  // ── Desktop: render normal themed table ──
  if (!isMobile) {
    const skeletonColumns = columns.map((col, i) => ({
      ...col,
      render: () =>
        col.skeleton ?? (
          <SkeletonText
            className={`${SKELETON_WIDTHS[i % SKELETON_WIDTHS.length]} ${col.align === "right" ? "ml-auto" : col.align === "center" ? "mx-auto" : ""}`}
          />
        ),
    }));
    const skeletonData = Array.from({ length: skeletonRows }, (_, i) => ({ [SKELETON_ROW_KEY]: `skeleton-${i}` }));
    const scroll = fitHeight ? { ...rest.scroll, y: fitBodyHeight } : rest.scroll;
    const rowSelection = skeleton && rest.rowSelection
      ? { ...rest.rowSelection, getCheckboxProps: () => ({ disabled: true }) }
      : rest.rowSelection;

    return (
      <div ref={fitHeight ? fitRef : undefined} className="themed-table rounded-xl border border-border-light overflow-hidden bg-background-elevated overflow-x-auto">
        <Table
          {...rest}
          columns={(skeleton ? skeletonColumns : columns) as ColumnsType<T>}
          dataSource={skeleton ? (skeletonData as unknown as T[]) : dataSource}
          pagination={paginationProp}
          loading={skeleton ? false : loading}
          locale={locale}
          onRow={skeleton ? undefined : onRow}
          rowKey={skeleton ? SKELETON_ROW_KEY : rowKey}
          expandable={skeleton ? undefined : expandable}
          rowSelection={rowSelection}
          scroll={scroll}
        />
      </div>
    );
  }

  if (skeleton) {
    return (
      <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading">
        {Array.from({ length: skeletonRows }, (_, i) => <SkeletonListCard key={i} />)}
      </div>
    );
  }

  // ── Mobile: render cards ──
  const data = (dataSource ?? []) as T[];
  const isLoading = loading === true || (typeof loading === "object" && loading?.spinning);

  // Resolve which columns fill which role
  const titleCol = columns.find((c) => c.mobileTitle) ?? columns[0];
  const actionCol =
    columns.find((c) => c.mobileActions) ??
    columns.find((c) => c.key === "actions") ??
    columns.find((c) => c.key === "toggle");
  const bodyColumns = columns.filter(
    (c) => c !== titleCol && c !== actionCol && !c.mobileHidden,
  );

  function getRowKey(record: T, index: number): string {
    if (typeof rowKey === "function") return String(rowKey(record));
    if (typeof rowKey === "string") return String(record[rowKey]);
    return String(index);
  }

  function renderCell(col: ColumnsType<T>[number], record: T, index: number): ReactNode {
    if ("render" in col && col.render) {
      const dataIndex = "dataIndex" in col ? col.dataIndex : undefined;
      const value = dataIndex ? record[dataIndex as string] : undefined;
      const result = col.render(value, record, index);
      if (result && typeof result === "object" && "children" in result && !("type" in result)) {
        return (result as { children: ReactNode }).children;
      }
      return result as ReactNode;
    }
    if ("dataIndex" in col && col.dataIndex) {
      return String(record[col.dataIndex as string] ?? "—");
    }
    return null;
  }

  const paginationConfig =
    paginationProp && typeof paginationProp === "object" ? paginationProp : null;

  const hasExpandable = expandable && "expandedRowRender" in expandable;

  const totalCount = paginationConfig?.total ?? data.length;
  const pageSize = paginationConfig?.pageSize ?? 10;
  const currentPage = paginationConfig?.current ?? 1;
  const rangeStart = (currentPage - 1) * pageSize + 1;
  const rangeEnd = Math.min(currentPage * pageSize, totalCount);

  return (
    <div className="space-y-2.5">
      {/* ── Mobile list header ── */}
      {!isLoading && totalCount > 0 && (
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-medium text-muted">
            {`${rangeStart}–${rangeEnd} of ${totalCount}`}
          </span>
          {paginationConfig && paginationConfig.current && paginationConfig.pageSize && (
            <span className="text-xs text-muted/60">
              Page {paginationConfig.current} of {Math.ceil(totalCount / (paginationConfig.pageSize ?? 10))}
            </span>
          )}
        </div>
      )}

      {isLoading && (
        <div className="flex justify-center py-12">
          <Spin />
        </div>
      )}

      {!isLoading && data.length === 0 && (
        <div className="text-center py-12 text-sm text-muted">
          {(locale as { emptyText?: string })?.emptyText ?? "No data"}
        </div>
      )}

      {!isLoading &&
        data.map((record, index) => {
          if (mobileCard) {
            return <div key={getRowKey(record, index)}>{mobileCard(record, index)}</div>;
          }
          return (
            <MobileCard
              key={getRowKey(record, index)}
              record={record}
              index={index}
              titleCol={titleCol}
              actionCol={actionCol}
              bodyColumns={bodyColumns}
              renderCell={renderCell}
              onRow={onRow}
              href={mobileHref?.(record)}
              expandable={hasExpandable ? expandable : undefined}
            />
          );
        })}

      {paginationConfig && paginationConfig.total !== undefined && paginationConfig.total > 0 && (
        <div className="flex justify-center pt-2 pb-1">
          <Pagination
            size="small"
            current={paginationConfig.current}
            pageSize={paginationConfig.pageSize}
            total={paginationConfig.total}
            onChange={paginationConfig.onChange}
            showSizeChanger={false}
            simple
          />
        </div>
      )}
    </div>
  );
}

/* ── Mobile card sub-component (keeps expand state per card) ── */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function MobileCard<T extends Record<string, any>>({
  record,
  index,
  titleCol,
  actionCol,
  bodyColumns,
  renderCell,
  onRow,
  href,
  expandable,
}: {
  record: T;
  index: number;
  titleCol: ResponsiveColumnsType<T>[number];
  actionCol: ResponsiveColumnsType<T>[number] | undefined;
  bodyColumns: ResponsiveColumnsType<T>;
  renderCell: (col: ColumnsType<T>[number], record: T, index: number) => ReactNode;
  onRow: TableProps<T>["onRow"];
  href?: string;
  expandable: TableProps<T>["expandable"];
}) {
  const [expanded, setExpanded] = useState(false);
  const navigate = useNavigate();
  const rowProps = onRow?.(record, index);
  const onRowClick = rowProps?.onClick as ((e: React.MouseEvent) => void) | undefined;

  // href takes priority over onRow click for navigation
  const isTappable = !!(href || onRowClick);
  const handleTap = (e: React.MouseEvent) => {
    if (href) {
      navigate(href);
    } else {
      onRowClick?.(e);
    }
  };

  // Build menu items from mobileMenu if provided
  const menuItems = actionCol?.mobileMenu?.(record, index);
  const hasMenu = menuItems && menuItems.length > 0;

  return (
    <div
      className={`rounded-xl border border-border-light bg-background-elevated shadow-sm overflow-hidden ${rowProps?.className ?? ""}`}
      style={rowProps?.style}
    >
      {/* ── Card header ── */}
      <div
        className={`flex items-center gap-2 px-3.5 py-2.5 bg-surface-muted/40 border-b border-border-light/60 ${isTappable ? "cursor-pointer active:bg-primary-bg" : ""}`}
        onClick={isTappable ? handleTap : undefined}
      >
        <div className="min-w-0 flex-1">
          {renderCell(titleCol, record, index)}
        </div>

        {hasMenu && (
          <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
            <Dropdown menu={{ items: menuItems }} trigger={["click"]} placement="bottomRight">
              <button
                type="button"
                className="p-1.5 -mr-1 rounded-lg text-muted hover:text-foreground hover:bg-background-elevated transition-colors"
              >
                <EllipsisVertical size={16} />
              </button>
            </Dropdown>
          </div>
        )}

        {/* Chevron indicator when card is tappable and no menu present */}
        {isTappable && !hasMenu && (
          <div className="shrink-0 text-muted/50">
            <ChevronRight size={16} />
          </div>
        )}
      </div>

      {/* ── Card body: label/value pairs ── */}
      {bodyColumns.length > 0 && (
        <div
          className={`px-3.5 py-2.5 grid grid-cols-2 gap-x-4 gap-y-2.5 ${isTappable ? "cursor-pointer active:bg-primary-bg" : ""}`}
          onClick={isTappable ? handleTap : undefined}
        >
          {bodyColumns.map((col) => {
            const cell = renderCell(col, record, index);
            if (!cell) return null;
            return (
              <div
                key={String(col.key ?? ("dataIndex" in col ? col.dataIndex : ""))}
                className="min-w-0"
              >
                {col.title && typeof col.title === "string" && (
                  <span className="text-xs uppercase tracking-wide text-muted/70 font-semibold block mb-0.5">
                    {col.title}
                  </span>
                )}
                <div className="text-xs text-foreground">{cell}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Expandable section ── */}
      {expandable && (
        <>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(!expanded);
            }}
            className="w-full flex items-center justify-center gap-1.5 py-2 border-t border-border-light/60 text-xs font-medium text-primary hover:bg-primary-bg/50 transition-colors"
          >
            {expanded ? "Hide details" : "View details"}
            <ChevronDown
              size={14}
              className={`transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
            />
          </button>
          {expanded && expandable.expandedRowRender && (
            <div className="px-3.5 pb-3 border-t border-border-light/60 bg-surface-muted">
              {expandable.expandedRowRender(record, index, 0, expanded)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
