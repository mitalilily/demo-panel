import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Switch } from "antd";
import {
  ArrowLeft,
  ArrowDownUp,
  Clock3,
  GripVertical,
  Loader2,
  Percent,
  Save,
  Truck,
} from "lucide-react";
import { toast } from "sonner";
import { formatCourierDisplay } from "@/lib/utils";
import { useCourierPriority, useUpdateCourierPriority } from "./queries";
import type { CourierPriorityCourier, CourierPriorityMode } from "./types";

const MODES: Array<{
  value: CourierPriorityMode;
  title: string;
  description: string;
  icon: typeof Clock3;
}> = [
  {
    value: "fastest",
    title: "Fastest",
    description: "Air or express services are preferred first, then lower priced options.",
    icon: Clock3,
  },
  {
    value: "manual",
    title: "Manual",
    description: "Split bulk orders across your switched-on couriers by percentage — e.g. 50% to one, 25% each to two others.",
    icon: Percent,
  },
  {
    value: "custom",
    title: "Custom",
    description: "Drag couriers into your own priority sequence.",
    icon: ArrowDownUp,
  },
];

const byName = (a: CourierPriorityCourier, b: CourierPriorityCourier) => a.name.localeCompare(b.name);

function orderCouriers(couriers: CourierPriorityCourier[], order: string[]) {
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...couriers].sort((a, b) => {
    const aRank = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const bRank = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    if (aRank !== bRank) return aRank - bRank;
    return byName(a, b);
  });
}

function ProviderLogo({ courier }: { courier: CourierPriorityCourier }) {
  const [failed, setFailed] = useState(false);
  const showFallback = !courier.logo || failed;

  return (
    <div className="w-9 h-9 rounded-xl border border-border-light bg-surface-muted/40 flex items-center justify-center overflow-hidden shrink-0">
      {showFallback ? (
        <Truck className="w-4 h-4 text-muted" />
      ) : (
        <img
          src={courier.logo ?? undefined}
          alt={courier.name}
          className="w-full h-full object-contain p-1"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

interface CourierRowProps {
  courier: CourierPriorityCourier;
  enabled: boolean;
  /** Priority number — only for switched-on couriers in Custom mode. */
  rank: number | null;
  sortable: boolean;
  /** Keep the rank + grip columns (Custom mode) so switched-off rows stay aligned. */
  showOrderColumns: boolean;
  dragging: boolean;
  onToggle: (enabled: boolean) => void;
  onDragStart?: () => void;
  onDrop?: () => void;
  onDragEnd?: () => void;
  /** Manual mode: the percentage input, shown only while this row is switched on. */
  extra?: ReactNode;
}

function CourierRow({ courier, enabled, rank, sortable, showOrderColumns, dragging, onToggle, onDragStart, onDrop, onDragEnd, extra }: CourierRowProps) {
  return (
    <div
      draggable={sortable}
      onDragStart={sortable ? onDragStart : undefined}
      onDragOver={sortable ? (event) => event.preventDefault() : undefined}
      onDrop={sortable ? onDrop : undefined}
      onDragEnd={sortable ? onDragEnd : undefined}
      className={`flex items-center gap-3 px-4 py-3 transition-colors ${
        dragging ? "bg-primary/[0.06]" : enabled ? "hover:bg-surface-muted/40" : "bg-surface-muted/30"
      }`}
    >
      {showOrderColumns && (
        <>
          <span className="w-7 text-xs font-bold text-muted tabular-nums">{rank ?? ""}</span>
          {sortable ? (
            <GripVertical className="w-4 h-4 text-tertiary cursor-grab active:cursor-grabbing" />
          ) : (
            <span className="w-4 shrink-0" />
          )}
        </>
      )}
      <div className={`flex items-center gap-3 min-w-0 flex-1 ${enabled ? "" : "opacity-50"}`}>
        <ProviderLogo courier={courier} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground truncate">{courier.name}</p>
          <p className="text-xs text-muted truncate">{formatCourierDisplay(courier.serviceProvider)}</p>
        </div>
      </div>
      {!enabled && (
        <span className="hidden sm:inline text-xs font-semibold text-muted bg-surface-muted px-2 py-0.5 rounded-full">
          Off
        </span>
      )}
      {enabled && extra}
      <Switch checked={enabled} onChange={onToggle} aria-label={`${enabled ? "Turn off" : "Turn on"} ${courier.name}`} />
    </div>
  );
}

function SectionHeader({ title, subtitle, enabledCount, total }: { title: string; subtitle: string; enabledCount: number; total: number }) {
  return (
    <div className="px-5 py-4 border-b border-border-light/70 flex items-center justify-between gap-3">
      <div>
        <h2 className="text-sm font-bold text-foreground">{title}</h2>
        <p className="text-xs text-muted mt-0.5">{subtitle}</p>
      </div>
      <span className="shrink-0 text-xs font-semibold text-primary bg-primary/10 px-2.5 py-1 rounded-full">
        {enabledCount} of {total} on
      </span>
    </div>
  );
}

export default function CourierPriorityPage() {
  const { data, isLoading } = useCourierPriority();
  const updateMutation = useUpdateCourierPriority();
  const [mode, setMode] = useState<CourierPriorityMode>("fastest");
  const [courierOrder, setCourierOrder] = useState<string[]>([]);
  const [disabledCouriers, setDisabledCouriers] = useState<string[]>([]);
  const [manualAllocation, setManualAllocation] = useState<Record<string, number>>({});
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [rawInputs, setRawInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!data) return;
    setMode(data.mode);
    setCourierOrder(data.courierOrder);
    setDisabledCouriers(data.disabledCouriers ?? []);
    setManualAllocation(Object.fromEntries((data.manualAllocation ?? []).map((e) => [e.courierId, e.percentage])));
    setDirty(false);
  }, [data]);

  const couriers = useMemo(() => data?.couriers ?? [], [data]);
  const disabledSet = useMemo(() => new Set(disabledCouriers), [disabledCouriers]);
  const b2cCouriers = useMemo(() => couriers.filter((c) => c.businessType.includes("b2c")), [couriers]);
  const b2bCouriers = useMemo(() => couriers.filter((c) => c.businessType.includes("b2b")).sort(byName), [couriers]);
  const enabledB2cCouriers = useMemo(() => b2cCouriers.filter((c) => !disabledSet.has(c.id)), [b2cCouriers, disabledSet]);
  const manualTotal = useMemo(
    () => enabledB2cCouriers.reduce((sum, c) => sum + (manualAllocation[c.id] ?? 0), 0),
    [enabledB2cCouriers, manualAllocation],
  );
  const isManual = mode === "manual";
  const manualValid = !isManual || (enabledB2cCouriers.length > 0 && manualTotal === 100);

  // B2C list: custom order (or A–Z), switched-off couriers pushed to the bottom
  const orderedB2c = useMemo(() => {
    const sorted = mode === "custom" ? orderCouriers(b2cCouriers, courierOrder) : [...b2cCouriers].sort(byName);
    return [...sorted.filter((c) => !disabledSet.has(c.id)), ...sorted.filter((c) => disabledSet.has(c.id))];
  }, [b2cCouriers, courierOrder, disabledSet, mode]);

  const isCustom = mode === "custom";

  function setModeValue(nextMode: CourierPriorityMode) {
    setMode(nextMode);
    if (nextMode === "custom" && courierOrder.length === 0) {
      setCourierOrder(b2cCouriers.map((c) => c.id));
    }
    if (nextMode === "manual") {
      // First time in Manual mode (no saved split covering the currently-on
      // couriers yet) — default to an even split so Save isn't immediately
      // blocked by a validation error.
      const missing = enabledB2cCouriers.filter((c) => !(c.id in manualAllocation));
      if (missing.length === enabledB2cCouriers.length && enabledB2cCouriers.length > 0) {
        const share = Math.floor(100 / enabledB2cCouriers.length);
        const next: Record<string, number> = {};
        enabledB2cCouriers.forEach((c, i) => {
          next[c.id] = i === enabledB2cCouriers.length - 1 ? 100 - share * (enabledB2cCouriers.length - 1) : share;
        });
        setManualAllocation(next);
      }
    }
    setDirty(true);
  }

  function setManualPercentage(courierId: string, value: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(Number.isFinite(value) ? value : 0)));
    setManualAllocation((prev) => ({ ...prev, [courierId]: clamped }));
    setDirty(true);
  }

  function moveCourier(sourceId: string, targetId: string) {
    if (sourceId === targetId) return;
    const current = orderedB2c.map((c) => c.id);
    const from = current.indexOf(sourceId);
    const to = current.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const next = [...current];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setCourierOrder(next);
    setDirty(true);
  }

  function toggleCourier(courier: CourierPriorityCourier, enabled: boolean) {
    const next = enabled ? disabledCouriers.filter((id) => id !== courier.id) : [...disabledCouriers, courier.id];
    setDisabledCouriers(next);
    setDirty(true);

    if (!enabled) {
      const nextSet = new Set(next);
      const allOff = (list: CourierPriorityCourier[]) => list.length > 0 && list.every((c) => nextSet.has(c.id));
      if (courier.businessType.includes("b2c") && allOff(b2cCouriers)) {
        toast.warning("All B2C couriers are off — you won't get any B2C rates until you turn one back on.");
      } else if (courier.businessType.includes("b2b") && allOff(b2bCouriers)) {
        toast.warning("All B2B couriers are off — you won't get any B2B rates until you turn one back on.");
      }
    }
  }

  function handleSave() {
    if (!manualValid) {
      toast.error(
        enabledB2cCouriers.length === 0
          ? "Switch on at least one B2C courier before using Manual mode"
          : `Manual split must add up to exactly 100% — currently ${manualTotal}%`,
      );
      return;
    }
    updateMutation.mutate(
      {
        mode,
        courierOrder: isCustom ? orderedB2c.map((c) => c.id) : courierOrder,
        disabledCouriers,
        ...(isManual
          ? { manualAllocation: enabledB2cCouriers.map((c) => ({ courierId: c.id, percentage: manualAllocation[c.id] ?? 0 })) }
          : {}),
      },
      {
        onSuccess: () => {
          setDirty(false);
          toast.success("Courier settings saved");
        },
        onError: (err) => toast.error((err as Error).message || "Could not save courier settings"),
      },
    );
  }

  if (isLoading) {
    return (
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="skeleton h-4 w-32 rounded" />
        <div className="skeleton h-40 rounded-2xl" />
        <div className="skeleton h-80 rounded-2xl" />
      </div>
    );
  }

  const b2cEnabledCount = b2cCouriers.filter((c) => !disabledSet.has(c.id)).length;
  const b2bEnabledCount = b2bCouriers.filter((c) => !disabledSet.has(c.id)).length;
  let rankCounter = 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="max-w-5xl mx-auto pb-8"
    >
      <Link
        to="/settings"
        className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground transition-colors no-underline mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Settings
      </Link>

      <div className="flex items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <ArrowDownUp className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-foreground">Courier Priority</h1>
            <p className="text-xs text-muted mt-0.5">
              Choose which courier partners you use and how SearchCraft auto-selects them for normal and bulk orders
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={!dirty || updateMutation.isPending || !manualValid}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {updateMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-3 mb-5">
        {MODES.map((item) => {
          const Icon = item.icon;
          const selected = mode === item.value;
          return (
            <button
              key={item.value}
              type="button"
              onClick={() => setModeValue(item.value)}
              className={`text-left rounded-2xl border p-4 transition-all ${
                selected
                  ? "border-primary bg-primary/[0.06] shadow-sm"
                  : "border-border-light bg-background-elevated hover:border-primary/30"
              }`}
            >
              <div className="flex items-center gap-3">
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center ${selected ? "bg-primary text-white" : "bg-surface-muted text-muted"}`}>
                  <Icon className="w-4 h-4" />
                </span>
                <span className="text-sm font-bold text-foreground">{item.title}</span>
              </div>
              <p className="text-xs text-muted leading-relaxed mt-3">{item.description}</p>
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl border border-border-light bg-background-elevated overflow-hidden mb-5">
        <SectionHeader
          title="B2C Couriers"
          subtitle={
            isManual
              ? "Set a percentage for each switched-on courier — bulk B2C orders split across them accordingly."
              : isCustom
                ? "Drag to set your priority. Switched-off couriers are never quoted or booked."
                : "Switch off couriers you don't want to use. Select Custom above to set your own order."
          }
          enabledCount={b2cEnabledCount}
          total={b2cCouriers.length}
        />
        {isManual && (
          <div
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b ${
              manualValid
                ? "bg-emerald-500/[0.06] text-emerald-700 border-emerald-500/15"
                : "bg-red-500/[0.06] text-red-600 border-red-500/15"
            }`}
          >
            <Percent className="w-3.5 h-3.5 shrink-0" />
            {enabledB2cCouriers.length === 0
              ? "Switch on at least one B2C courier to use Manual mode."
              : manualValid
                ? `Split total: ${manualTotal}% — ready to save.`
                : `Split total: ${manualTotal}% — must add up to exactly 100% across the ${enabledB2cCouriers.length} switched-on courier${enabledB2cCouriers.length === 1 ? "" : "s"}.`}
          </div>
        )}
        {orderedB2c.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">No B2C couriers available.</div>
        ) : (
          <div className="divide-y divide-border-light/60">
            {orderedB2c.map((courier) => {
              const enabled = !disabledSet.has(courier.id);
              const sortable = isCustom && enabled;
              return (
                <CourierRow
                  key={courier.id}
                  courier={courier}
                  enabled={enabled}
                  rank={isCustom ? (enabled ? ++rankCounter : null) : null}
                  sortable={sortable}
                  showOrderColumns={isCustom}
                  dragging={draggedId === courier.id}
                  onToggle={(next) => toggleCourier(courier, next)}
                  onDragStart={() => setDraggedId(courier.id)}
                  onDrop={() => {
                    if (draggedId) moveCourier(draggedId, courier.id);
                    setDraggedId(null);
                  }}
                  onDragEnd={() => setDraggedId(null)}
                  extra={
                    isManual ? (
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          value={courier.id in rawInputs ? rawInputs[courier.id] : (manualAllocation[courier.id] ?? 0)}
                          onChange={(e) => {
                            setRawInputs((prev) => ({ ...prev, [courier.id]: e.target.value }));
                            setManualPercentage(courier.id, e.target.valueAsNumber);
                          }}
                          onFocus={() => setRawInputs((prev) => ({ ...prev, [courier.id]: "" }))}
                          onBlur={() => setRawInputs((prev) => { const next = { ...prev }; delete next[courier.id]; return next; })}
                          onClick={(e) => e.stopPropagation()}
                          className="w-14 text-sm text-right rounded-lg border border-border-light bg-background px-2 py-1 focus:outline-none focus:ring-2 focus:ring-primary/30"
                          aria-label={`Percentage for ${courier.name}`}
                        />
                        <Percent className="w-3.5 h-3.5 text-muted shrink-0" />
                      </div>
                    ) : undefined
                  }
                />
              );
            })}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-border-light bg-background-elevated overflow-hidden">
        <SectionHeader
          title="B2B Couriers"
          subtitle="Switch off couriers you don't want for B2B shipments. Priority modes apply to B2C only."
          enabledCount={b2bEnabledCount}
          total={b2bCouriers.length}
        />
        {b2bCouriers.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">No B2B couriers available.</div>
        ) : (
          <div className="divide-y divide-border-light/60">
            {b2bCouriers.map((courier) => (
              <CourierRow
                key={courier.id}
                courier={courier}
                enabled={!disabledSet.has(courier.id)}
                rank={null}
                sortable={false}
                showOrderColumns={false}
                dragging={false}
                onToggle={(next) => toggleCourier(courier, next)}
              />
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}
