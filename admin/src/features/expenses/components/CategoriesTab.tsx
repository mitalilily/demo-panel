import { useState } from "react";
import { Button, Popconfirm, Tooltip, message } from "antd";
import { Pencil, Plus, Trash2 } from "lucide-react";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { formatCurrency } from "@/lib/utils";
import { useDeleteExpenseCategory, useExpenseCategories } from "../queries";
import type { ExpenseCategory } from "../types";
import CategoryFormModal from "./CategoryFormModal";

export default function CategoriesTab() {
  const canManage = useCan(PERMISSIONS.EXPENSE_MANAGE);
  const { data, isLoading } = useExpenseCategories();
  const deleteCategory = useDeleteExpenseCategory();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseCategory | null>(null);

  const openModal = (category: ExpenseCategory | null) => {
    setEditing(category);
    setModalOpen(true);
  };

  const columns: ResponsiveColumnsType<ExpenseCategory> = [
    {
      title: "Category",
      dataIndex: "name",
      key: "name",
      render: (name: string, r) => (
        <div className="min-w-0">
          <div className="text-sm font-medium text-foreground">{name}</div>
          {r.description && <div className="text-xs text-muted truncate">{r.description}</div>}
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
      title: "Total spent",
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
                  <Tooltip title={`Used by ${r.expenseCount} expense${r.expenseCount === 1 ? "" : "s"}, so it can't be deleted`}>
                    <span className="p-1 text-muted opacity-40 cursor-not-allowed" aria-disabled>
                      <Trash2 size={15} />
                    </span>
                  </Tooltip>
                ) : (
                  <Popconfirm
                    title="Delete category?"
                    description={`Remove "${r.name}"?`}
                    onConfirm={() =>
                      deleteCategory.mutate(r._id, { onSuccess: () => message.success("Category deleted") })
                    }
                    okText="Delete"
                    okButtonProps={{ danger: true }}
                  >
                    <button
                      className="p-1 rounded hover:bg-background transition-colors text-muted hover:text-red-500"
                      aria-label={`Delete ${r.name}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </Popconfirm>
                )}
              </div>
            ),
          },
        ] as ResponsiveColumnsType<ExpenseCategory>)
      : []),
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm text-muted">
          A category that has expenses can't be deleted. Move or delete its expenses first.
        </div>
        {canManage && (
          <Button type="primary" icon={<Plus size={14} />} onClick={() => openModal(null)}>
            Add category
          </Button>
        )}
      </div>

      <ResponsiveTable
        columns={columns}
        dataSource={data?.categories ?? []}
        rowKey="_id"
        loading={isLoading}
        size="middle"
        pagination={false}
        scroll={{ x: 560 }}
        locale={{ emptyText: "No categories yet" }}
      />

      <CategoryFormModal open={modalOpen} onClose={() => setModalOpen(false)} category={editing} />
    </div>
  );
}
