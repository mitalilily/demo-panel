import { useMemo } from "react";
import { Button, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { Download } from "lucide-react";
import { formatCurrency, formatCourierDisplay } from "@/lib/utils";
import { useCourierInvoices, useExportCourierInvoices } from "../../queries";
import { STATUS_COLORS, STATUS_LABELS, type InvoiceStatus } from "../../types";

interface ByStatusRow { status: InvoiceStatus; count: number; billed: number; paid: number }
interface ByCourierRow { courier: string; count: number; billed: number; paid: number; outstanding: number }

/** Billing Reports: export the invoice register, plus a quick breakdown by status and by courier. */
export default function ReportsTab() {
  const { data, isLoading } = useCourierInvoices({ page: 1, limit: 1000 });
  const exportMutation = useExportCourierInvoices();

  const byStatus = useMemo<ByStatusRow[]>(() => {
    const map = new Map<InvoiceStatus, ByStatusRow>();
    for (const inv of data?.invoices ?? []) {
      const row = map.get(inv.status) ?? { status: inv.status, count: 0, billed: 0, paid: 0 };
      row.count += 1;
      row.billed += inv.totalInvoiceAmount;
      row.paid += inv.paidAmount;
      map.set(inv.status, row);
    }
    return [...map.values()].sort((a, b) => b.billed - a.billed);
  }, [data]);

  const byCourier = useMemo<ByCourierRow[]>(() => {
    const map = new Map<string, ByCourierRow>();
    for (const inv of data?.invoices ?? []) {
      const row = map.get(inv.courierSlug) ?? { courier: inv.courierSlug, count: 0, billed: 0, paid: 0, outstanding: 0 };
      row.count += 1;
      row.billed += inv.totalInvoiceAmount;
      row.paid += inv.paidAmount;
      row.outstanding += inv.outstanding;
      map.set(inv.courierSlug, row);
    }
    return [...map.values()].sort((a, b) => b.billed - a.billed);
  }, [data]);

  const statusColumns: ColumnsType<ByStatusRow> = [
    { title: "Status", dataIndex: "status", render: (s: InvoiceStatus) => <Tag color={STATUS_COLORS[s]}>{STATUS_LABELS[s]}</Tag> },
    { title: "Invoices", dataIndex: "count" },
    { title: "Billed", dataIndex: "billed", render: (v: number) => formatCurrency(v) },
    { title: "Paid", dataIndex: "paid", render: (v: number) => formatCurrency(v) },
  ];

  const courierColumns: ColumnsType<ByCourierRow> = [
    { title: "Courier", dataIndex: "courier", render: (v: string) => formatCourierDisplay(v) },
    { title: "Invoices", dataIndex: "count" },
    { title: "Billed", dataIndex: "billed", render: (v: number) => formatCurrency(v) },
    { title: "Paid", dataIndex: "paid", render: (v: number) => formatCurrency(v) },
    { title: "Outstanding", dataIndex: "outstanding", render: (v: number) => formatCurrency(v) },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border-light p-4 flex items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Export Invoice Register</h3>
          <p className="text-xs text-muted mt-0.5">Downloads every courier invoice (courier, period, billed, expected, paid, outstanding) as a CSV.</p>
        </div>
        <Button type="primary" icon={<Download size={14} />} loading={exportMutation.isPending} onClick={() => exportMutation.mutate({})}>
          Export CSV
        </Button>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-foreground mb-2">By Status</h3>
        <Table columns={statusColumns} dataSource={byStatus} rowKey="status" loading={isLoading} size="small" pagination={false} />
      </div>

      <div>
        <h3 className="text-sm font-semibold text-foreground mb-2">By Courier</h3>
        <Table columns={courierColumns} dataSource={byCourier} rowKey="courier" loading={isLoading} size="small" pagination={false} />
      </div>
    </div>
  );
}
