import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, DatePicker, Input, Popconfirm, Select, Tag } from "antd";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { formatCurrency, formatCourierDisplay, formatDate } from "@/lib/utils";
import { useCourierInvoices, useDeleteCourierInvoice } from "../../queries";
import InvoiceFormModal from "../InvoiceFormModal";
import { INVOICE_STATUSES, STATUS_COLORS, STATUS_LABELS, type CourierInvoiceListItem, type InvoiceFilters } from "../../types";

const { RangePicker } = DatePicker;

interface Props {
  courierOptions: { value: string; label: string }[];
}

export default function InvoicesTab({ courierOptions }: Props) {
  const navigate = useNavigate();
  const [formOpen, setFormOpen] = useState(false);
  const [filters, setFilters] = useState<InvoiceFilters>({ page: 1, limit: 20 });
  const { data, isLoading } = useCourierInvoices(filters);
  const deleteInvoice = useDeleteCourierInvoice();
  const invoices = data?.invoices ?? [];

  function handleDelete(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    deleteInvoice.mutate(id, {
      onSuccess: () => toast.success("Invoice deleted"),
      onError: (err: any) => toast.error(err?.response?.data?.error || err?.message || "Delete failed"),
    });
  }

  const columns: ResponsiveColumnsType<CourierInvoiceListItem> = [
    {
      title: "Courier",
      key: "courier",
      mobileTitle: true,
      render: (_: unknown, row: CourierInvoiceListItem) => (
        <div>
          <div className="font-medium text-sm text-foreground">{formatCourierDisplay(row.courierSlug)}</div>
          <div className="text-xs text-muted font-mono">{row.invoiceNumber}</div>
        </div>
      ),
    },
    {
      title: "Period",
      key: "period",
      render: (_: unknown, row: CourierInvoiceListItem) => (
        <span className="text-sm tabular-nums">
          {formatDate(row.periodFrom)} – {formatDate(row.periodTo)}
        </span>
      ),
    },
    {
      title: "Billed",
      dataIndex: "totalInvoiceAmount",
      key: "totalInvoiceAmount",
      render: (v: number) => <span className="font-semibold tabular-nums">{formatCurrency(v)}</span>,
      sorter: (a: CourierInvoiceListItem, b: CourierInvoiceListItem) => a.totalInvoiceAmount - b.totalInvoiceAmount,
    },
    {
      title: "Expected (from orders)",
      key: "expected",
      render: (_: unknown, row: CourierInvoiceListItem) => (
        <div>
          <span className="text-sm tabular-nums">{formatCurrency(row.expectedAmount)}</span>
          {row.difference !== 0 && (
            <div className={`text-xs tabular-nums ${row.difference > 0 ? "text-danger" : "text-success"}`}>
              {row.difference > 0 ? "+" : ""}{formatCurrency(row.difference)}
            </div>
          )}
        </div>
      ),
    },
    {
      title: "Paid",
      dataIndex: "paidAmount",
      key: "paidAmount",
      render: (v: number) => <span className="text-sm tabular-nums text-success">{formatCurrency(v)}</span>,
    },
    {
      title: "Outstanding",
      dataIndex: "outstanding",
      key: "outstanding",
      render: (v: number) => (
        <span className={`text-sm font-medium tabular-nums ${v > 0 ? "text-amber-600" : "text-muted"}`}>{formatCurrency(v)}</span>
      ),
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      render: (s: CourierInvoiceListItem["status"]) => <Tag color={STATUS_COLORS[s]}>{STATUS_LABELS[s]}</Tag>,
    },
    {
      title: "Action",
      key: "actions",
      width: 48,
      render: (_: unknown, row: CourierInvoiceListItem) => (
        <Popconfirm
          title="Delete invoice?"
          description="This invoice will be soft-deleted and hidden from all views."
          okText="Delete"
          okButtonProps={{ danger: true }}
          cancelText="Cancel"
          onConfirm={(e) => handleDelete(e as React.MouseEvent, row._id)}
          onPopupClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={(e) => e.stopPropagation()}
            className="p-1.5 rounded text-muted hover:text-danger hover:bg-danger/10 transition-colors"
            title="Delete invoice"
          >
            <Trash2 size={15} />
          </button>
        </Popconfirm>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          allowClear
          placeholder="Courier"
          style={{ width: 160 }}
          options={courierOptions}
          value={filters.courierSlug}
          onChange={(v) => setFilters((f) => ({ ...f, courierSlug: v ?? undefined, page: 1 }))}
        />
        <Select
          allowClear
          placeholder="Status"
          style={{ width: 170 }}
          options={INVOICE_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))}
          value={filters.status || undefined}
          onChange={(v) => setFilters((f) => ({ ...f, status: v ?? "", page: 1 }))}
        />
        <RangePicker
          onChange={(vals) =>
            setFilters((f) => ({
              ...f,
              from: vals?.[0] ? vals[0].format("YYYY-MM-DD") : undefined,
              to: vals?.[1] ? vals[1].format("YYYY-MM-DD") : undefined,
              page: 1,
            }))
          }
        />
        <Input.Search
          allowClear
          placeholder="Search invoice number"
          style={{ width: 220 }}
          onSearch={(v) => setFilters((f) => ({ ...f, search: v || undefined, page: 1 }))}
        />
        <Button type="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setFormOpen(true)} className="ml-auto">
          Record Invoice
        </Button>
      </div>
      {data && <span className="text-xs text-muted">{data.total} invoice{data.total !== 1 ? "s" : ""}</span>}

      <ResponsiveTable
        columns={columns}
        dataSource={invoices}
        rowKey="_id"
        loading={isLoading}
        onRow={(row: CourierInvoiceListItem) => ({ onClick: () => navigate(`/courier-billing/${row._id}`), style: { cursor: "pointer" } })}
        pagination={{
          current: filters.page ?? 1,
          pageSize: filters.limit ?? 20,
          total: data?.total ?? 0,
          onChange: (page, pageSize) => setFilters((f) => ({ ...f, page, limit: pageSize })),
        }}
        locale={{ emptyText: "No courier invoices recorded yet." }}
      />

      <InvoiceFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        courierOptions={courierOptions}
        onCreated={(id) => {
          setFormOpen(false);
          toast.success("Invoice recorded");
          navigate(`/courier-billing/${id}`);
        }}
      />
    </div>
  );
}
