import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Checkbox, Pagination, Tag, Tooltip } from "antd";
import { CreditCard, Download, Landmark, Package, StickyNote, X } from "lucide-react";
import { formatCourierDisplay, formatCurrency, formatDate } from "@/lib/utils";
import type { AdminCodSettlementItem, CodRemittanceOrderItem, CodSettlementMode } from "../types";
import { remittanceStatusMeta } from "../statusMeta";
import CopyableTransactionId from "./CopyableTransactionId";

interface Props {
  record: AdminCodSettlementItem;
  /** Selected remittance ids for this batch — owned by the page so it survives re-renders. */
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
  /** Settle the selected pending orders (opens the settlement modal). */
  onSettleSelected: (mode: CodSettlementMode, ids: string[]) => void;
  onCreditOrder: (order: CodRemittanceOrderItem) => void;
  onBankSettleOrder: (order: CodRemittanceOrderItem) => void;
  onEditNotes: (order: CodRemittanceOrderItem) => void;
  onDownloadCsv: () => void;
}

const PAGE_SIZE_OPTIONS = ["10", "20", "50", "100"];

/**
 * Orders inside one day/seller settlement row.
 *
 * Declared at module level (not inside the page component) so its pagination
 * state is not reset every time the page re-renders, e.g. when a modal opens.
 */
export default function BatchOrdersTable({
  record,
  selectedIds,
  onSelectionChange,
  onSettleSelected,
  onCreditOrder,
  onBankSettleOrder,
  onEditNotes,
  onDownloadCsv,
}: Props) {
  const [orderPage, setOrderPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const orders = record.orders || [];
  const totalOrders = orders.length;

  // Keep the current page valid if the order list shrinks after a refetch
  const lastPage = Math.max(1, Math.ceil(totalOrders / pageSize));
  useEffect(() => {
    if (orderPage > lastPage) setOrderPage(lastPage);
  }, [orderPage, lastPage]);

  const paginatedOrders = orders.slice((orderPage - 1) * pageSize, orderPage * pageSize);

  const pendingOrders = useMemo(() => orders.filter((o) => o.status === "pending"), [orders]);
  const pendingIds = useMemo(() => new Set(pendingOrders.map((o) => o._id)), [pendingOrders]);

  // Drop ids that are no longer pending (e.g. settled since they were selected)
  const selected = useMemo(() => selectedIds.filter((id) => pendingIds.has(id)), [selectedIds, pendingIds]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const selectedOrders = pendingOrders.filter((o) => selectedSet.has(o._id));
  const selectedRemittable = selectedOrders.reduce((sum, o) => sum + (o.remittableAmount || 0), 0);
  const selectedCod = selectedOrders.reduce((sum, o) => sum + (o.codAmount || 0), 0);

  // Header checkbox works on the current page only; selections on other pages are kept.
  const pagePendingIds = paginatedOrders.filter((o) => o.status === "pending").map((o) => o._id);
  const pageSelectedCount = pagePendingIds.filter((id) => selectedSet.has(id)).length;
  const allPageSelected = pagePendingIds.length > 0 && pageSelectedCount === pagePendingIds.length;
  const somePageSelected = pageSelectedCount > 0 && !allPageSelected;

  function toggleOne(id: string, checked: boolean) {
    onSelectionChange(checked ? [...selected, id] : selected.filter((s) => s !== id));
  }

  function togglePage(checked: boolean) {
    const pageIds = new Set(pagePendingIds);
    const others = selected.filter((id) => !pageIds.has(id));
    onSelectionChange(checked ? [...others, ...pagePendingIds] : others);
  }

  return (
    <div className="p-3 bg-surface-muted/30 rounded-xl border border-border-light my-2 space-y-2.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="text-xs font-semibold text-foreground flex items-center gap-2">
          <Package size={14} className="text-primary" />
          <span>
            Orders for {record.user?.businessName || record.user?.name || record.user?.email || "Seller"} on{" "}
            {record.collectedDateStr}
          </span>
          <span className="text-muted font-normal text-xs">
            ({totalOrders} {totalOrders === 1 ? "order" : "orders"})
          </span>
        </div>
        <button
          type="button"
          onClick={onDownloadCsv}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border border-border-light bg-background-elevated hover:bg-background transition-colors text-foreground"
        >
          <Download size={12} />
          CSV
        </button>
      </div>

      {selected.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 rounded-lg border border-primary/30 bg-primary/5">
          <div className="text-xs text-muted">
            <span className="font-semibold text-foreground">{selected.length}</span> of {pendingOrders.length} pending
            selected · COD <span className="font-semibold text-foreground tabular-nums">{formatCurrency(selectedCod)}</span>{" "}
            · Remittable{" "}
            <span className="font-bold text-emerald-600 tabular-nums">{formatCurrency(selectedRemittable)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSettleSelected("wallet", selected)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border border-border-light bg-background-elevated hover:border-emerald-500 hover:text-emerald-600 transition-colors text-foreground"
            >
              <CreditCard size={12} />
              Credit to Wallet
            </button>
            <button
              type="button"
              onClick={() => onSettleSelected("bank", selected)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border border-border-light bg-background-elevated hover:border-purple-500 hover:text-purple-600 transition-colors text-foreground"
            >
              <Landmark size={12} />
              Settle with Bank
            </button>
            <Tooltip title="Clear selection">
              <button
                type="button"
                onClick={() => onSelectionChange([])}
                className="p-1 rounded hover:bg-background transition-colors text-muted hover:text-foreground"
              >
                <X size={14} />
              </button>
            </Tooltip>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-border-light bg-background-elevated overflow-hidden">
        <table className="w-full text-left border-collapse text-xs table-fixed cod-batch-orders-table">
          <colgroup>
            <col className="w-[5%]" />
            <col className="w-[25%]" />
            <col className="w-[10%]" />
            <col className="w-[15%]" />
            <col className="w-[15%]" />
            <col className="w-[10%]" />
          </colgroup>
          <thead>
            <tr className="bg-surface-muted/50 border-b border-border-light">
              <th className="py-2.5 px-3 text-center">
                <Tooltip title={pagePendingIds.length ? "Select pending orders on this page" : "No pending orders on this page"}>
                  <Checkbox
                    checked={allPageSelected}
                    indeterminate={somePageSelected}
                    disabled={pagePendingIds.length === 0}
                    onChange={(e) => togglePage(e.target.checked)}
                  />
                </Tooltip>
              </th>
              <th className="py-2.5 px-3 text-left font-semibold text-muted text-xs uppercase tracking-wider">Order ID / AWB</th>
              <th className="py-2.5 px-3 text-left font-semibold text-muted text-xs uppercase tracking-wider">Courier</th>
              <th className="py-2.5 px-3 text-right font-semibold text-muted text-xs uppercase tracking-wider">COD Amount</th>
               <th className="py-2.5 px-3 text-center font-semibold text-muted text-xs uppercase tracking-wider">Status</th>
              <th className="py-2.5 px-3 text-right font-semibold text-muted text-xs uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody>
            {paginatedOrders.map((o, idx) => {
              const isLast = idx === paginatedOrders.length - 1;
              const isPending = o.status === "pending";
              const isSelected = selectedSet.has(o._id);
              const statusMeta = remittanceStatusMeta(o.status);
              return (
                <tr
                  key={o._id}
                  className={`${!isLast ? "border-b border-border-light" : ""} ${isSelected ? "bg-primary/5" : ""}`}
                >
                  <td className="py-2.5 px-3 text-center">
                    <Checkbox
                      checked={isSelected}
                      disabled={!isPending}
                      onChange={(e) => toggleOne(o._id, e.target.checked)}
                    />
                  </td>
                  <td className="py-2.5 px-3 text-left">
                    <Link to={`/orders/${o.orderId}`} className="block">
                      <span className="font-medium text-xs text-foreground hover:text-primary transition-colors">{o.orderNumber}</span>
                      <div className="text-xs text-muted font-mono">AWB: {o.awbNumber}</div>
                    </Link>
                    {o.utrNumber && (
                      <div className="mt-1 flex items-center gap-1">
                        <span className="text-xs text-muted font-mono">UTR:</span>
                        <CopyableTransactionId value={o.utrNumber} />
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-left">
                    <Tag bordered={false} className="text-xs m-0">
                      {formatCourierDisplay(o.courierPartner)}
                    </Tag>
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-xs font-medium text-foreground">
                    {formatCurrency(o.codAmount)}
                  </td>

                  <td className="py-2.5 px-3 text-center">
                    <Tooltip
                      title={
                        o.status === "settled_bank" && o.bankSettledAt
                          ? `Paid to bank on ${formatDate(o.bankSettledAt)}${
                              o.bankSettledAmount != null ? ` · ${formatCurrency(o.bankSettledAmount)}` : ""
                            } — wallet not credited`
                          : undefined
                      }
                    >
                      <Tag color={statusMeta.color} bordered={false} className="text-xs m-0 whitespace-normal">
                        {statusMeta.label}
                      </Tag>
                    </Tooltip>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {isPending && (
                        <>
                          <Tooltip title="Credit to wallet">
                            <button
                              type="button"
                              onClick={() => onCreditOrder(o)}
                              className="p-1 rounded hover:bg-background transition-colors text-muted hover:text-emerald-600"
                            >
                              <CreditCard size={14} />
                            </button>
                          </Tooltip>
                          <Tooltip title="Mark settled with bank (no wallet credit)">
                            <button
                              type="button"
                              onClick={() => onBankSettleOrder(o)}
                              className="p-1 rounded hover:bg-background transition-colors text-muted hover:text-purple-600"
                            >
                              <Landmark size={14} />
                            </button>
                          </Tooltip>
                        </>
                      )}
                      <Tooltip title={o.notes ? `Notes: ${o.notes}` : "Add notes"}>
                        <button
                          type="button"
                          onClick={() => onEditNotes(o)}
                          className={`p-1 rounded hover:bg-background transition-colors ${
                            o.notes ? "text-amber-500" : "text-muted hover:text-foreground"
                          }`}
                        >
                          <StickyNote size={14} />
                        </button>
                      </Tooltip>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {totalOrders > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-3 py-2 border-t border-border-light bg-surface-muted/30">
            <span className="text-xs text-muted">
              Showing {(orderPage - 1) * pageSize + 1}–{Math.min(orderPage * pageSize, totalOrders)} of {totalOrders} orders
            </span>
            <Pagination
              size="small"
              current={orderPage}
              pageSize={pageSize}
              total={totalOrders}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              showSizeChanger
              onChange={(p, ps) => {
                if (ps !== pageSize) {
                  setPageSize(ps);
                  setOrderPage(1);
                } else {
                  setOrderPage(p);
                }
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
