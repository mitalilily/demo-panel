import { Select, message } from "antd";
import { Crown, CalendarClock } from "lucide-react";
import { PLAN_COLORS } from "@/lib/config";
import { usePlans } from "@/features/plans/queries";
import { usePayoutCycles } from "@/features/cod-remittance/queries";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { useUpdateUserPlan, useUpdateUserCodPayoutCycle } from "../queries";
import type { UserListItem } from "../types";

interface Props {
  user: UserListItem;
  /** "compact": icon + small select (profile header). "labelled": full-width fields with help text. */
  variant?: "compact" | "labelled";
}

/**
 * The seller's plan and COD settlement cycle selectors. Used in the profile
 * header and in the pricing settings modal, so both always show and change
 * the same values.
 */
export function UserPlanSettlementFields({ user, variant = "compact" }: Props) {
  const updatePlan = useUpdateUserPlan();
  const updateCodPayoutCycle = useUpdateUserCodPayoutCycle();
  const { data: plansData } = usePlans({ isActive: true });
  const { data: payoutCyclesData } = usePayoutCycles();
  const activePlans = plansData?.plans ?? [];
  const activePayoutCycles = (payoutCyclesData?.cycles ?? []).filter((cycle) => cycle.isActive !== false);
  const effectivePayoutCycleId =
    user.codPayoutCycle?._id ??
    activePayoutCycles.find((cycle) => cycle.name === "D+7")?._id ??
    activePayoutCycles[0]?._id;

  const canUpdatePlan = useCan(PERMISSIONS.SELLER_UPDATE_PLAN);

  const labelled = variant === "labelled";
  const selectProps = {
    ...(labelled
      ? ({ size: "middle", className: "w-full" } as const)
      : ({ size: "small", className: "w-40" } as const)),
    disabled: !canUpdatePlan,
    title: canUpdatePlan ? undefined : "You don't have permission to change the plan",
  };

  const planSelect = (
    <Select
      {...selectProps}
      value={user.plan ?? "basic"}
      loading={updatePlan.isPending}
      onChange={(val) => {
        updatePlan.mutate(
          { id: user.id, plan: val },
          { onSuccess: () => message.success("Plan updated") },
        );
      }}
      options={activePlans.map((p) => ({
        label: (
          <span className="flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ background: PLAN_COLORS[p.slug] ?? "#888" }}
            />
            {p.name}
          </span>
        ),
        value: p.slug,
      }))}
    />
  );

  const cycleSelect = (
    <Select
      {...selectProps}
      value={effectivePayoutCycleId}
      placeholder="COD cycle"
      loading={updateCodPayoutCycle.isPending}
      onChange={(cycleId) => {
        updateCodPayoutCycle.mutate(
          { id: user.id, cycleId },
          { onSuccess: () => message.success("COD payout cycle updated") },
        );
      }}
      options={activePayoutCycles.map((cycle) => ({
        label: cycle.name,
        value: cycle._id,
      }))}
    />
  );

  if (labelled) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-lg border border-border-light bg-background-elevated/30 p-3">
          <label className="flex items-center gap-1.5 text-xs font-medium text-muted mb-1.5">
            <Crown size={14} className="text-amber-500" />
            Plan
          </label>
          {planSelect}
          <p className="text-xs text-muted mt-1.5">
            Sets the rates this seller is charged. Plan rates are managed in Pricing.
          </p>
        </div>
        <div className="rounded-lg border border-border-light bg-background-elevated/30 p-3">
          <label className="flex items-center gap-1.5 text-xs font-medium text-muted mb-1.5">
            <CalendarClock size={14} className="text-primary" />
            Settlement cycle
          </label>
          {cycleSelect}
          <p className="text-xs text-muted mt-1.5">
            How long after delivery this seller's COD amount is paid out.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Crown size={14} className="text-amber-500" />
        {planSelect}
      </div>
      <div className="flex items-center gap-2">
        <CalendarClock size={14} className="text-primary" />
        {cycleSelect}
      </div>
    </div>
  );
}
