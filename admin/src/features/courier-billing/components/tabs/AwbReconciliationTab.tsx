import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Select, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { CheckCircle2, FileUp } from "lucide-react";
import { toast } from "sonner";
import { formatCurrency, formatCourierDisplay } from "@/lib/utils";
import { useAllInvoiceLines, useCourierInvoices, useResolveAnyLine } from "../../queries";
import UploadLinesModal from "../UploadLinesModal";
import { LINE_STATUS_COLORS, LINE_STATUS_LABELS, type CourierInvoiceLine } from "../../types";

interface Props {
  courierOptions: { value: string; label: string }[];
}

/**
 * Company-wide AWB matching — "AWB Reconciliation" / "AWB Matching" / "Rate
 * Differences" / "Duplicate Billing" / "Upload Courier Bill" in one place.
 * Picking an invoice and clicking Upload does the matching right here;
 * every row also links back to its invoice for the fuller detail view.
 */
export default function AwbReconciliationTab({ courierOptions }: Props) {
  const navigate = useNavigate();
  const [matchStatus, setMatchStatus] = useState<string | undefined>(undefined);
  const [courierSlug, setCourierSlug] = useState<string | undefined>(undefined);
  const { data, isLoading } = useAllInvoiceLines({ matchStatus, courierSlug, limit: 100 });
  const resolve = useResolveAnyLine();

  const { data: invoicesData } = useCourierInvoices({ limit: 200 });
  const [uploadInvoiceId, setUploadInvoiceId] = useState<string | undefined>(undefined);
  const [uploadOpen, setUploadOpen] = useState(false);

  const invoiceOptions = (invoicesData?.invoices ?? []).map((inv) => ({
    value: inv._id,
    label: `${formatCourierDisplay(inv.courierSlug)} — ${inv.invoiceNumber}`,
  }));

  async function handleResolve(line: CourierInvoiceLine) {
    try {
      await resolve.mutateAsync({ invoiceId: line.invoiceId, lineId: line._id, notes: "Resolved" });
      toast.success("Line marked resolved");
    } catch {
      toast.error("Failed to resolve line");
    }
  }

  const columns: ColumnsType<CourierInvoiceLine> = [
    {
      title: "Invoice",
      key: "invoice",
      render: (_: unknown, row: CourierInvoiceLine) => (
        <button className="text-primary hover:underline text-sm" onClick={() => navigate(`/courier-billing/${row.invoiceId}`)}>
          {row.invoiceNumber ?? row.invoiceId.slice(-6)}
        </button>
      ),
    },
    { title: "Courier", dataIndex: "courierSlug", render: (v: string) => formatCourierDisplay(v) },
    { title: "AWB", dataIndex: "awbNumber", render: (v: string) => <span className="font-mono text-xs">{v}</span> },
    { title: "Order", dataIndex: "orderNumber", render: (v: string | null) => v || <span className="text-muted">—</span> },
    { title: "Billed", dataIndex: "billedAmount", render: (v: number) => formatCurrency(v) },
    { title: "Expected", dataIndex: "expectedAmount", render: (v: number | null) => (v !== null ? formatCurrency(v) : <span className="text-muted">—</span>) },
    {
      title: "Diff",
      dataIndex: "discrepancyAmount",
      render: (v: number) => <span className={v > 0 ? "text-danger" : v < 0 ? "text-success" : "text-muted"}>{formatCurrency(v)}</span>,
    },
    {
      title: "Status",
      dataIndex: "matchStatus",
      render: (s: CourierInvoiceLine["matchStatus"]) => <Tag color={LINE_STATUS_COLORS[s]}>{LINE_STATUS_LABELS[s]}</Tag>,
    },
    {
      title: "",
      key: "action",
      render: (_: unknown, row: CourierInvoiceLine) =>
        row.matchStatus !== "matched" && !row.resolved ? (
          <Button size="small" loading={resolve.isPending} onClick={() => handleResolve(row)}>
            Resolve
          </Button>
        ) : row.resolved ? (
          <span className="text-xs text-success flex items-center gap-1"><CheckCircle2 size={12} /> Resolved</span>
        ) : null,
    },
  ];

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        Upload a courier's shipment-level file (CSV or Excel) and every AWB in it is matched against our order records —
        duplicates, unmatched AWBs, and rate or weight differences are flagged automatically.
      </p>

      {/* Upload Courier Bill — pick the invoice it belongs to, right here */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border-light bg-surface-muted px-3 py-2.5">
        <span className="text-xs font-medium text-foreground shrink-0">Upload Courier Bill:</span>
        <Select
          showSearch
          placeholder="Pick the invoice this shipment file belongs to"
          style={{ width: 320 }}
          options={invoiceOptions}
          optionFilterProp="label"
          value={uploadInvoiceId}
          onChange={setUploadInvoiceId}
        />
        <Button type="primary" size="small" icon={<FileUp size={13} />} disabled={!uploadInvoiceId} onClick={() => setUploadOpen(true)}>
          Upload
        </Button>
        {invoiceOptions.length === 0 && <span className="text-xs text-muted">Record an invoice first under Courier Invoices.</span>}
      </div>

      <div className="flex flex-wrap gap-2">
        <Select
          allowClear
          placeholder="All statuses"
          style={{ width: 180 }}
          value={matchStatus}
          onChange={setMatchStatus}
          options={[
            { value: "unmatched", label: "Unmatched" },
            { value: "duplicate", label: "Duplicate Billing" },
            { value: "rate_mismatch", label: "Rate Mismatch" },
            { value: "weight_mismatch", label: "Weight Mismatch" },
            { value: "matched", label: "Matched" },
          ]}
        />
        <Select allowClear placeholder="Courier" style={{ width: 160 }} value={courierSlug} onChange={setCourierSlug} options={courierOptions} />
      </div>
      <Table
        columns={columns}
        dataSource={data?.lines ?? []}
        rowKey="_id"
        loading={isLoading}
        size="small"
        pagination={{ pageSize: 50, total: data?.total ?? 0 }}
        locale={{ emptyText: "No AWB lines uploaded yet. Pick an invoice above and upload its shipment file to start matching." }}
      />

      {uploadInvoiceId && (
        <UploadLinesModal open={uploadOpen} onClose={() => setUploadOpen(false)} invoiceId={uploadInvoiceId} />
      )}
    </div>
  );
}
