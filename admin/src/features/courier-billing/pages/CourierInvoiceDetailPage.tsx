import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Alert, Button, Popconfirm, Select, Spin, Table, Tag, Upload } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  ArrowLeft,
  CheckCircle2,
  FileUp,
  Paperclip,
  Pencil,
  Receipt,
  RefreshCw,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import PageHeader from "@/components/common/PageHeader";
import { MessageAttachment } from "@/components/common/MessageAttachment";
import { PendingFileChip } from "@/components/common/PendingFileChip";
import { formatCurrency, formatCourierDisplay, formatDate, formatDateTime } from "@/lib/utils";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { useCouriers } from "@/features/couriers/queries";
import { courierBillingApi } from "../api";
import {
  useCourierInvoice,
  useDeleteCourierInvoice,
  useDeleteInvoiceBill,
  useDeleteInvoicePayment,
  useDeleteInvoiceDocument,
  useUploadInvoiceDocuments,
  useInvoiceLines,
  useRecomputeExpected,
  useResolveInvoiceLine,
  useSetInvoiceStatus,
} from "../queries";
import InvoiceFormModal from "../components/InvoiceFormModal";
import RecordPaymentModal from "../components/RecordPaymentModal";
import EditPaymentModal from "../components/EditPaymentModal";
import DisputeModal from "../components/DisputeModal";
import CreditNoteModal from "../components/CreditNoteModal";
import UploadLinesModal from "../components/UploadLinesModal";
import {
  LINE_STATUS_COLORS,
  LINE_STATUS_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
  type CourierInvoiceLine,
  type InvoiceAttachment,
  type InvoicePayment,
  type InvoiceStatus,
} from "../types";

const STATUS_FLOW: InvoiceStatus[] = ["uploaded", "reconciled", "approved", "payment_scheduled", "paid"];

function AmountRow({ label, value, bold, muted }: { label: string; value: number; bold?: boolean; muted?: boolean }) {
  return (
    <div className={`flex items-center justify-between py-1 text-sm ${bold ? "font-semibold text-foreground" : muted ? "text-muted" : "text-foreground"}`}>
      <span>{label}</span>
      <span className="tabular-nums">{formatCurrency(value)}</span>
    </div>
  );
}

export default function CourierInvoiceDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const canManage = useCan(PERMISSIONS.COURIER_BILLING_MANAGE);

  const { data, isLoading } = useCourierInvoice(id);
  const { data: couriersData } = useCouriers({ limit: 200 });
  const recomputeMutation = useRecomputeExpected(id);
  const statusMutation = useSetInvoiceStatus(id);
  const deleteMutation = useDeleteCourierInvoice();
  const deletePaymentMutation = useDeleteInvoicePayment(id);
  const deleteBillMutation = useDeleteInvoiceBill(id);
  const uploadDocsMutation = useUploadInvoiceDocuments(id);
  const deleteDocMutation = useDeleteInvoiceDocument(id);

  const [editOpen, setEditOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [editPayment, setEditPayment] = useState<{ index: number; payment: InvoicePayment } | null>(null);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [creditNoteOpen, setCreditNoteOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [lineFilter, setLineFilter] = useState<string | undefined>(undefined);
  const [docFiles, setDocFiles] = useState<File[]>([]);

  const { data: linesData, isLoading: linesLoading } = useInvoiceLines(id, { matchStatus: lineFilter, limit: 200 });
  const resolveLine = useResolveInvoiceLine(id);

  const courierOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of couriersData?.couriers ?? []) {
      const family = c.serviceProvider.split("_")[0];
      if (!seen.has(family)) seen.set(family, formatCourierDisplay(family));
    }
    return [...seen.entries()].map(([value, label]) => ({ value, label }));
  }, [couriersData]);


  if (!canManage) {
    return <Alert type="warning" showIcon message="You don't have permission to access Courier Billing." />;
  }
  if (isLoading) return <div className="flex justify-center p-12"><Spin /></div>;
  if (!data) return <Alert type="error" message="Invoice not found" />;

  const invoice = data.invoice;
  const stepIndex = STATUS_FLOW.indexOf(invoice.status === "disputed" ? "uploaded" : invoice.status);
  const isDisputed = invoice.status === "disputed";
  const editable = ["uploaded", "reconciled", "disputed"].includes(invoice.status);
  const deletable = invoice.status === "uploaded" && invoice.payments.length === 0;

  async function handleStatusChange(next: InvoiceStatus) {
    try {
      await statusMutation.mutateAsync({ status: next });
      toast.success(`Marked ${STATUS_LABELS[next]}`);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Failed to update status";
      toast.error(msg);
    }
  }

  async function handleRecompute() {
    try {
      await recomputeMutation.mutateAsync();
      toast.success("Expected cost recomputed from current order data");
    } catch {
      toast.error("Failed to recompute");
    }
  }

  async function handleDelete() {
    try {
      await deleteMutation.mutateAsync(id);
      toast.success("Invoice deleted");
      navigate("/courier-billing");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Failed to delete";
      toast.error(msg);
    }
  }

  async function handleResolveLine(line: CourierInvoiceLine) {
    try {
      await resolveLine.mutateAsync({ lineId: line._id, notes: "Resolved" });
      toast.success("Line marked resolved");
    } catch {
      toast.error("Failed to resolve line");
    }
  }

  const paymentColumns: ColumnsType<InvoicePayment & { _index: number }> = [
    { title: "Date", dataIndex: "date", render: (d: string) => formatDate(d), width: 110 },
    { title: "Amount", dataIndex: "amount", render: (v: number) => <span className="font-semibold tabular-nums">{formatCurrency(v)}</span> },
    { title: "Bank", dataIndex: "bankName", render: (v: string) => v || "—" },
    { title: "Reference", dataIndex: "reference", render: (v: string) => v || "—" },
    { title: "Recorded By", dataIndex: "recordedByName" },
    { title: "Recorded At", dataIndex: "recordedAt", render: (d: string) => formatDateTime(d) },
    {
      title: "",
      key: "actions",
      width: 70,
      render: (_: unknown, row: InvoicePayment & { _index: number }) => (
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="p-1 text-muted hover:text-primary"
            title="Edit payment"
            onClick={() => setEditPayment({ index: row._index, payment: row })}
          >
            <Pencil size={13} />
          </button>
          <Popconfirm
            title="Remove this payment entry?"
            description="This will recalculate the paid amount and revert the invoice status if needed."
            okText="Remove"
            okButtonProps={{ danger: true, loading: deletePaymentMutation.isPending }}
            onConfirm={() =>
              deletePaymentMutation.mutate(row._index, {
                onSuccess: () => toast.success("Payment removed"),
                onError: (err: unknown) => {
                  const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Failed to remove payment";
                  toast.error(msg);
                },
              })
            }
          >
            <button type="button" className="p-1 text-muted hover:text-danger" title="Remove payment">
              <Trash2 size={14} />
            </button>
          </Popconfirm>
        </div>
      ),
    },
  ];

  const lineColumns: ColumnsType<CourierInvoiceLine> = [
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
          <Button size="small" onClick={() => handleResolveLine(row)} loading={resolveLine.isPending}>
            Resolve
          </Button>
        ) : row.resolved ? (
          <span className="text-xs text-success flex items-center gap-1"><CheckCircle2 size={12} /> Resolved</span>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <button
        onClick={() => navigate("/courier-billing")}
        className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground transition-colors"
      >
        <ArrowLeft size={14} /> Back to Courier Billing
      </button>

      <PageHeader
        icon={Receipt}
        title={`${formatCourierDisplay(invoice.courierSlug)} — ${invoice.invoiceNumber}`}
        subtitle={`${formatDate(invoice.periodFrom)} – ${formatDate(invoice.periodTo)}`}
        titleExtra={<Tag color={STATUS_COLORS[invoice.status]} className="text-sm px-2.5 py-0.5">{STATUS_LABELS[invoice.status]}</Tag>}
      />

      {/* Workflow stepper */}
      {!isDisputed ? (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {STATUS_FLOW.map((s, i) => (
            <div key={s} className="flex items-center gap-1.5 shrink-0">
              <div
                className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                  i < stepIndex ? "bg-success/15 text-success" : i === stepIndex ? "bg-primary text-white" : "bg-surface-muted text-muted"
                }`}
              >
                {i < stepIndex && <CheckCircle2 size={12} />}
                {STATUS_LABELS[s]}
              </div>
              {i < STATUS_FLOW.length - 1 && <div className="w-4 h-px bg-border-light" />}
            </div>
          ))}
        </div>
      ) : (
        <Alert type="error" showIcon message="Disputed" description={invoice.disputeReason || "No reason recorded."} />
      )}

      {/* Action buttons based on current status */}
      <div className="flex flex-wrap gap-2">
        {invoice.status === "uploaded" && (
          <>
            <Button type="primary" icon={<CheckCircle2 size={14} />} loading={statusMutation.isPending} onClick={() => handleStatusChange("reconciled")}>
              Mark Reconciled
            </Button>
            <Button danger onClick={() => setDisputeOpen(true)}>Dispute</Button>
          </>
        )}
        {invoice.status === "reconciled" && (
          <>
            <Button type="primary" icon={<CheckCircle2 size={14} />} loading={statusMutation.isPending} onClick={() => handleStatusChange("approved")}>
              Finance Approve
            </Button>
            <Button danger onClick={() => setDisputeOpen(true)}>Dispute</Button>
          </>
        )}
        {invoice.status === "disputed" && (
          <>
            <Button type="primary" loading={statusMutation.isPending} onClick={() => handleStatusChange("reconciled")}>
              Resolved — Back to Reconciled
            </Button>
            <Button loading={statusMutation.isPending} onClick={() => handleStatusChange("approved")}>
              Resolved — Approve Directly
            </Button>
            <Button onClick={() => setCreditNoteOpen(true)}>Record Credit Note</Button>
          </>
        )}
        {invoice.status === "approved" && (
          <>
            <Button type="primary" icon={<Wallet size={14} />} onClick={() => setPaymentOpen(true)}>
              Record Payment
            </Button>
            <Button loading={statusMutation.isPending} onClick={() => handleStatusChange("payment_scheduled")}>
              Schedule Payment
            </Button>
            <Button onClick={() => setCreditNoteOpen(true)}>Record Credit Note</Button>
            <Button danger onClick={() => setDisputeOpen(true)}>Dispute</Button>
          </>
        )}
        {invoice.status === "payment_scheduled" && (
          <>
            <Button type="primary" icon={<Wallet size={14} />} onClick={() => setPaymentOpen(true)}>
              Record Payment
            </Button>
            <Button onClick={() => setCreditNoteOpen(true)}>Record Credit Note</Button>
            <Button danger onClick={() => setDisputeOpen(true)}>Dispute</Button>
          </>
        )}
        {invoice.status === "paid" && <Alert type="success" showIcon message="Fully paid" className="w-full" />}

        <Button icon={<RefreshCw size={14} />} loading={recomputeMutation.isPending} onClick={handleRecompute}>
          Recompute Expected
        </Button>
        <Button icon={<FileUp size={14} />} onClick={() => setUploadOpen(true)}>
          Upload Shipment File
        </Button>
        {editable && (
          <Button icon={<Pencil size={14} />} onClick={() => setEditOpen(true)}>
            Edit
          </Button>
        )}
        {deletable && (
          <Popconfirm title="Delete this invoice?" onConfirm={handleDelete} okText="Delete" okButtonProps={{ danger: true }}>
            <Button danger icon={<Trash2 size={14} />}>Delete</Button>
          </Popconfirm>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Billed breakdown */}
        <div className="rounded-xl border border-border-light p-4">
          <h3 className="text-sm font-semibold text-foreground mb-3">Courier's Billed Amount</h3>
          <AmountRow
            label={`Taxable Amount (${formatCurrency(invoice.baseFreight)} × ${invoice.shipmentsBilled})`}
            value={invoice.baseFreight * invoice.shipmentsBilled}
          />
          <AmountRow label="FSC" value={invoice.fscAmount} />
          <AmountRow label="DPH" value={invoice.dphAmount} />
          <AmountRow label="Other Charges" value={invoice.otherCharges} />
          <AmountRow label="COD Handling Charges" value={invoice.codCharges} />
          <div className="h-px bg-border-light my-2" />
          <AmountRow label="Total Taxable Amount" value={invoice.taxableAmount} bold />
          {invoice.discount > 0 && <AmountRow label="Discount" value={-invoice.discount} muted />}
          {invoice.taxType === "intra" ? (
            <>
              <AmountRow label={`CGST (${invoice.cgstPercent}%)`} value={invoice.cgstAmount} />
              <AmountRow label={`SGST (${invoice.sgstPercent}%)`} value={invoice.sgstAmount} />
            </>
          ) : (
            <AmountRow label={`IGST (${invoice.igstPercent}%)`} value={invoice.igstAmount} />
          )}
          {invoice.roundOff !== 0 && <AmountRow label="Round Off" value={invoice.roundOff} muted />}
          <div className="h-px bg-border-light my-2" />
          <AmountRow label="Total Invoice Amount" value={invoice.totalInvoiceAmount} bold />
          {invoice.creditedAmount > 0 && <AmountRow label="Credited back" value={-invoice.creditedAmount} muted />}
          {invoice.creditedAmount > 0 && <AmountRow label="Net Payable" value={invoice.netPayable} bold />}
          {invoice.shipmentsBilled > 0 && (
            <p className="text-xs text-muted mt-2">Courier's invoice states {invoice.shipmentsBilled.toLocaleString("en-IN")} shipments.</p>
          )}

          <div className="h-px bg-border-light my-2" />
          <p className="text-xs font-medium text-foreground mb-2">Supporting Documents</p>
          {/* Legacy single bill */}
          {invoice.billAttachment && (
            <div className="flex items-center gap-2 mb-1.5">
              <MessageAttachment path={courierBillingApi.billPath(invoice._id)} name={invoice.billAttachment.name} contentType={invoice.billAttachment.contentType} size={invoice.billAttachment.size} />
              <Popconfirm title="Remove?" onConfirm={() => deleteBillMutation.mutate(undefined, { onSuccess: () => toast.success("Removed") })} okText="Remove" okButtonProps={{ danger: true, loading: deleteBillMutation.isPending }}>
                <button type="button" className="p-0.5 text-muted hover:text-danger shrink-0"><X className="w-3.5 h-3.5" /></button>
              </Popconfirm>
            </div>
          )}
          {/* Multi-attachments */}
          {(invoice.billAttachments ?? []).map((doc: InvoiceAttachment, i: number) => (
            <div key={i} className="flex items-center gap-2 mb-1.5">
              <MessageAttachment path={courierBillingApi.documentPath(invoice._id, i)} name={doc.name} contentType={doc.contentType} size={doc.size} />
              <Popconfirm title="Remove?" onConfirm={() => deleteDocMutation.mutate(i, { onSuccess: () => toast.success("Removed") })} okText="Remove" okButtonProps={{ danger: true, loading: deleteDocMutation.isPending }}>
                <button type="button" className="p-0.5 text-muted hover:text-danger shrink-0"><X className="w-3.5 h-3.5" /></button>
              </Popconfirm>
            </div>
          ))}
          {/* Pending files picked in this session */}
          {docFiles.map((f, i) => (
            <div key={i} className="mb-1">
              <PendingFileChip file={f} onRemove={() => setDocFiles((prev) => prev.filter((_, idx) => idx !== i))} />
            </div>
          ))}
          {docFiles.length > 0 && (
            <Button size="small" type="primary" loading={uploadDocsMutation.isPending} className="mt-1 mb-2"
              onClick={() => uploadDocsMutation.mutate(docFiles, { onSuccess: () => { toast.success(`${docFiles.length} document(s) uploaded`); setDocFiles([]); }, onError: () => toast.error("Upload failed") })}>
              Upload {docFiles.length} file{docFiles.length > 1 ? "s" : ""}
            </Button>
          )}
          <Upload.Dragger multiple beforeUpload={(f) => { if (f.size > 20 * 1024 * 1024) { toast.error(`${f.name} exceeds 20 MB`); return Upload.LIST_IGNORE; } setDocFiles((prev) => [...prev, f]); return Upload.LIST_IGNORE; }} showUploadList={false} className="block mt-1">
            <div className="flex items-center justify-center gap-2 py-1 text-sm text-muted">
              <Paperclip size={15} />
              <span>Attach documents — any type (PDF, Excel, CSV, image, etc.), up to 20 MB each</span>
            </div>
          </Upload.Dragger>
        </div>

        {/* Expected vs billed */}
        <div className="rounded-xl border border-border-light p-4">
          <div className="flex items-center gap-1.5 mb-3">
            <Sparkles size={14} className="text-primary" />
            <h3 className="text-sm font-semibold text-foreground">Expected (computed live from our orders)</h3>
          </div>
          <AmountRow label="Shipments on record" value={invoice.expectedShipments} muted />
          {invoice.expectedShipments > invoice.expectedCostedShipments && (
            <p className="text-xs text-amber-600 mb-1">
              {invoice.expectedShipments - invoice.expectedCostedShipments} of these have no rate on file in the Courier Rate Card
              and are excluded from the expected amount below.
            </p>
          )}
          <AmountRow label="Expected Amount (incl. GST)" value={invoice.expectedAmount} bold />
          <div className="h-px bg-border-light my-2" />
          <AmountRow label="Billed − Expected" value={invoice.difference} bold />
          <p className={`text-xs mt-1 ${invoice.difference > 0 ? "text-danger" : invoice.difference < 0 ? "text-success" : "text-muted"}`}>
            {invoice.difference > 0
              ? "The courier billed more than we expect to owe."
              : invoice.difference < 0
                ? "The courier billed less than we expect to owe."
                : "Billed amount matches what we expect to owe."}
          </p>
          <p className="text-xs text-muted mt-2">Last computed {formatDateTime(invoice.expectedComputedAt)}.</p>
        </div>
      </div>

      {/* AWB-level reconciliation */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-2">
          <h3 className="text-sm font-semibold text-foreground">AWB Reconciliation</h3>
          {invoice.linesUploadedAt && (
            <Select
              size="small"
              style={{ width: 170 }}
              allowClear
              placeholder="All statuses"
              value={lineFilter}
              onChange={setLineFilter}
              options={[
                { value: "matched", label: `Matched (${invoice.lineCounts.matched})` },
                { value: "rate_mismatch", label: `Rate Mismatch (${invoice.lineCounts.rateMismatch})` },
                { value: "weight_mismatch", label: `Weight Mismatch (${invoice.lineCounts.weightMismatch})` },
                { value: "unmatched", label: `Unmatched (${invoice.lineCounts.unmatched})` },
                { value: "duplicate", label: `Duplicate (${invoice.lineCounts.duplicate})` },
              ]}
            />
          )}
        </div>
        {!invoice.linesUploadedAt ? (
          <div className="rounded-xl border border-dashed border-border-light p-6 text-center">
            <p className="text-sm text-muted">No shipment file uploaded yet for AWB-level matching.</p>
            <Button className="mt-2" icon={<FileUp size={14} />} onClick={() => setUploadOpen(true)}>
              Upload Shipment File
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2 mb-2 text-xs">
              <span className="text-muted">Billed total in file: <strong className="text-foreground">{formatCurrency(invoice.linesBilledTotal)}</strong></span>
              <span className="text-muted">· Expected total: <strong className="text-foreground">{formatCurrency(invoice.linesExpectedTotal)}</strong></span>
              <span className="text-muted">· Uploaded {formatDateTime(invoice.linesUploadedAt)}</span>
            </div>
            <Table columns={lineColumns} dataSource={linesData?.lines ?? []} rowKey="_id" loading={linesLoading} size="small" pagination={false} />
          </>
        )}
      </div>

      {/* Payment register */}
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-2">Payment Register</h3>
        <Table
          columns={paymentColumns}
          dataSource={invoice.payments.map((p, i) => ({ ...p, _index: i }))}
          rowKey={(p) => p.recordedAt}
          pagination={false}
          size="small"
          locale={{ emptyText: "No payments recorded yet" }}
        />
        <div className="flex items-center justify-end gap-6 mt-2 text-sm">
          <span className="text-muted">Paid: <span className="font-semibold text-success tabular-nums">{formatCurrency(invoice.paidAmount)}</span></span>
          <span className="text-muted">Outstanding: <span className="font-semibold text-amber-600 tabular-nums">{formatCurrency(invoice.outstanding)}</span></span>
        </div>
      </div>

      {/* Credit notes */}
      {invoice.creditNotes.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-foreground mb-2">Credit Notes</h3>
          <Table
            columns={[
              { title: "Date", dataIndex: "date", render: (d: string) => formatDate(d), width: 110 },
              { title: "Amount", dataIndex: "amount", render: (v: number) => formatCurrency(v) },
              { title: "Reason", dataIndex: "reason" },
              { title: "Reference", dataIndex: "reference", render: (v: string) => v || "—" },
              { title: "Recorded By", dataIndex: "recordedByName" },
            ]}
            dataSource={invoice.creditNotes}
            rowKey={(c) => c.recordedAt}
            pagination={false}
            size="small"
          />
        </div>
      )}

      {invoice.notes && (
        <div className="rounded-xl border border-border-light p-4">
          <h3 className="text-sm font-semibold text-foreground mb-1">Notes</h3>
          <p className="text-sm text-muted whitespace-pre-wrap">{invoice.notes}</p>
        </div>
      )}

      <InvoiceFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        courierOptions={courierOptions}
        existing={invoice}
        onCreated={() => setEditOpen(false)}
      />
      <RecordPaymentModal open={paymentOpen} onClose={() => setPaymentOpen(false)} invoiceId={id} outstanding={invoice.outstanding} />
      {editPayment && (
        <EditPaymentModal
          open={!!editPayment}
          onClose={() => setEditPayment(null)}
          invoiceId={id}
          paymentIndex={editPayment.index}
          existing={editPayment.payment}
          maxAmount={Math.round((invoice.netPayable - (invoice.paidAmount - editPayment.payment.amount)) * 100) / 100}
        />
      )}
      <DisputeModal open={disputeOpen} onClose={() => setDisputeOpen(false)} invoiceId={id} />
      <CreditNoteModal open={creditNoteOpen} onClose={() => setCreditNoteOpen(false)} invoiceId={id} />
      <UploadLinesModal open={uploadOpen} onClose={() => setUploadOpen(false)} invoiceId={id} />
    </div>
  );
}
