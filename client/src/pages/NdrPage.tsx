import { useDeferredValue, useState } from "react";
import { Link } from "react-router-dom";
import { Modal, Dropdown, Pagination, Switch, Tooltip } from "antd";
import { toast } from "sonner";
import {
  PackageX,
  Search,
  RotateCcw,
  ArrowRightLeft,
  MapPin,
  Check,
  FileText,
  SlidersHorizontal,
  ChevronDown,
  MessageCircle,
} from "lucide-react";
import {
  DateRangeFilter,
  StatusChips,
  Skeleton,
  SkeletonBadge,
  SkeletonText,
} from "@/components/common";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useNdrOrders } from "@/queries/useOrders";
import { ordersApi } from "@/lib/ordersApi";
import {
  formatCourierDisplay,
  formatCurrency,
  formatDate,
  formatTime,
} from "@/lib/utils";
import "./ndr.css";

const tabs = [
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
type NdrOrder = Awaited<ReturnType<typeof ordersApi.listNdr>>["orders"][number];

const DEFAULT_PAGE_SIZE = 10;
const PAGE_SIZE_STORAGE_KEY = "demopanel.ndr.pageSize";
const PAGE_SIZE_VALUES = [10, 20, 50, 100];
// Pagination footer + page bottom padding sit below the scrolling table area
const TABLE_RESERVED_BELOW = 90;
// Always show at least 10 rows before the list starts scrolling internally
const TABLE_HEADER_HEIGHT = 56;
const TABLE_ROW_HEIGHT = 121;
const TABLE_MIN_VISIBLE_ROWS = 10;
const TABLE_MIN_HEIGHT = TABLE_HEADER_HEIGHT + TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS;
const SKELETON_ROW_COUNT = 6;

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
  } catch { /* preference just won't persist */ }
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

export function NdrPage() {
  const [page, setPage] = useState(1),
    [limit, setLimit] = useState(readStoredPageSize);
  const isMobile = useIsMobile();
  const { ref: tableAreaRef, height: tableMaxHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_RESERVED_BELOW,
    TABLE_MIN_HEIGHT,
  );
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all"),
    [courier, setCourier] = useState(""),
    [payment, setPayment] = useState("");
  const [sort, setSort] = useState("ndrAttemptedAt:desc");
  const [dates, setDates] = useState<[string, string]>(["", ""]);
  const [pending, setPending] = useState(false),
    [more, setMore] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState<{
    action: string;
    orders: NdrOrder[];
  } | null>(null);
  const [remarks, setRemarks] = useState(""),
    [address, setAddress] = useState(""),
    [phone, setPhone] = useState(""),
    [date, setDate] = useState("");
  const [busy, setBusy] = useState(false),
    [errors, setErrors] = useState<string[]>([]);
  const [sortField, sortOrder] = sort.split(":");
  const { data, isLoading, isFetching, isPlaceholderData, isError, refetch } = useNdrOrders({
    page,
    limit,
    search: useDeferredValue(search),
    category,
    courier,
    payment,
    dateFrom: dates[0],
    dateTo: dates[1],
    pending: String(pending),
    sortField,
    sortOrder,
  });
  // Shimmer on first load and on every page/filter/sort change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;
  const orders = data?.orders || [],
    total = data?.total || 0;
  const selectable = showSkeleton ? [] : orders.filter((order) => order.status === "ndr");
  const selectedOrders = selectable.filter((order) =>
    selected.includes(order._id),
  );
  const resetPage = () => {
    setPage(1);
    setSelected([]);
  };
  const openAction = (action: string, targets: NdrOrder[]) => {
    setDialog({ action, orders: targets });
    setRemarks("");
    setAddress("");
    setPhone("");
    setDate("");
    setErrors([]);
  };
  const submit = async () => {
    if (!dialog) return;
    setBusy(true);
    setErrors([]);
    const failures: string[] = [],
      failedOrders: NdrOrder[] = [];
    // Serial requests avoid flooding couriers and preserve per-shipment outcomes.
    for (const order of dialog.orders) {
      try {
        if (dialog.action === "note")
          await ordersApi.addNdrNote(order._id, remarks);
        else if (dialog.action === "delivered")
          await ordersApi.confirmNdrDelivery(order._id);
        else
          await ordersApi.takeNdrAction(order._id, {
            action:
              dialog.action === "rto"
                ? "rto"
                : dialog.action === "reschedule"
                  ? "reschedule"
                  : "reattempt",
            remarks,
            ...(date ? { rescheduledDate: date } : {}),
            ...(dialog.action === "address"
              ? {
                  updatedAddress: address,
                  ...(phone ? { updatedPhone: phone } : {}),
                }
              : {}),
          });
      } catch (error: any) {
        failures.push(
          `${order.orderId}: ${error.response?.data?.message || error.response?.data?.error || error.message}`,
        );
        failedOrders.push(order);
      }
    }
    setBusy(false);
    setSelected(failedOrders.map((order) => order._id));
    await refetch();
    if (failures.length) {
      toast.warning(`${dialog.orders.length - failures.length} succeeded, ${failures.length} failed`, {
        description: "Failed shipments remain selected for review or retry.",
      });
      setErrors(failures);
      setDialog({ ...dialog, orders: failedOrders });
    } else {
      toast.success(`${dialog.orders.length} NDR action${dialog.orders.length === 1 ? "" : "s"} completed`);
      setDialog(null);
    }
  };
  const valid =
    dialog?.action === "note"
      ? remarks.trim().length > 0
      : dialog?.action === "address"
        ? address.trim().length >= 5 &&
          (!phone || /^\d{10}$/.test(phone)) &&
          !!date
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
        <span className="ndr-total">{data?.counts?.all || 0} NDR</span>
      </header>
      <StatusChips
        ariaLabel="Filter NDR orders by failure reason"
        countNoun="NDR orders"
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
            {data?.couriers.map((value) => (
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
            allowAllTime
            height={34}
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
            className={`inline-flex shrink-0 items-center justify-center w-[34px] h-[34px] rounded-lg border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
              more
                ? "bg-primary/10 border-primary/40 text-primary"
                : "bg-background-elevated border-border-light text-muted hover:text-foreground hover:bg-surface-muted hover:border-primary/40"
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
        <button
          className="ndr-clear"
          disabled={!selected.length}
          onClick={() => setSelected([])}
        >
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
                    checked={
                      selectable.length > 0 &&
                      selectedOrders.length === selectable.length
                    }
                    ref={(el) => {
                      if (el)
                        el.indeterminate =
                          selectedOrders.length > 0 &&
                          selectedOrders.length < selectable.length;
                    }}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? selectable.map((order) => order._id)
                          : [],
                      )
                    }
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
                      <SkeletonBadge className="h-4 w-10 mt-2" />
                    </td>
                    <td>
                      <SkeletonText className="w-full" />
                      <SkeletonText className="w-2/3 mt-2" />
                    </td>
                    <td>
                      <SkeletonBadge className="h-5 w-24" />
                      <SkeletonText className="w-20 mt-2" />
                      <SkeletonText className="w-24 mt-2" />
                    </td>
                    <td>
                      <Skeleton className="h-3.5 w-24 rounded" />
                      <SkeletonText className="w-20 mt-2" />
                    </td>
                    <td>
                      <SkeletonText className="w-16" />
                      <SkeletonBadge className="h-5 w-24 mt-2" />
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
                orders.map((order) => (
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
                      <Link
                        className="ndr-order-link"
                        to={`/orders/${order._id}`}
                      >
                        {order.orderId}
                      </Link>
                      <small>{formatDate(order.createdAt)}</small>
                    </td>
                    <td>
                      {order.products?.map((product, index) => (
                        <div key={index}>
                          {product.name}
                          {product.quantity > 1 ? ` x ${product.quantity}` : ""}
                        </div>
                      )) || "-"}
                    </td>
                    <td>
                      <strong>{formatCurrency(order.orderAmount)}</strong>
                      <br />
                      <span
                        className={`ndr-badge ${order.paymentType === "cod" ? "orange" : "blue"}`}
                      >
                        {order.paymentType === "cod" ? "COD" : "Prepaid"}
                      </span>
                    </td>
                    <td>{order.ndrReason || "Not provided by courier"}</td>
                    <td>
                      <span className="ndr-badge rose">
                        {order.status === "ndr"
                          ? "UNDELIVERED"
                          : order.status.replace(/_/g, " ").toUpperCase()}
                      </span>
                      <small>
                        {order.ndrAttemptedAt
                          ? formatDate(order.ndrAttemptedAt)
                          : "-"}
                      </small>
                      <small>
                        {formatCourierDisplay(order.serviceProvider)}
                      </small>
                      <small>{order.awb}</small>
                    </td>
                    <td>
                      <strong>{order.deliveryAddress.contactName}</strong>
                      <small>
                        {order.deliveryAddress.phone}
                        <a
                          className="ndr-contact"
                          href={`https://wa.me/91${String(order.deliveryAddress.phone).replace(/\D/g, "").slice(-10)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Contact ${order.deliveryAddress.contactName}`}
                        >
                          <MessageCircle size={15} />
                        </a>
                      </small>
                    </td>
                    <td>
                      <small>
                        Attempts:{" "}
                        <strong>{order.ndrAttemptCount ?? "-"}</strong>
                      </small>
                      <span
                        className={`ndr-badge ${order.ndrPending ? "orange" : "green"}`}
                      >
                        {order.ndrPending
                          ? "Action required"
                          : "Action submitted"}
                      </span>
                    </td>
                    <td>
                      <small>
                        {order.ndrLastUpdate
                          ? formatDate(order.ndrLastUpdate)
                          : "-"}
                      </small>
                      <small>
                        {order.ndrLastUpdate
                          ? formatTime(order.ndrLastUpdate)
                          : ""}
                      </small>
                    </td>
                    <td>
                      <Dropdown
                        trigger={["click"]}
                        menu={{
                          items: [
                            ...actions,
                            { key: "reschedule", label: "Reschedule" },
                          ].map(({ key, label }) => ({
                            key,
                            label,
                            onClick: () => openAction(key, [order]),
                          })),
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
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
      {/* Pagination — same antd pager + themed styling as All Orders / RTO */}
      <footer className={`ndr-footer themed-table ${isMobile ? "ndr-footer--mobile" : ""}`}>
        <Pagination
          current={page}
          pageSize={limit}
          total={total}
          {...(isMobile
            ? { size: "small" as const, simple: true, showSizeChanger: false }
            : {
                showSizeChanger: true,
                pageSizeOptions: [10, 20, 50, 100],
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
        title={`${actions.find((action) => action.key === dialog?.action)?.label || "Reschedule"} (${dialog?.orders.length || 0})`}
        open={!!dialog}
        onCancel={() => {
          if (!busy) setDialog(null);
        }}
        closable={!busy}
        maskClosable={!busy}
        confirmLoading={busy}
        okText={errors.length ? "Retry failed" : "Confirm"}
        okButtonProps={{ disabled: !valid }}
        cancelButtonProps={{ disabled: busy }}
        onOk={submit}
      >
        <div className="ndr-dialog">
          {dialog?.action === "delivered" && (
            <p>
              Delivery must be confirmed by the courier. Unconfirmed shipments
              will remain unchanged.
            </p>
          )}
          {dialog?.action === "rto" && (
            <p>
              Return these shipments to origin? Applicable return charges may
              apply.
            </p>
          )}
          {["reattempt", "reschedule", "address"].includes(
            dialog?.action || "",
          ) && (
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
                <textarea
                  maxLength={500}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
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
          {dialog?.action === "note" &&
            dialog.orders.length === 1 &&
            dialog.orders[0].ndrNotes?.map((note, index) => (
              <p key={index}>
                {note.text}
                <small>{formatDate(note.createdAt)}</small>
              </p>
            ))}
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
