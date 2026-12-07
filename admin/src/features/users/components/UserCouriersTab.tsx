import { useState } from "react";
import { Switch, Tag, Tooltip, message } from "antd";
import { Truck } from "lucide-react";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { formatCourierDisplay } from "@/lib/utils";
import { useSellerCouriers, useSetSellerCourierEnabled } from "../queries";
import type { SellerCourierAccess } from "../types";

interface UserCouriersTabProps {
  userId: string;
  sellerName: string;
}

function CourierLogo({ courier }: { courier: SellerCourierAccess }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="w-8 h-8 rounded-lg border border-border bg-background flex items-center justify-center overflow-hidden shrink-0">
      {!courier.logo || failed ? (
        <Truck size={14} className="text-muted" />
      ) : (
        <img
          src={courier.logo}
          alt={courier.name}
          className="w-full h-full object-contain p-1"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

export function UserCouriersTab({ userId, sellerName }: UserCouriersTabProps) {
  const { data, isLoading } = useSellerCouriers(userId);
  const toggleMutation = useSetSellerCourierEnabled(userId);
  const canManage = useCan(PERMISSIONS.SELLER_MANAGE_COURIERS);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const couriers = data ?? [];
  const b2c = couriers.filter((c) => c.businessType.includes("b2c"));
  const b2b = couriers.filter((c) => c.businessType.includes("b2b"));

  async function handleToggle(courier: SellerCourierAccess, enabled: boolean) {
    setPendingId(courier.id);
    try {
      const result = await toggleMutation.mutateAsync({ courierId: courier.id, enabled });
      message.success(result.message);
    } catch (err) {
      message.error((err as { message?: string })?.message ?? "Failed to update courier");
    } finally {
      setPendingId(null);
    }
  }

  const columns: ResponsiveColumnsType<SellerCourierAccess> = [
    {
      title: "Courier",
      key: "courier",
      mobileTitle: true,
      render: (_, c) => (
        <div className={`flex items-center gap-3 min-w-0 ${c.globallyEnabled && c.enabledForSeller ? "" : "opacity-60"}`}>
          <CourierLogo courier={c} />
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground truncate">{c.name}</div>
            <div className="text-xs text-muted truncate">{formatCourierDisplay(c.serviceProvider)}</div>
          </div>
        </div>
      ),
    },
    {
      title: "Status",
      key: "status",
      width: 170,
      render: (_, c) =>
        !c.globallyEnabled ? (
          <Tag>Disabled globally</Tag>
        ) : c.enabledForSeller ? (
          <Tag color="success">On</Tag>
        ) : (
          <Tag color="error">Off for seller</Tag>
        ),
    },
    {
      title: "Enabled",
      key: "enabled",
      width: 100,
      align: "right",
      mobileActions: true,
      render: (_, c) => {
        const lockedReason = !c.globallyEnabled
          ? "Switched off for all sellers on the Couriers page"
          : !canManage
            ? "You don't have permission to change this seller's couriers"
            : null;
        const control = (
          <Switch
            checked={c.globallyEnabled && c.enabledForSeller}
            disabled={lockedReason !== null}
            loading={pendingId === c.id}
            onChange={(next) => handleToggle(c, next)}
            aria-label={`${c.enabledForSeller ? "Turn off" : "Turn on"} ${c.name} for ${sellerName}`}
          />
        );
        return lockedReason ? (
          <Tooltip title={lockedReason}>
            <span className="inline-flex">{control}</span>
          </Tooltip>
        ) : (
          control
        );
      },
    },
  ];

  const section = (title: string, rows: SellerCourierAccess[]) => {
    const onCount = rows.filter((c) => c.globallyEnabled && c.enabledForSeller).length;
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold text-foreground">{title}</h4>
          {!isLoading && (
            <span className="text-xs text-muted">
              {onCount} of {rows.length} on
            </span>
          )}
        </div>
        <ResponsiveTable<SellerCourierAccess>
          rowKey="id"
          columns={columns}
          dataSource={rows}
          skeleton={isLoading}
          skeletonRows={4}
          pagination={false}
          size="middle"
          scroll={{ x: 520 }}
          locale={{ emptyText: `No ${title} found` }}
        />
      </div>
    );
  };

  return (
    <div className="pt-1 space-y-5">
      <div>
        <h3 className="text-base font-semibold text-foreground">Couriers</h3>
        <p className="text-xs text-muted mt-0.5">
          Couriers switched off here are never quoted or booked for {sellerName}. The seller sees and can change the
          same switches in Settings → Courier Priority.
        </p>
      </div>
      {section("B2C couriers", b2c)}
      {section("B2B couriers", b2b)}
    </div>
  );
}
