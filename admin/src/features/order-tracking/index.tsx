import { useState } from "react";
import { Button, Input, Segmented, Tag, Timeline, Empty } from "antd";
import {
  Search,
  Package,
  Truck,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RotateCcw,
  XCircle,
  MapPin,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { Skeleton, SkeletonBadge, SkeletonText } from "@/components/common/Skeleton";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { useTrackingSearch, useOrderTracking } from "./queries";
import { formatCourierDisplay, formatCurrency, formatDate, formatDateTime, formatKeyword } from "@/lib/utils";
import type { OrderListItem, TrackingEvent } from "../orders/types";
import { Link } from "react-router-dom";

type SearchMode = "orderId" | "awb" | "email" | "phone";

// Page bottom padding below the scrolling results / timeline areas
const LIST_RESERVED_BELOW = 32;
const LIST_MIN_HEIGHT = 360;
const RESULT_SKELETON_COUNT = 4;
const TIMELINE_SKELETON_COUNT = 5;

const searchPlaceholders: Record<SearchMode, string> = {
  orderId: "Enter Order ID",
  awb: "Enter AWB Number",
  email: "Enter Email Address",
  phone: "Enter Phone Number",
};

export default function OrderTrackingPage() {
  const [mode, setMode] = useState<SearchMode>("orderId");
  const [query, setQuery] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const searchMutation = useTrackingSearch();
  const trackingQuery = useOrderTracking(selectedOrderId);

  const selectedOrder = searchMutation.data?.orders.find(
    (o) => o._id === selectedOrderId,
  );

  function handleSearch() {
    if (!query.trim()) return;
    setSelectedOrderId(null);
    searchMutation.mutate({ search: query.trim(), limit: 10 });
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Search}
        title="Order Tracking"
        subtitle="Track any shipment by Order ID, AWB number, email, or phone"
      />

      {/* Search form */}
      <div className="bg-background-elevated border border-border-light rounded-xl p-5">
        <div className="mb-4">
          <Segmented
            value={mode}
            onChange={(v) => {
              setMode(v as SearchMode);
              setQuery("");
              searchMutation.reset();
              setSelectedOrderId(null);
            }}
            options={[
              { label: "Order ID", value: "orderId" },
              { label: "AWB", value: "awb" },
              { label: "Email", value: "email" },
              { label: "Phone", value: "phone" },
            ]}
          />
        </div>
        <div className="flex gap-3">
          <Input
            size="large"
            prefix={<Search className="w-4 h-4 text-muted" />}
            placeholder={searchPlaceholders[mode]}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onPressEnter={handleSearch}
            className="max-w-lg"
          />
          <Button
            type="primary"
            size="large"
            loading={searchMutation.isPending}
            disabled={!query.trim()}
            onClick={handleSearch}
          >
            Track
          </Button>
        </div>
      </div>

      {/* Loading — shimmer result cards */}
      {searchMutation.isPending && (
        <div aria-busy="true" aria-label="Searching orders">
          <SkeletonText className="w-28 mb-3" />
          <div className="grid gap-3">
            {Array.from({ length: RESULT_SKELETON_COUNT }, (_, i) => <OrderResultSkeleton key={i} />)}
          </div>
        </div>
      )}

      {/* No results */}
      {searchMutation.data && searchMutation.data.orders.length === 0 && (
        <div className="bg-background-elevated border border-border-light rounded-xl p-8">
          <Empty description="No orders found. Try a different search term." />
        </div>
      )}

      {/* Results list */}
      {searchMutation.data && searchMutation.data.orders.length > 0 && !selectedOrderId && (
        <div>
          <p className="text-sm text-muted mb-3">
            Found {searchMutation.data.orders.length} order{searchMutation.data.orders.length > 1 ? "s" : ""}
          </p>
          <OrderResultsList orders={searchMutation.data.orders} onSelect={setSelectedOrderId} />
        </div>
      )}

      {/* Tracking detail */}
      {selectedOrder && (
        <div>
          <Button
            type="link"
            className="!px-0 mb-4"
            onClick={() => setSelectedOrderId(null)}
          >
            &larr; Back to results
          </Button>
          <TrackingDetail
            order={selectedOrder}
            events={trackingQuery.data ?? []}
            isLoading={trackingQuery.isLoading}
          />
        </div>
      )}
    </div>
  );
}

// Own component so the available-height measurement runs when results first mount
function OrderResultsList({
  orders,
  onSelect,
}: {
  orders: OrderListItem[];
  onSelect: (id: string) => void;
}) {
  const isMobile = useIsMobile();
  const { ref, height } = useAvailableHeight<HTMLDivElement>(LIST_RESERVED_BELOW, LIST_MIN_HEIGHT);

  return (
    // Results scroll in their own area on desktop; mobile uses page scroll
    <div
      ref={ref}
      className="themed-scroll grid gap-3 content-start md:overflow-y-auto md:pr-1 overscroll-contain"
      style={isMobile ? undefined : { maxHeight: height }}
    >
      {orders.map((order) => (
        <OrderResult key={order._id} order={order} onSelect={() => onSelect(order._id)} />
      ))}
    </div>
  );
}

function OrderResultSkeleton() {
  return (
    <div className="bg-background-elevated border border-border-light rounded-xl p-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Skeleton className="h-4 w-36 rounded" />
            <SkeletonBadge className="h-5 w-20" />
          </div>
          <div className="flex flex-wrap gap-3">
            <SkeletonText className="w-32" />
            <SkeletonText className="w-28" />
            <SkeletonText className="w-36" />
          </div>
        </div>
        <SkeletonText className="w-20" />
      </div>
    </div>
  );
}

function TimelineSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading tracking events">
      {Array.from({ length: TIMELINE_SKELETON_COUNT }, (_, i) => (
        <div key={i} className="flex gap-3">
          <div className="flex flex-col items-center">
            <Skeleton className="w-4 h-4 !rounded-full shrink-0" />
            {i < TIMELINE_SKELETON_COUNT - 1 && <div className="w-px flex-1 mt-1 bg-border-light" />}
          </div>
          <div className="flex-1 space-y-1.5 pb-1">
            <div className="flex items-center gap-2">
              <Skeleton className="h-3.5 w-28 rounded" />
              <SkeletonText className="w-32" />
              <SkeletonBadge className="h-4 w-12" />
            </div>
            <SkeletonText className="w-3/4" />
            <SkeletonText className="w-40 h-2.5" />
          </div>
        </div>
      ))}
    </div>
  );
}

function OrderResult({
  order,
  onSelect,
}: {
  order: OrderListItem;
  onSelect: () => void;
}) {
  return (
    <button
      onClick={onSelect}
      className="w-full text-left bg-background-elevated border border-border-light rounded-xl p-4 hover:border-primary/40 transition-colors cursor-pointer"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="font-semibold text-foreground text-sm">{order.orderId}</span>
            <StatusTag status={order.status} />
          </div>
          <div className="text-xs text-muted flex flex-wrap gap-3">
            <span>AWB: <strong className="text-foreground">{order.awb || "—"}</strong></span>
            <span>Courier: <strong className="text-foreground">{formatCourierDisplay(order.serviceProvider)}</strong></span>
            <span>{order.deliveryAddress.contactName} &middot; {order.deliveryAddress.city}</span>
            {order.userId?.businessName && (
              <span>Seller: <strong className="text-foreground">{order.userId.businessName}</strong></span>
            )}
          </div>
        </div>
        <div className="text-xs text-muted">{formatDate(order.createdAt)}</div>
      </div>
    </button>
  );
}

function TrackingDetail({
  order,
  events,
  isLoading,
}: {
  order: OrderListItem;
  events: TrackingEvent[];
  isLoading: boolean;
}) {
  const isMobile = useIsMobile();
  const { ref: timelineRef, height: timelineHeight } = useAvailableHeight<HTMLDivElement>(
    LIST_RESERVED_BELOW + 20, // + card bottom padding
    LIST_MIN_HEIGHT,
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {/* Order summary */}
      <div className="bg-background-elevated border border-border-light rounded-xl p-5">
        <h3 className="font-semibold text-foreground text-sm mb-4">Order Details</h3>
        <div className="space-y-2.5 text-sm">
          <Row label="Order ID" value={order.orderId} />
          <Row label="AWB" value={order.awb || "—"} />
          <Row label="Status" value={<StatusTag status={order.status} />} />
          <Row label="Courier" value={formatCourierDisplay(order.serviceProvider)} />
          <Row label="Payment" value={<Tag>{order.paymentType.toUpperCase()}</Tag>} />
          <Row label="Weight" value={`${order.weight}g`} />
          <Row label="Total Charge" value={formatCurrency(order.rate.totalCharge)} />
          {order.userId?.businessName && (
            <Row label="Seller" value={order.userId.businessName} />
          )}

          <div className="border-t border-border-light pt-2.5 mt-2.5">
            <p className="text-muted text-xs mb-1">Delivery Address</p>
            <p className="text-foreground text-xs leading-relaxed">
              {order.deliveryAddress.contactName}<br />
              {order.deliveryAddress.addressLine1}<br />
              {order.deliveryAddress.addressLine2 && <>{order.deliveryAddress.addressLine2}<br /></>}
              {order.deliveryAddress.city}, {order.deliveryAddress.state} - {order.deliveryAddress.pincode}
            </p>
          </div>

          <Link
            to={`/orders/${order._id}`}
            className="inline-block mt-2 text-primary text-xs hover:underline"
          >
            View full order &rarr;
          </Link>
        </div>
      </div>

      {/* Timeline */}
      <div className="lg:col-span-2 bg-background-elevated border border-border-light rounded-xl p-5">
        <h3 className="font-semibold text-foreground text-sm mb-4">Tracking Timeline</h3>

        {/* Long timelines scroll inside the card on desktop; mobile uses page scroll */}
        <div
          ref={timelineRef}
          className="themed-scroll md:overflow-y-auto md:pr-2 pt-1 overscroll-contain"
          style={isMobile ? undefined : { maxHeight: timelineHeight }}
        >
        {isLoading ? (
          <TimelineSkeleton />
        ) : events.length === 0 ? (
          <Empty description="No tracking events yet." />
        ) : (
          <Timeline
            items={events.map((event) => ({
              color: getEventColor(event.statusCode),
              dot: getEventDot(event.statusCode),
              children: (
                <div className="pb-1">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="font-medium text-foreground text-sm">
                      {formatKeyword(event.statusCode)}
                    </span>
                    <span className="text-xs text-muted">
                      {event.eventTimestamp ? formatDateTime(event.eventTimestamp) : formatDate(event.createdAt)}
                    </span>
                    <Tag className="!text-xs !m-0">{event.source}</Tag>
                  </div>
                  {event.statusText && <p className="text-xs text-muted">{event.statusText}</p>}
                  {event.location && (
                    <p className="text-xs text-muted mt-0.5">
                      <MapPin className="inline w-3 h-3 mr-0.5" />{event.location}
                    </p>
                  )}
                  {event.remarks && <p className="text-xs text-muted italic mt-0.5">{event.remarks}</p>}
                </div>
              ),
            }))}
          />
        )}
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between items-center">
      <span className="text-muted text-xs">{label}</span>
      <span className="font-medium text-foreground text-xs">{value}</span>
    </div>
  );
}

const statusColors: Record<string, string> = {
  created: "default",
  processing: "processing",
  booked: "blue",
  pickup_initiated: "cyan",
  shipped: "blue",
  in_transit: "blue",
  out_for_delivery: "orange",
  delivered: "green",
  ndr: "red",
  rto_initiated: "volcano",
  rto_in_transit: "volcano",
  rto_delivered: "purple",
  cancelled: "default",
  lost: "red",
};

function StatusTag({ status }: { status: string }) {
  return <Tag color={statusColors[status] ?? "default"} className="!text-xs">{formatKeyword(status)}</Tag>;
}

function getEventColor(statusCode: string): string {
  if (statusCode === "delivered") return "green";
  if (statusCode.includes("rto") || statusCode === "ndr" || statusCode === "lost") return "red";
  if (statusCode === "cancelled") return "gray";
  return "blue";
}

function getEventDot(statusCode: string): React.ReactNode {
  const size = "w-4 h-4";
  switch (statusCode) {
    case "delivered": return <CheckCircle2 className={`${size} text-green-500`} />;
    case "in_transit":
    case "shipped": return <Truck className={`${size} text-blue-500`} />;
    case "out_for_delivery": return <Package className={`${size} text-orange-500`} />;
    case "ndr": return <AlertTriangle className={`${size} text-red-500`} />;
    case "rto_initiated":
    case "rto_in_transit":
    case "rto_delivered": return <RotateCcw className={`${size} text-red-500`} />;
    case "cancelled": return <XCircle className={`${size} text-gray-400`} />;
    default: return <Clock className={`${size} text-blue-500`} />;
  }
}
