import { useState } from "react";
import { Link } from "react-router-dom";
import { Modal, Dropdown, Pagination, Switch, Tooltip, DatePicker, message } from "antd";
import dayjs from "dayjs";
import {
  PackageX,
  Search,
  RotateCcw,
  ArrowRightLeft,
  MessageCircle,
  MapPin,
  Check,
  FileText,
  ChevronDown,
  SlidersHorizontal,
} from "lucide-react";
import { Skeleton, SkeletonText } from "@/components/common/Skeleton";
import { useNdrOrders, useNdrAction } from "@/features/orders/queries";
import { formatCurrency, formatDate } from "@/lib/utils";
import { useDebounce } from "@/hooks/useDebounce";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { DEFAULT_PAGE_SIZE } from "@/lib/config";
import "./ndr.css";

const { RangePicker } = DatePicker;

const PAGE_SIZE_STORAGE_KEY = "demopanel.admin.ndr.pageSize";
const PAGE_SIZE_VALUES = [10, 20, 50, 100];
const TABLE_RESERVED_BELOW = 90;
const TABLE_HEADER_HEIGHT = 56;
const TABLE_ROW_HEIGHT = 121;
const TABLE_MIN_VISIBLE_ROWS = 10;
const TABLE_MIN_HEIGHT = TABLE_HEADER_HEIGHT + TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS;
const SKELETON_ROW_COUNT = 6;

// Failure reason tabs
const tabs: [string, string][] = [
  ["all", "All"],
  ["contact", "Customer Not Contactable"],
  ["unavailable", "Customer Not Available"],
  ["address", "Address Issue"],
  ["refused", "Refused"],
];

const actions = [
  { key: "reattempt", label: "Re-attempt", icon: RotateCcw },
  { key: "rto", label: "Initiate RTO", icon: ArrowRightLeft },
  { key: "address", label: "Update Address", icon: MapPin },
  { key: "delivered", label: "Mark as Delivered", icon: Check },
  { key: "note", label: "Add Note", icon: FileText },
];

function readStoredPageSize(): number {
  try {
    const stored = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
    return PAGE_SIZE_VALUES.includes(stored) ? stored : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

function storePageSize(size: number) {
  try {
    window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(size));
  } catch {
    /* preference just won't persist */
  }
}

function formatTime(value: string | number | Date) {
  return new Date(value).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatCourierDisplay(value?: string) {
  if (!value) return "-";
  return String(value)
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function indiaDate(offsetDays: number) {
  const date = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getAttempts(order: any): number | string {
  const direct =
    order.ndrAttemptCount ??
    order.ndrAttempts ??
    order.attemptCount ??
    order.deliveryAttempts ??
    order.attempts;
  if (direct !== undefined && direct !== null) return direct;
  if (Array.isArray(order.ndrHistory) && order.ndrHistory.length) return order.ndrHistory.length;
  if (order.ndrAttemptedAt || order.status === "ndr") return 1;
  return "-";
}

/* ---------- Local helper components ---------- */

function StatusChips({
  items,
  active,
  onChange,
  ariaLabel,
}: {
  items: { value: string; label: string; count: number }[];
  active: string;
  onChange: (value: string) => void;
  ariaLabel: string;
}) {
  return (
    <div className="flex flex-wrap gap-3.5 pt-2.5" role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const isActive = active === item.value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(item.value)}
            className={`relative inline-flex items-center h-[34px] px-4 rounded-full border text-xs font-medium whitespace-nowrap transition-colors ${
              isActive
                ? "bg-[var(--color-primary)] border-[var(--color-primary)] text-white"
                : "bg-[var(--color-bg-elevated)] border-[var(--color-border-light)] text-[var(--color-text)] hover:border-[var(--color-primary)]"
            }`}
          >
            {item.label}
            <span
              className={`absolute -top-2 -right-2 min-w-[22px] h-[22px] px-1.5 inline-flex items-center justify-center rounded-full text-xs font-bold text-white ${
                isActive ? "bg-[#1a1a14]" : "bg-[var(--color-primary)]"
              }`}
            >
              {item.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function DateRangeFilter({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const presets: Record<string, [string, string]> = {
    all: ["", ""],
    today: [indiaDate(0), indiaDate(0)],
    yesterday: [indiaDate(-1), indiaDate(-1)],
    "7d": [indiaDate(-6), indiaDate(0)],
    "30d": [indiaDate(-29), indiaDate(0)],
  };
  const current =
    Object.entries(presets).find(([, [f, t]]) => f === from && t === to)?.[0] ?? "custom";

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <RangePicker
        allowClear
        style={{ flex: 1, minWidth: 0 }}
        format="DD MMM YYYY"
        placeholder={["Start date", "End date"]}
        value={from && to ? [dayjs(from), dayjs(to)] : null}
        onChange={(v) =>
          onChange(v?.[0]?.format("YYYY-MM-DD") ?? "", v?.[1]?.format("YYYY-MM-DD") ?? "")
        }
      />
      <select
        aria-label="Date preset"
        value={current}
        onChange={(e) => {
          const v = presets[e.target.value];
          if (v) onChange(v[0], v[1]);
        }}
      >
        <option value="all">All time</option>
        <option value="today">Today</option>
        <option value="yesterday">Yesterday</option>
        <option value="7d">Last 7 days</option>
        <option value="30d">Last 30 days</option>
        {current === "custom" && (
          <option value="custom" disabled>
            Custom
          </option>
        )}
      </select>
    </div>
  );
}

export default function NdrPage() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(readStoredPageSize);
  const isMobile = useIsMobile();
  const { ref: tableAreaRef, height: tableMaxHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_RESERVED_BELOW,
    TABLE_MIN_HEIGHT,
  );

  // Filters
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search);
  const [category, setCategory] = useState("all");
  const [courier, setCourier] = useState("");
  const [payment, setPayment] = useState("");
  const [sort, setSort] = useState("ndrAttemptedAt:desc");
  const [dates, setDates] = useState<[string, string]>(["", ""]);
  const [pending, setPending] = useState(false);
  const [more, setMore] = useState(false);
  const [sortField, sortOrder] = sort.split(":");

  // Queries & Mutations
  const { data, isLoading, isPlaceholderData, isFetching, isError, refetch } = useNdrOrders({
    page,
    limit,
    search: debouncedSearch,
    category,
    courier,
    payment,
    dateFrom: dates[0],
    dateTo: dates[1],
    pending: String(pending),
    sortField,
    sortOrder,
  });
  const ndrAction = useNdrAction();

  const showSkeleton = isLoading || isPlaceholderData;
  const orders: any[] = data?.orders ?? [];
  const total = data?.total ?? 0;
  const courierOptions: string[] = data?.couriers ?? [];

  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState<{ action: string; orders: any[] } | null>(null);
  const [remarks, setRemarks] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const selectable = showSkeleton ? [] : orders.filter((o) => o.status === "ndr");
  const selectedOrders = selectable.filter((o) => selected.includes(o._id));

  const resetPage = () => {
    setPage(1);
    setSelected([]);
  };

  const openAction = (action: string, targets: any[]) => {
    setDialog({ action, orders: targets });
    setRemarks("");
    setAddress("");
    setPhone("");
    setDate("");
    setErrors([]);
  };

  const buildPayload = (action: string) => {
    const parts: string[] = [];
    if (date && ["reattempt", "reschedule", "address"].includes(action)) parts.push(`Date: ${date}`);
    if (action === "address") {
      parts.push(`Updated address: ${address.trim()}`);
      if (phone) parts.push(`Updated phone: ${phone}`);
    }
    if (action === "delivered") parts.push("Marked as delivered");
    if (action === "note") parts.push(`Note: ${remarks.trim()}`);
    else if (remarks.trim()) parts.push(remarks.trim());

    const apiAction: "reattempt" | "rto" | "reschedule" =
      action === "rto" ? "rto" : action === "reschedule" ? "reschedule" : "reattempt";
    return { action: apiAction, remarks: parts.join(" | ") };
  };

  const submit = async () => {
    if (!dialog) return;
    setBusy(true);
    setErrors([]);
    const failures: string[] = [];
    const failedOrders: any[] = [];
    const { action, remarks: finalRemarks } = buildPayload(dialog.action);

    for (const order of dialog.orders) {
      try {
        await ndrAction.mutateAsync({ id: order._id, action, remarks: finalRemarks });
      } catch (error: any) {
        failures.push(
          `${(order as any).orderId || order._id}: ${error?.response?.data?.message || error?.response?.data?.error || error?.message || "Failed"}`,
        );
        failedOrders.push(order);
      }
    }

    setBusy(false);
    setSelected(failedOrders.map((o) => o._id));
    await refetch();

    if (failures.length) {
      message.warning(`${dialog.orders.length - failures.length} succeeded, ${failures.length} failed`);
      setErrors(failures);
      setDialog({ ...dialog, orders: failedOrders });
    } else {
      message.success(`${dialog.orders.length} NDR action${dialog.orders.length === 1 ? "" : "s"} completed`);
      setDialog(null);
    }
  };

  const valid =
    dialog?.action === "note"
      ? remarks.trim().length > 0
      : dialog?.action === "address"
        ? address.trim().length >= 5 && (!phone || /^\d{10}$/.test(phone)) && !!date
        : ["reattempt", "reschedule"].includes(dialog?.action || "")
          ? !!date
          : true;

  return (
    <div className="ndr-page">
      <header className="ndr-header">
        <div>
          <h1>
            <span className="ndr-icon">
              <PackageX size={22} />
            </span>
            NDR
          </h1>
          <p>Non-delivery reports - take action on failed deliveries</p>
        </div>
        <span className="ndr-total">{data?.counts?.all ?? total} NDR</span>
      </header>

      <StatusChips
        ariaLabel="Filter NDR orders by failure reason"
        active={category}
        onChange={(key) => {
          setCategory(key);
          resetPage();
        }}
        items={tabs.map(([key, label]) => ({
          value: key,
          label,
          count: data?.counts?.[key] ?? 0,
        }))}
      />

      <section className="ndr-filters" aria-label="NDR filters">
        <label className="ndr-search">
          <Search size={15} />
          <input
            aria-label="Search NDR orders"
            placeholder="Order ID, AWB, Customer..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              resetPage();
            }}
          />
        </label>

        <label>
          Courier
          <select
            value={courier}
            onChange={(e) => {
              setCourier(e.target.value);
              resetPage();
            }}
          >
            <option value="">All Couriers</option>
            {courierOptions.map((value) => (
              <option key={value} value={value}>
                {formatCourierDisplay(value)}
              </option>
            ))}
          </select>
        </label>

        <label>
          Payment
          <select
            value={payment}
            onChange={(e) => {
              setPayment(e.target.value);
              resetPage();
            }}
          >
            <option value="">All Payments</option>
            <option value="cod">COD</option>
            <option value="prepaid">Prepaid</option>
          </select>
        </label>

        <label>
          Sort
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              resetPage();
            }}
          >
            <option value="ndrAttemptedAt:desc">Latest first</option>
            <option value="ndrAttemptedAt:asc">Oldest first</option>
            <option value="orderAmount:desc">Amount: High to low</option>
            <option value="orderAmount:asc">Amount: Low to high</option>
            <option value="ndrAttemptCount:desc">Most attempts</option>
          </select>
        </label>

        <div className="ndr-date">
          Date range
          <DateRangeFilter
            from={dates[0]}
            to={dates[1]}
            onChange={(from, to) => {
              setDates([from, to]);
              resetPage();
            }}
          />
        </div>

        <Tooltip title={more ? "Less filters" : "More filters"}>
          <button
            type="button"
            aria-label={more ? "Less filters" : "More filters"}
            aria-expanded={more}
            onClick={() => setMore(!more)}
            className={`inline-flex shrink-0 items-center justify-center w-[34px] h-[34px] rounded-lg border transition-colors focus:outline-none ${more
                ? "bg-[color-mix(in_srgb,var(--color-primary)_10%,var(--color-bg-elevated))] border-[var(--color-primary)] text-[var(--color-primary)]"
                : "bg-[var(--color-bg-elevated)] border-[var(--color-border-light)] text-[var(--color-text-secondary)] hover:border-[var(--color-primary)]"
              }`}
          >
            <SlidersHorizontal size={16} />
          </button>
        </Tooltip>
      </section>

      {more && (
        <div className="ndr-extra">
          <label className="ndr-reason">
            Failure reason
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                resetPage();
              }}
            >
              {tabs.map(([key, label]) => (
                <option key={key} value={key}>
                  {key === "all" ? "All reasons" : label}
                </option>
              ))}
            </select>
          </label>
          <label className="ndr-pending">
            Only pending action
            <Switch
              size="small"
              checked={pending}
              onChange={(value) => {
                setPending(value);
                resetPage();
              }}
            />
          </label>
        </div>
      )}

      <div className="ndr-selection">
        <strong>{selectedOrders.length} selected</strong>
        {actions.map(({ key, label, icon: Icon }) => (
          <button
            className="ndr-button"
            key={key}
            disabled={!selectedOrders.length}
            onClick={() => openAction(key, selectedOrders)}
          >
            <Icon size={13} />
            {label}
          </button>
        ))}
        <button className="ndr-clear" disabled={!selected.length} onClick={() => setSelected([])}>
          Clear selection
        </button>
      </div>

      {isError ? (
        <div role="alert" className="ndr-empty">
          Unable to load NDR orders.
          <button className="ndr-button" onClick={() => refetch()}>
            Retry
          </button>
        </div>
      ) : (
        <div
          ref={tableAreaRef}
          className="ndr-table-wrap"
          style={{ maxHeight: tableMaxHeight }}
          aria-busy={isFetching}
        >
          <table className="ndr-table">
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Select all NDR orders on this page"
                    disabled={showSkeleton}
                    checked={selectable.length > 0 && selectedOrders.length === selectable.length}
                    ref={(el) => {
                      if (el)
                        el.indeterminate =
                          selectedOrders.length > 0 && selectedOrders.length < selectable.length;
                    }}
                    onChange={(e) => setSelected(e.target.checked ? selectable.map((o) => o._id) : [])}
                  />
                </th>
                {[
                  "Order ID",
                  "Product",
                  "Payment",
                  "Failure Reason",
                  "Status",
                  "Customer",
                  "Attempts",
                  "Last Update",
                  "Actions",
                ].map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {showSkeleton ? (
                Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => (
                  <tr key={`skeleton-${i}`} aria-hidden="true">
                    <td><Skeleton className="h-4 w-4 rounded" /></td>
                    <td>
                      <Skeleton className="h-3.5 w-32 rounded" />
                      <SkeletonText className="w-20 mt-2" />
                    </td>
                    <td>
                      <SkeletonText className="w-full" />
                      <SkeletonText className="w-3/4 mt-2" />
                    </td>
                    <td>
                      <Skeleton className="h-3.5 w-14 rounded" />
                      <Skeleton className="h-4 w-10 rounded mt-2" />
                    </td>
                    <td>
                      <SkeletonText className="w-full" />
                      <SkeletonText className="w-2/3 mt-2" />
                    </td>
                    <td>
                      <Skeleton className="h-5 w-24 rounded" />
                      <SkeletonText className="w-20 mt-2" />
                      <SkeletonText className="w-24 mt-2" />
                    </td>
                    <td>
                      <Skeleton className="h-3.5 w-24 rounded" />
                      <SkeletonText className="w-20 mt-2" />
                    </td>
                    <td>
                      <SkeletonText className="w-16" />
                      <Skeleton className="h-5 w-24 rounded mt-2" />
                    </td>
                    <td>
                      <SkeletonText className="w-20" />
                      <SkeletonText className="w-14 mt-2" />
                    </td>
                    <td><Skeleton className="h-8 w-24 rounded-md" /></td>
                  </tr>
                ))
              ) : !orders.length ? (
                <tr>
                  <td colSpan={10} className="ndr-empty">
                    No NDR orders match these filters.
                  </td>
                </tr>
              ) : (
                orders.map((order) => {
                  const phoneNo = order.deliveryAddress?.phone;
                  const lastUpdate =
                    order.ndrLastUpdate ||
                    order.ndrUpdatedAt ||
                    order.ndrAttemptedAt ||
                    order.updatedAt;
                  return (
                    <tr key={order._id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${order.orderId}`}
                          disabled={order.status !== "ndr"}
                          checked={selected.includes(order._id)}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [...selected, order._id]
                                : selected.filter((id) => id !== order._id),
                            )
                          }
                        />
                      </td>
                      <td>
                        <Link className="ndr-order-link" to={`/orders/${order._id}`}>
                          {order.orderId}
                        </Link>
                        <small>{order.createdAt ? formatDate(order.createdAt) : "-"}</small>
                      </td>
                      <td>
                        {order.products?.length
                          ? order.products.map((product: any, index: number) => (
                            <div key={index}>
                              {product.name}
                              {product.quantity > 1 ? ` x ${product.quantity}` : ""}
                            </div>
                          ))
                          : "-"}
                      </td>
                      <td>
                        <strong>{formatCurrency(order.orderAmount)}</strong>
                        <br />
                        <span className={`ndr-badge ${order.paymentType === "cod" ? "orange" : "blue"}`}>
                          {order.paymentType === "cod" ? "COD" : "Prepaid"}
                        </span>
                      </td>
                      <td>{order.ndrReason || "Not provided by courier"}</td>
                      <td>
                        <span className="ndr-badge rose">
                          {order.status === "ndr"
                            ? "UNDELIVERED"
                            : String(order.status || "").replace(/_/g, " ").toUpperCase()}
                        </span>
                        <small>{order.ndrAttemptedAt ? formatDate(order.ndrAttemptedAt) : "-"}</small>
                        <small>{formatCourierDisplay(order.serviceProvider)}</small>
                        <small>{order.awb || "-"}</small>
                      </td>
                      <td>
                        <strong>{order.deliveryAddress?.contactName || "-"}</strong>
                        <small>
                          {phoneNo || "-"}
                          {phoneNo && (
                            <a
                              className="ndr-contact"
                              href={`https://wa.me/91${String(phoneNo).replace(/\D/g, "").slice(-10)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Contact ${order.deliveryAddress?.contactName}`}
                            >
                              <MessageCircle size={15} />
                            </a>
                          )}
                        </small>
                      </td>
                      <td>
                        <small>
                          Attempts: <strong>{getAttempts(order)}</strong>
                        </small>
                        <span className={`ndr-badge ${order.ndrPending ? "orange" : "green"}`}>
                          {order.ndrPending ? "Action required" : "Action submitted"}
                        </span>
                      </td>
                      <td>
                        <small>{lastUpdate ? formatDate(lastUpdate) : "-"}</small>
                        <small>{lastUpdate ? formatTime(lastUpdate) : ""}</small>
                      </td>
                      <td>
                        <Dropdown
                          trigger={["click"]}
                          menu={{
                            items: [...actions, { key: "reschedule", label: "Reschedule", icon: RotateCcw }].map(
                              ({ key, label }) => ({
                                key,
                                label,
                                onClick: () => openAction(key, [order]),
                              })
                            ),
                          }}
                        >
                          <button
                            disabled={order.status !== "ndr"}
                            className="ndr-button ndr-row-action"
                          >
                            Re-attempt
                            <ChevronDown size={13} />
                          </button>
                        </Dropdown>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      <footer className={`ndr-footer themed-table ${isMobile ? "ndr-footer--mobile" : ""}`}>
        <Pagination
          current={page}
          pageSize={limit}
          total={total}
          {...(isMobile
            ? { size: "small" as const, simple: true, showSizeChanger: false }
            : {
              showSizeChanger: true,
              pageSizeOptions: PAGE_SIZE_VALUES,
              showTotal: (t: number, range: [number, number]) => `${range[0]}–${range[1]} of ${t}`,
            })}
          onChange={(value, size) => {
            setPage(size !== limit ? 1 : value);
            if (size !== limit) storePageSize(size);
            setLimit(size);
            setSelected([]);
          }}
        />
      </footer>

      <Modal
        title={`${[...actions, { key: "reschedule", label: "Reschedule" }].find((a) => a.key === dialog?.action)?.label || "Reschedule"} (${dialog?.orders.length || 0})`}
        open={!!dialog}
        onCancel={() => {
          if (!busy) setDialog(null);
        }}
        closable={!busy}
        maskClosable={!busy}
        confirmLoading={busy}
        okText={errors.length ? "Retry failed" : "Confirm"}
        okButtonProps={{ disabled: !valid, danger: dialog?.action === "rto" }}
        cancelButtonProps={{ disabled: busy }}
        onOk={submit}
      >
        <div className="ndr-dialog">
          {dialog?.action === "delivered" && (
            <p>Delivery must be confirmed by the courier. Unconfirmed shipments will remain unchanged.</p>
          )}
          {dialog?.action === "rto" && (
            <p>Return these shipments to origin? RTO charges will be debited from the merchant's wallet.</p>
          )}
          {["reattempt", "reschedule", "address"].includes(dialog?.action || "") && (
            <label>
              Re-attempt date
              <input
                type="date"
                required
                value={date}
                min={indiaDate(1)}
                max={indiaDate(7)}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          )}
          {dialog?.action === "address" && (
            <>
              <label>
                Updated address
                <textarea maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)} />
              </label>
              <label>
                Phone number (optional)
                <input
                  inputMode="numeric"
                  maxLength={10}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </label>
            </>
          )}
          {dialog?.action !== "delivered" && (
            <label>
              {dialog?.action === "note" ? "Note" : "Remarks (optional)"}
              <textarea
                rows={3}
                maxLength={1000}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
              />
            </label>
          )}
          {errors.length > 0 && (
            <div role="alert" className="ndr-errors">
              {errors.map((error) => (
                <p key={error}>{error}</p>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}