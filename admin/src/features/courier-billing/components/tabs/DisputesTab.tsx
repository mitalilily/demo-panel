import { useNavigate } from "react-router-dom";
import { Button, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { formatCurrency, formatCourierDisplay, formatDate } from "@/lib/utils";
import { useAllInvoiceLines, useCourierInvoices, useSetInvoiceStatus } from "../../queries";
import { LINE_STATUS_COLORS, LINE_STATUS_LABELS, type CourierInvoiceLine, type CourierInvoiceListItem } from "../../types";

/** One row's own status mutation — a hook per row, same as any other list-row action. */
function ApproveButton({ invoiceId }: { invoiceId: string }) {
  const mutation = useSetInvoiceStatus(invoiceId);
  async function handleApprove() {
    try {
      await mutation.mutateAsync({ status: "approved" });
      toast.success("Invoice finance-approved");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Failed to approve";
      toast.error(msg);
    }
  }
  return (
    <Button size="small" type="primary" icon={<CheckCircle2 size={12} />} loading={mutation.isPending} onClick={handleApprove}>
      Approve
    </Button>
  );
}

/** Everything needing a decision right now: invoices waiting on final approval, disputed invoices, and unresolved AWB-level problems. */
export default function DisputesTab() {
  const navigate = useNavigate();
  const { data: pendingApproval, isLoading: pendingLoading } = useCourierInvoices({ status: "reconciled", limit: 100 });
  const { data: disputedInvoices, isLoading: invoicesLoading } = useCourierInvoices({ status: "disputed", limit: 100 });
  const { data: unmatched, isLoading: unmatchedLoading } = useAllInvoiceLines({ matchStatus: "unmatched", limit: 50 });
  const { data: duplicate, isLoading: duplicateLoading } = useAllInvoiceLines({ matchStatus: "duplicate", limit: 50 });
  const { data: mismatch, isLoading: mismatchLoading } = useAllInvoiceLines({ matchStatus: "rate_mismatch", limit: 50 });

  const problemLines = [...(unmatched?.lines ?? []), ...(duplicate?.lines ?? []), ...(mismatch?.lines ?? [])].filter((l) => !l.resolved);

  const invoiceLink = (row: CourierInvoiceListItem) => (
    <button className="text-primary hover:underline text-sm" onClick={() => navigate(`/courier-billing/${row._id}`)}>
      {formatCourierDisplay(row.courierSlug)} — {row.invoiceNumber}
    </button>
  );

  const pendingColumns: ColumnsType<CourierInvoiceListItem> = [
    { title: "Invoice", key: "invoice", render: (_: unknown, row: CourierInvoiceListItem) => invoiceLink(row) },
    { title: "Period", key: "period", render: (_: unknown, row: CourierInvoiceListItem) => `${formatDate(row.periodFrom)} – ${formatDate(row.periodTo)}` },
    { title: "Billed", dataIndex: "totalInvoiceAmount", render: (v: number) => formatCurrency(v) },
    { title: "Expected", dataIndex: "expectedAmount", render: (v: number) => formatCurrency(v) },
    {
      title: "",
      key: "action",
      render: (_: unknown, row: CourierInvoiceListItem) => <ApproveButton invoiceId={row._id} />,
    },
  ];

  const invoiceColumns: ColumnsType<CourierInvoiceListItem> = [
    { title: "Invoice", key: "invoice", render: (_: unknown, row: CourierInvoiceListItem) => invoiceLink(row) },
    { title: "Period", key: "period", render: (_: unknown, row: CourierInvoiceListItem) => `${formatDate(row.periodFrom)} – ${formatDate(row.periodTo)}` },
    { title: "Billed", dataIndex: "totalInvoiceAmount", render: (v: number) => formatCurrency(v) },
    { title: "Outstanding", dataIndex: "outstanding", render: (v: number) => formatCurrency(v) },
  ];

  const lineColumns: ColumnsType<CourierInvoiceLine> = [
    {
      title: "Invoice",
      key: "invoice",
      render: (_: unknown, row: CourierInvoiceLine) => (
        <button className="text-primary hover:underline text-sm" onClick={() => navigate(`/courier-billing/${row.invoiceId}`)}>
          {row.invoiceNumber ?? row.invoiceId.slice(-6)}
        </button>
      ),
    },
    { title: "AWB", dataIndex: "awbNumber", render: (v: string) => <span className="font-mono text-xs">{v}</span> },
    { title: "Billed", dataIndex: "billedAmount", render: (v: number) => formatCurrency(v) },
    { title: "Diff", dataIndex: "discrepancyAmount", render: (v: number) => <span className={v > 0 ? "text-danger" : "text-muted"}>{formatCurrency(v)}</span> },
    { title: "Status", dataIndex: "matchStatus", render: (s: CourierInvoiceLine["matchStatus"]) => <Tag color={LINE_STATUS_COLORS[s]}>{LINE_STATUS_LABELS[s]}</Tag> },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
          <CheckCircle2 size={14} className="text-primary" /> Pending Final Approval
        </h3>
        <Table
          columns={pendingColumns}
          dataSource={pendingApproval?.invoices ?? []}
          rowKey="_id"
          loading={pendingLoading}
          size="small"
          pagination={false}
          locale={{ emptyText: "Nothing waiting on approval." }}
        />
      </div>
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
          <AlertTriangle size={14} className="text-danger" /> Disputed Invoices
        </h3>
        <Table
          columns={invoiceColumns}
          dataSource={disputedInvoices?.invoices ?? []}
          rowKey="_id"
          loading={invoicesLoading}
          size="small"
          pagination={false}
          locale={{ emptyText: "No disputed invoices." }}
        />
      </div>
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
          <AlertTriangle size={14} className="text-amber-600" /> Unresolved AWB Problems
        </h3>
        <Table
          columns={lineColumns}
          dataSource={problemLines}
          rowKey="_id"
          loading={unmatchedLoading || duplicateLoading || mismatchLoading}
          size="small"
          pagination={{ pageSize: 20 }}
          locale={{ emptyText: "Nothing unresolved." }}
        />
      </div>
    </div>
  );
}
