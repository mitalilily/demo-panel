import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Select, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { Plus } from "lucide-react";
import { formatCurrency, formatCourierDisplay, formatDate } from "@/lib/utils";
import { useAllCreditNotes, useCourierInvoices } from "../../queries";
import CreditNoteModal from "../CreditNoteModal";
import type { CreditNoteRow } from "../../types";

interface Props {
  courierOptions: { value: string; label: string }[];
}

/** Every credit note recorded against every courier invoice, in one register — and a way to add one. */
export default function CreditNotesTab({ courierOptions }: Props) {
  const navigate = useNavigate();
  const [courierSlug, setCourierSlug] = useState<string | undefined>(undefined);
  const { data, isLoading } = useAllCreditNotes({ courierSlug, limit: 100 });

  const { data: invoicesData } = useCourierInvoices({ limit: 200 });
  const [targetInvoiceId, setTargetInvoiceId] = useState<string | undefined>(undefined);
  const [modalOpen, setModalOpen] = useState(false);

  const invoiceOptions = (invoicesData?.invoices ?? [])
    .filter((inv) => inv.status !== "uploaded")
    .map((inv) => ({ value: inv._id, label: `${formatCourierDisplay(inv.courierSlug)} — ${inv.invoiceNumber}` }));

  const totalCredited = (data?.creditNotes ?? []).reduce((n, c) => n + c.amount, 0);

  const columns: ColumnsType<CreditNoteRow> = [
    { title: "Date", dataIndex: "date", render: (d: string) => formatDate(d), width: 110 },
    {
      title: "Invoice",
      key: "invoice",
      render: (_: unknown, row: CreditNoteRow) => (
        <button className="text-primary hover:underline text-sm" onClick={() => navigate(`/courier-billing/${row.invoiceId}`)}>
          {row.invoiceNumber}
        </button>
      ),
    },
    { title: "Courier", dataIndex: "courierSlug", render: (v: string) => formatCourierDisplay(v) },
    { title: "Amount", dataIndex: "amount", render: (v: number) => <span className="font-semibold tabular-nums">{formatCurrency(v)}</span> },
    { title: "Reason", dataIndex: "reason" },
    { title: "Reference", dataIndex: "reference", render: (v: string) => v || "—" },
    { title: "Recorded By", dataIndex: "recordedByName" },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border-light bg-surface-muted px-3 py-2.5">
        <span className="text-xs font-medium text-foreground shrink-0">Record Credit Note:</span>
        <Select
          showSearch
          placeholder="Pick the invoice to credit"
          style={{ width: 320 }}
          options={invoiceOptions}
          optionFilterProp="label"
          value={targetInvoiceId}
          onChange={setTargetInvoiceId}
        />
        <Button type="primary" size="small" icon={<Plus size={13} />} disabled={!targetInvoiceId} onClick={() => setModalOpen(true)}>
          Add
        </Button>
        {invoiceOptions.length === 0 && <span className="text-xs text-muted">Reconcile an invoice first — credit notes apply to reconciled or later invoices.</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select allowClear placeholder="Courier" style={{ width: 160 }} value={courierSlug} onChange={setCourierSlug} options={courierOptions} />
        <span className="text-xs text-muted ml-auto">
          {data?.total ?? 0} credit notes · <span className="font-semibold text-foreground">{formatCurrency(totalCredited)}</span> shown
        </span>
      </div>
      <Table
        columns={columns}
        dataSource={data?.creditNotes ?? []}
        rowKey={(c) => `${c.invoiceId}-${c.recordedAt}`}
        loading={isLoading}
        size="small"
        pagination={{ pageSize: 50, total: data?.total ?? 0 }}
        locale={{ emptyText: "No credit notes recorded yet." }}
      />

      {targetInvoiceId && <CreditNoteModal open={modalOpen} onClose={() => setModalOpen(false)} invoiceId={targetInvoiceId} />}
    </div>
  );
}
