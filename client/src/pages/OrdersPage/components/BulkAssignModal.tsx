import { useState, useEffect, useMemo, useCallback } from "react";
import { Modal, Select, Tag, Tooltip, Button } from "antd";
import {
  Truck,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Sparkles,
  MapPin,
  Package,
} from "lucide-react";
import type { Order } from "@/lib/ordersTypes";
import type { PickupAddress } from "@/pages/settings/pickup-addresses/types";
import { ratesApi, type AvailableCourier } from "@/lib/ratesApi";
import { useBulkRebookPendingOrders } from "@/queries/useOrders";
import { formatCurrency, formatKeyword } from "@/lib/utils";
import ResponsiveTable from "@/components/common/ResponsiveTable";
import { toast } from "sonner";

interface BulkAssignModalProps {
  open: boolean;
  orders: Order[];
  pickupAddresses: PickupAddress[];
  onClose: () => void;
  onSuccess?: (bookedOrderIds: string[]) => void;
}

interface OrderAssignmentRow {
  orderId: string;
  order: Order;
  pickup?: PickupAddress;
  status: "loading" | "ready" | "unserviceable" | "error";
  availableCouriers: AvailableCourier[];
  selectedCourierId?: string;
  selectedCourier?: AvailableCourier;
  existingCourierName: string;
  isExistingMatch: boolean;
  error?: string;
  included: boolean;
}

export default function BulkAssignModal({
  open,
  orders,
  pickupAddresses,
  onClose,
  onSuccess,
}: BulkAssignModalProps) {
  const bulkRebook = useBulkRebookPendingOrders();
  const [rows, setRows] = useState<OrderAssignmentRow[]>([]);
  const [isFetchingRates, setIsFetchingRates] = useState(false);
  const [submitResults, setSubmitResults] = useState<{
    total: number;
    successCount: number;
    failedCount: number;
    results: Array<{
      orderId: string;
      clientOrderId?: string;
      success: boolean;
      order?: Order;
      error?: string;
    }>;
  } | null>(null);

  // Match existing courier in available list
  const findMatchingCourier = useCallback(
    (order: Order, list: AvailableCourier[]): AvailableCourier | undefined => {
      if (!list.length) return undefined;
      const targetProvider = (order.serviceProvider || "").trim().toLowerCase();
      const targetCourierId = order.courierId;

      return (
        (targetCourierId ? list.find((c) => c.courierId === targetCourierId) : undefined) ??
        (targetProvider ? list.find((c) => c.serviceProvider?.toLowerCase() === targetProvider) : undefined) ??
        (targetProvider ? list.find((c) => c.name?.toLowerCase().includes(targetProvider)) : undefined) ??
        list[0]
      );
    },
    [],
  );

  // Fetch rates for all orders with concurrency limit
  const fetchAllRates = useCallback(
    async (orderList: Order[]) => {
      if (!orderList.length) return;
      setIsFetchingRates(true);

      // Initialize rows with loading status
      const initialRows: OrderAssignmentRow[] = orderList.map((order) => {
        const pickup = pickupAddresses.find((p) => p.id === order.pickupAddressId);
        return {
          orderId: order._id,
          order,
          pickup,
          status: pickup ? "loading" : "error",
          availableCouriers: [],
          selectedCourierId: undefined,
          selectedCourier: undefined,
          existingCourierName: formatKeyword(order.serviceProvider || "Courier"),
          isExistingMatch: false,
          error: pickup ? undefined : "Pickup address not found",
          included: Boolean(pickup),
        };
      });
      setRows(initialRows);

      const CONCURRENCY = 6;
      const updatedRows = [...initialRows];

      async function processOrder(index: number) {
        const current = updatedRows[index];
        if (!current.pickup) return;

        try {
          const list = await ratesApi.getAvailableCouriers({
            origin: current.pickup.pincode,
            destination: current.order.deliveryAddress.pincode,
            weight: current.order.weight,
            length: current.order.length,
            breadth: current.order.breadth,
            height: current.order.height,
            paymentType: current.order.paymentType,
            orderAmount: current.order.orderAmount,
            orderType: current.order.orderType,
            shipmentFlow: current.order.shipmentFlow,
          });

          if (!list || !list.length) {
            updatedRows[index] = {
              ...current,
              status: "unserviceable",
              availableCouriers: [],
              error: "No serviceable courier for this route",
              included: false,
            };
            return;
          }

          const matched = findMatchingCourier(current.order, list);
          const isMatch = Boolean(
            matched &&
              ((current.order.courierId && matched.courierId === current.order.courierId) ||
                (current.order.serviceProvider &&
                  (matched.serviceProvider?.toLowerCase() === current.order.serviceProvider.toLowerCase() ||
                    matched.name?.toLowerCase().includes(current.order.serviceProvider.toLowerCase())))),
          );

          updatedRows[index] = {
            ...current,
            status: "ready",
            availableCouriers: list,
            selectedCourierId: matched?.courierId,
            selectedCourier: matched,
            isExistingMatch: isMatch,
            included: true,
          };
        } catch (err) {
          updatedRows[index] = {
            ...current,
            status: "error",
            availableCouriers: [],
            error: (err as Error).message || "Rate fetch failed",
            included: false,
          };
        }
      }

      let cursor = 0;
      const workers = Array.from({ length: Math.min(CONCURRENCY, orderList.length) }, async () => {
        while (true) {
          const idx = cursor++;
          if (idx >= orderList.length) break;
          await processOrder(idx);
          setRows([...updatedRows]);
        }
      });

      await Promise.all(workers);
      setRows([...updatedRows]);
      setIsFetchingRates(false);
    },
    [pickupAddresses, findMatchingCourier],
  );

  // Trigger rate fetch when modal opens
  useEffect(() => {
    if (open && orders.length > 0) {
      setSubmitResults(null);
      fetchAllRates(orders);
    } else {
      setRows([]);
      setSubmitResults(null);
    }
  }, [open, orders, fetchAllRates]);

  // Bulk strategy: Keep existing couriers
  const handleApplyExistingCouriers = () => {
    setRows((prev) =>
      prev.map((r) => {
        if (!r.availableCouriers.length) return r;
        const matched = findMatchingCourier(r.order, r.availableCouriers);
        const isMatch = Boolean(
          matched &&
            ((r.order.courierId && matched.courierId === r.order.courierId) ||
              (r.order.serviceProvider &&
                (matched.serviceProvider?.toLowerCase() === r.order.serviceProvider.toLowerCase() ||
                  matched.name?.toLowerCase().includes(r.order.serviceProvider.toLowerCase())))),
        );
        return {
          ...r,
          selectedCourierId: matched?.courierId,
          selectedCourier: matched,
          isExistingMatch: isMatch,
        };
      }),
    );
    toast.info("Applied existing couriers where serviceable");
  };

  // Bulk strategy: Cheapest courier
  const handleApplyCheapest = () => {
    setRows((prev) =>
      prev.map((r) => {
        if (!r.availableCouriers.length) return r;
        const sorted = [...r.availableCouriers].sort(
          (a, b) => a.rate.totalCharge - b.rate.totalCharge,
        );
        const cheapest = sorted[0];
        return {
          ...r,
          selectedCourierId: cheapest?.courierId,
          selectedCourier: cheapest,
          isExistingMatch:
            Boolean(cheapest?.serviceProvider && cheapest.serviceProvider.toLowerCase() === (r.order.serviceProvider || "").toLowerCase()),
        };
      }),
    );
    toast.success("Selected lowest price courier for all orders");
  };

  // Bulk strategy: Select specific provider for all (e.g. Delhivery, Ekart)
  const allProviders = useMemo(() => {
    const providers = new Set<string>();
    rows.forEach((r) => {
      r.availableCouriers.forEach((c) => {
        if (c.serviceProvider) providers.add(c.serviceProvider);
      });
    });
    return Array.from(providers);
  }, [rows]);

  const handleApplyProviderToAll = (provider: string) => {
    if (!provider) return;
    let appliedCount = 0;
    setRows((prev) =>
      prev.map((r) => {
        const found = r.availableCouriers.find(
          (c) => c.serviceProvider?.toLowerCase() === provider.toLowerCase(),
        );
        if (found) {
          appliedCount++;
          return {
            ...r,
            selectedCourierId: found.courierId,
            selectedCourier: found,
            isExistingMatch:
              found.serviceProvider?.toLowerCase() === (r.order.serviceProvider || "").toLowerCase(),
          };
        }
        return r;
      }),
    );
    toast.success(`Applied ${formatKeyword(provider)} to ${appliedCount} serviceable orders`);
  };

  // Per-row courier change
  const handleSelectCourierForRow = (orderId: string, courierId: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.orderId !== orderId) return r;
        const picked = r.availableCouriers.find((c) => c.courierId === courierId);
        return {
          ...r,
          selectedCourierId: courierId,
          selectedCourier: picked,
          isExistingMatch:
            Boolean(picked?.serviceProvider && picked.serviceProvider.toLowerCase() === (r.order.serviceProvider || "").toLowerCase()),
        };
      }),
    );
  };

  // Toggle order inclusion
  const handleToggleRow = (orderId: string, checked: boolean) => {
    setRows((prev) =>
      prev.map((r) => (r.orderId === orderId ? { ...r, included: checked } : r)),
    );
  };

  // Active / Ready rows
  const activeRows = useMemo(
    () => rows.filter((r) => r.included && r.status === "ready" && r.selectedCourier),
    [rows],
  );

  const totalEstimatedFreight = useMemo(
    () =>
      activeRows.reduce(
        (sum, r) => sum + (r.selectedCourier?.rate.totalCharge ?? 0),
        0,
      ),
    [activeRows],
  );

  // Submit bulk assignments
  const handleSubmit = async () => {
    if (!activeRows.length) return;

    const assignments = activeRows.map((r) => {
      const c = r.selectedCourier!;
      return {
        orderId: r.orderId,
        courierId: c.courierId,
        chargeableWeight: c.chargeableWeight,
        rate: {
          forward: c.rate.forward,
          rto: c.rate.rto,
          codCharges: c.rate.codCharges,
          otherCharges: c.rate.otherCharges,
          taxCharges: c.rate.taxCharges,
          freightCharge: c.rate.freightCharge,
          totalCharge: c.rate.totalCharge,
          zone: c.zone.code,
        },
      };
    });

    try {
      const res = await bulkRebook.mutateAsync(assignments);
      setSubmitResults(res);

      const successfulIds = res.results.filter((item) => item.success).map((item) => item.orderId);
      if (res.failedCount === 0) {
        onSuccess?.(successfulIds);
        onClose();
      } else {
        onSuccess?.(successfulIds);
      }
    } catch {
      // Handled in mutation onError
    }
  };

  // Table columns inside modal
  const columns = [
    {
      title: (
        <input
          type="checkbox"
          className="rounded border-border"
          checked={rows.length > 0 && activeRows.length === rows.filter((r) => r.status === "ready").length}
          onChange={(e) => {
            const checked = e.target.checked;
            setRows((prev) =>
              prev.map((r) => (r.status === "ready" ? { ...r, included: checked } : r)),
            );
          }}
        />
      ),
      key: "select",
      width: 40,
      render: (_: unknown, r: OrderAssignmentRow) => (
        <input
          type="checkbox"
          className="rounded border-border"
          disabled={r.status !== "ready"}
          checked={r.included && r.status === "ready"}
          onChange={(e) => handleToggleRow(r.orderId, e.target.checked)}
        />
      ),
    },
    {
      title: "Order",
      key: "order",
      width: 180,
      render: (_: unknown, r: OrderAssignmentRow) => (
        <div className="min-w-0">
          <span className="text-xs font-semibold text-foreground block truncate">
            {r.order.orderId}
          </span>
          <span className="text-xs text-muted flex items-center gap-1 mt-0.5 truncate">
            <MapPin size={11} className="shrink-0 text-muted" />
            {r.order.deliveryAddress.city}, {r.order.deliveryAddress.pincode}
          </span>
        </div>
      ),
    },
    {
      title: "Details",
      key: "details",
      width: 130,
      render: (_: unknown, r: OrderAssignmentRow) => (
        <div className="text-xs">
          <span className="text-foreground font-medium block">
            {r.order.weight} gm
          </span>
          <span className="text-xs text-muted block mt-0.5">
            {r.order.paymentType.toUpperCase()} · {formatCurrency(r.order.orderAmount)}
          </span>
        </div>
      ),
    },
    {
      title: "Existing Courier",
      key: "existingCourier",
      width: 120,
      render: (_: unknown, r: OrderAssignmentRow) => (
        <Tag bordered={false} className="text-xs">
          {r.existingCourierName}
        </Tag>
      ),
    },
    {
      title: "Assigned Courier",
      key: "courierSelection",
      width: 250,
      render: (_: unknown, r: OrderAssignmentRow) => {
        if (r.status === "loading") {
          return (
            <div className="flex items-center gap-1.5 text-xs text-muted">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
              <span>Fetching couriers…</span>
            </div>
          );
        }

        if (r.status === "error" || r.status === "unserviceable") {
          return (
            <Tooltip title={r.error || "No courier serviceable"}>
              <div className="flex items-center gap-1 text-xs text-amber-600">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{r.error || "Unserviceable"}</span>
              </div>
            </Tooltip>
          );
        }

        return (
          <div className="flex items-center gap-1.5">
            <Select
              className="w-full"
              size="small"
              value={r.selectedCourierId}
              onChange={(val) => handleSelectCourierForRow(r.orderId, val)}
              options={r.availableCouriers.map((c) => ({
                value: c.courierId,
                label: `${c.name} — ${formatCurrency(c.rate.totalCharge)}`,
              }))}
            />
            {r.isExistingMatch && (
              <Tooltip title="Matches original order courier">
                <Tag color="green" bordered={false} className="!text-xs shrink-0 m-0">
                  Existing
                </Tag>
              </Tooltip>
            )}
          </div>
        );
      },
    },
    {
      title: "Total Freight",
      key: "rate",
      width: 100,
      align: "right" as const,
      render: (_: unknown, r: OrderAssignmentRow) => {
        if (!r.selectedCourier) return <span className="text-xs text-muted">—</span>;
        return (
          <span className="text-xs font-semibold text-foreground tabular-nums">
            {formatCurrency(r.selectedCourier.rate.totalCharge)}
          </span>
        );
      },
    },
  ];

  return (
    <Modal
      title={
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
            <Truck className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground leading-tight">
              Bulk Assign Couriers
            </h3>
            <p className="text-xs text-muted font-normal">
              Defaults to existing couriers on each order with option to customize before booking.
            </p>
          </div>
        </div>
      }
      open={open}
      onCancel={onClose}
      width={940}
      footer={null}
      centered
      destroyOnClose
    >
      <div className="space-y-4 pt-2">
        {/* Results Screen if partial failures occurred */}
        {submitResults && (
          <div className="bg-background-elevated rounded-xl border border-border-light p-4 space-y-3">
            <div className="flex items-center gap-2">
              {submitResults.failedCount === 0 ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
              )}
              <h4 className="text-sm font-bold text-foreground">
                {submitResults.successCount} of {submitResults.total} orders booked successfully
              </h4>
            </div>

            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {submitResults.results.map((res) => (
                <div
                  key={res.orderId}
                  className="flex items-center justify-between gap-2 text-xs p-2 rounded-lg bg-surface-muted/40 border border-border-light"
                >
                  <span className="font-semibold text-foreground">
                    {res.clientOrderId || res.orderId}
                  </span>
                  {res.success ? (
                    <Tag color="green" bordered={false}>
                      AWB: {res.order?.awb || "Booked"}
                    </Tag>
                  ) : (
                    <Tag color="red" bordered={false} className="truncate max-w-[300px]">
                      {res.error || "Booking failed"}
                    </Tag>
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button onClick={onClose} type="primary">
                Done
              </Button>
            </div>
          </div>
        )}

        {!submitResults && (
          <>
            {/* Quick Strategy Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-primary/[0.03] border border-primary/15 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">Quick Action:</span>
                <Button
                  size="small"
                  onClick={handleApplyExistingCouriers}
                  disabled={isFetchingRates}
                  icon={<RefreshCw size={12} />}
                >
                  Reset to Existing
                </Button>
                <Button
                  size="small"
                  onClick={handleApplyCheapest}
                  disabled={isFetchingRates}
                  icon={<Sparkles size={12} />}
                >
                  Select Cheapest for All
                </Button>
              </div>

              {allProviders.length > 1 && (
                <div className="flex items-center gap-1.5 ml-auto">
                  <span className="text-muted text-xs">Apply Partner:</span>
                  <Select
                    size="small"
                    placeholder="Apply to all"
                    className="w-32"
                    onChange={handleApplyProviderToAll}
                    options={allProviders.map((p) => ({
                      value: p,
                      label: formatKeyword(p),
                    }))}
                  />
                </div>
              )}
            </div>

            {/* Table */}
            <ResponsiveTable
              size="small"
              columns={columns}
              dataSource={rows}
              rowKey="orderId"
              pagination={false}
              scroll={{ y: 320, x: 750 }}
              locale={{
                emptyText: "No eligible pending orders selected",
              }}
            />

            {/* Summary & Footer */}
            <div className="flex items-center justify-between gap-3 pt-3 border-t border-border-light">
              <div className="flex items-center gap-4 text-xs">
                <span className="text-muted">
                  <strong className="text-foreground">{activeRows.length}</strong> of{" "}
                  {rows.length} selected to book
                </span>
                <span className="text-muted">
                  Total Freight:{" "}
                  <strong className="text-foreground font-semibold text-sm">
                    {formatCurrency(totalEstimatedFreight)}
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Button onClick={onClose} disabled={bulkRebook.isPending}>
                  Cancel
                </Button>
                <Button
                  type="primary"
                  onClick={handleSubmit}
                  loading={bulkRebook.isPending}
                  disabled={activeRows.length === 0 || isFetchingRates}
                  icon={<Package size={14} />}
                >
                  Book {activeRows.length > 0 ? `${activeRows.length} Shipment${activeRows.length > 1 ? "s" : ""}` : "Shipments"}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
