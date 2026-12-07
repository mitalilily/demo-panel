import { useState } from "react";
import { Button, Popconfirm, Tag, Tooltip, message } from "antd";
import { Pencil, Plus, Trash2 } from "lucide-react";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { formatCurrency } from "@/lib/utils";
import { useCostCenters, useDeleteCostCenter } from "../queries";
import type { CostCenter } from "../types";
import CostCenterFormModal from "./CostCenterFormModal";

export default function CostCentersTab() {
  const canManage = useCan(PERMISSIONS.EXPENSE_MANAGE);
  const { data, isLoading } = useCostCenters();
  const deleteCostCenter = useDeleteCostCenter();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CostCenter | null>(null);

  const openModal = (costCenter: CostCenter | null) => {
    setEditing(costCenter);
    setModalOpen(true);
  };

  const columns: ResponsiveColumnsType<CostCenter> = [
    {
      title: "Cost center",
      dataIndex: "name",
      key: "name",
      render: (name: string, r) => (
        <div className="min-w-0">
          <div className="text-sm font-medium text-foreground flex items-center gap-2">
            {name} {!r.isActive && <Tag>Inactive</Tag>}
          </div>
          {r.location && <div className="text-xs text-muted truncate">{r.location}</div>}
        </div>
      ),
    },
    {
      title: "Expenses",
      dataIndex: "expenseCount",
      key: "expenseCount",
      width: 110,
      align: "right",
      render: (v: number) => <span className="text-sm tabular-nums">{v}</span>,
    },
    {
      title: "Total billed",
      dataIndex: "totalAmount",
      key: "totalAmount",
      width: 150,
      align: "right",
      render: (v: number) => <span className="text-sm tabular-nums">{formatCurrency(v)}</span>,
    },
    ...(canManage
      ? ([
          {
            title: "Action",
            key: "actions",
            width: 90,
            align: "right",
            fixed: "right",
            render: (_, r) => (
              <div className="flex items-center justify-end gap-1">
                <button
                  className="p-1 rounded hover:bg-background transition-colors text-muted hover:text-foreground"
                  onClick={() => openModal(r)}
                  aria-label={`Edit ${r.name}`}
                >
                  <Pencil size={15} />
                </button>
                {r.expenseCount > 0 ? (
                  <Tooltip title="Used by expenses; mark it inactive instead">
                    <span className="p-1 text-muted opacity-40 cursor-not-allowed" aria-disabled>
                      <Trash2 size={15} />
                    </span>
                  </Tooltip>
                ) : (
                  <Popconfirm
                    title="Delete cost center?"
                    description={`Remove "${r.name}"?`}
                    onConfirm={() => deleteCostCenter.mutate(r._id, { onSuccess: () => message.success("Cost center deleted") })}
                    okText="Delete"
                    okButtonProps={{ danger: true }}
                  >
                    <button className="p-1 rounded hover:bg-background transition-colors text-muted hover:text-red-500" aria-label={`Delete ${r.name}`}>
                      <Trash2 size={15} />
                    </button>
                  </Popconfirm>
                )}
              </div>
            ),
          },
        ] as ResponsiveColumnsType<CostCenter>)
      : []),
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm text-muted">Offices and units that expenses are charged to.</div>
        {canManage && (
          <Button type="primary" icon={<Plus size={14} />} onClick={() => openModal(null)}>
            Add cost center
          </Button>
        )}
      </div>

      <ResponsiveTable
        columns={columns}
        dataSource={data?.costCenters ?? []}
        rowKey="_id"
        loading={isLoading}
        size="middle"
        pagination={false}
        scroll={{ x: 560 }}
        locale={{ emptyText: "No cost centers yet" }}
      />

      <CostCenterFormModal open={modalOpen} onClose={() => setModalOpen(false)} costCenter={editing} />
    </div>
  );
}
