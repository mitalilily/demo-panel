import { useMemo, useState } from "react";
import { Button, Popconfirm, Tag, message } from "antd";
import { Pencil, Plus, Trash2, DollarSign } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { SkeletonListCard } from "@/components/common/Skeleton";
import { formatCurrency } from "@/lib/utils";
import { useCouriers } from "@/features/couriers/queries";
import { useCourierCosts, useDeleteCourierCost } from "./queries";
import CostFormModal from "./components/CostFormModal";
import type { CourierCostConfig } from "./types";

interface Row {
  slug: string;
  name: string;
  type: string;
  config: CourierCostConfig | null;
}

interface ModalState {
  open: boolean;
  slug: string;
  courierName: string;
  existing: CourierCostConfig | null;
}

const CLOSED: ModalState = { open: false, slug: "", courierName: "", existing: null };

export default function CourierCostsPage() {
  const { data: couriersData, isLoading: couriersLoading } = useCouriers({ limit: 200 });
  const { data: costConfigs = [], isLoading: costsLoading } = useCourierCosts();
  const deleteMutation = useDeleteCourierCost();
  const [modal, setModal] = useState<ModalState>(CLOSED);

  // Deduplicate couriers by serviceProvider slug (one cost config per slug)
  const rows = useMemo<Row[]>(() => {
    const seen = new Map<string, Row>();
    for (const c of couriersData?.couriers ?? []) {
      if (!seen.has(c.serviceProvider)) {
        seen.set(c.serviceProvider, {
          slug: c.serviceProvider,
          name: c.name,
          type: c.courierType,
          config: null,
        });
      }
    }
    // Join with cost configs
    for (const cfg of costConfigs) {
      const row = seen.get(cfg.serviceProvider);
      if (row) {
        row.config = cfg;
      } else {
        // Cost config exists for a slug with no courier — still show it
        seen.set(cfg.serviceProvider, {
          slug: cfg.serviceProvider,
          name: cfg.serviceProvider,
          type: "—",
          config: cfg,
        });
      }
    }
    return Array.from(seen.values());
  }, [couriersData, costConfigs]);

  const handleDelete = async (slug: string) => {
    try {
      await deleteMutation.mutateAsync(slug);
      message.success("Cost config deleted (env fallback will apply)");
    } catch {
      message.error("Failed to delete");
    }
  };

  const openSet = (row: Row) =>
    setModal({ open: true, slug: row.slug, courierName: row.name, existing: null });

  const openEdit = (row: Row) =>
    setModal({ open: true, slug: row.slug, courierName: row.name, existing: row.config });

  const columns: ResponsiveColumnsType<Row> = [
    {
      title: "Courier",
      key: "name",
      render: (_: unknown, row: Row) => (
        <div>
          <div className="font-medium text-sm">{row.name}</div>
          <Tag className="font-mono text-xs mt-0.5">{row.slug}</Tag>
        </div>
      ),
    },
    {
      title: "Type",
      key: "type",
      width: 90,
      render: (_: unknown, row: Row) => (
        <Tag color={row.type === "delivery" ? "blue" : "default"} className="capitalize">
          {row.type}
        </Tag>
      ),
    },
    {
      title: "Weight Slabs (Forward / RTO)",
      key: "slabs",
      render: (_: unknown, row: Row) => {
        if (!row.config || row.config.slabs.length === 0) {
          return <span className="text-muted text-xs italic">Not configured</span>;
        }
        return (
          <div className="flex flex-wrap gap-1">
            {row.config.slabs.map((s, i) => (
              <Tag key={i} className="text-xs">
                {s.zone ? <span className="opacity-60">{s.zone.replace(/_/g, " ")} · </span> : null}
                ≤{s.maxGrams >= 1000 ? `${s.maxGrams / 1000}kg` : `${s.maxGrams}g`}
                {" · "}
                {formatCurrency(s.forward)} / {formatCurrency(s.rto)}
              </Tag>
            ))}
          </div>
        );
      },
    },
    {
      title: "COD Fee",
      key: "cod",
      width: 140,
      render: (_: unknown, row: Row) => {
        if (!row.config) return <span className="text-muted text-xs italic">—</span>;
        const { flat, percent } = row.config.cod;
        if (!flat && !percent) return <span className="text-xs text-muted">None</span>;
        const parts: string[] = [];
        if (flat) parts.push(`₹${flat}`);
        if (percent) parts.push(`${percent}%`);
        return <span className="text-sm">{parts.join(" / ")}</span>;
      },
    },
    {
      title: "GST",
      key: "gst",
      width: 80,
      render: (_: unknown, row: Row) => {
        if (!row.config) return <span className="text-muted text-xs italic">—</span>;
        return <span className="text-sm tabular-nums">{row.config.gstPercent ?? 18}%</span>;
      },
    },
    {
      title: "Actions",
      key: "actions",
      width: 130,
      render: (_: unknown, row: Row) => (
        <div className="flex gap-2">
          {row.config ? (
            <>
              <Button size="small" icon={<Pencil size={14} />} onClick={() => openEdit(row)}>
                Edit
              </Button>
              <Popconfirm
                title="Remove cost config?"
                description="Env fallback will apply for this courier."
                onConfirm={() => handleDelete(row.slug)}
                okText="Remove"
                okType="danger"
              >
                <Button size="small" danger icon={<Trash2 size={14} />} />
              </Popconfirm>
            </>
          ) : (
            <Button size="small" type="dashed" icon={<Plus size={14} />} onClick={() => openSet(row)}>
              Set Cost
            </Button>
          )}
        </div>
      ),
    },
  ];

  const isLoading = couriersLoading || costsLoading;

  return (
    <div className="space-y-4">
      <PageHeader
        card={false}
        title="Courier Rate Card"
        subtitle="Set what each courier charges SearchCraft per shipment. Used for margin / PnL calculations."
        icon={DollarSign}
      />

      {isLoading ? (
        <SkeletonListCard />
      ) : (
        <ResponsiveTable
          columns={columns}
          dataSource={rows}
          rowKey="slug"
          pagination={false}
          locale={{ emptyText: "No couriers configured yet. Add couriers first, then set costs here." }}
          rowClassName={(row: Row) => (row.config ? "" : "opacity-60")}
        />
      )}

      <CostFormModal
        open={modal.open}
        serviceProvider={modal.slug}
        courierName={modal.courierName}
        existing={modal.existing}
        onClose={() => setModal(CLOSED)}
      />
    </div>
  );
}
