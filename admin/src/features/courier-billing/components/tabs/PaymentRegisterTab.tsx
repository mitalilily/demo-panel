import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Select, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { formatCurrency, formatCourierDisplay, formatDate, formatDateTime } from "@/lib/utils";
import { useAllPayments } from "../../queries";
import type { PaymentRow } from "../../types";

interface Props {
  courierOptions: { value: string; label: string }[];
}

/** Every payment recorded against every courier invoice, in one register. */
export default function PaymentRegisterTab({ courierOptions }: Props) {
  const navigate = useNavigate();
  const [courierSlug, setCourierSlug] = useState<string | undefined>(undefined);
  const { data, isLoading } = useAllPayments({ courierSlug, limit: 100 });

  const totalPaid = (data?.payments ?? []).reduce((n, p) => n + p.amount, 0);

  const columns: ColumnsType<PaymentRow> = [
    { title: "Date", dataIndex: "date", render: (d: string) => formatDate(d), width: 110 },
    {
      title: "Invoice",
      key: "invoice",
      render: (_: unknown, row: PaymentRow) => (
        <button className="text-primary hover:underline text-sm" onClick={() => navigate(`/courier-billing/${row.invoiceId}`)}>
          {row.invoiceNumber}
        </button>
      ),
    },
    { title: "Courier", dataIndex: "courierSlug", render: (v: string) => formatCourierDisplay(v) },
    { title: "Amount", dataIndex: "amount", render: (v: number) => <span className="font-semibold tabular-nums">{formatCurrency(v)}</span> },
    { title: "Bank", dataIndex: "bankName", render: (v: string) => v || "—" },
    { title: "Reference", dataIndex: "reference", render: (v: string) => v || "—" },
    { title: "Recorded By", dataIndex: "recordedByName" },
    { title: "Recorded At", dataIndex: "recordedAt", render: (d: string) => formatDateTime(d) },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select allowClear placeholder="Courier" style={{ width: 160 }} value={courierSlug} onChange={setCourierSlug} options={courierOptions} />
        <span className="text-xs text-muted ml-auto">
          {data?.total ?? 0} payments · <span className="font-semibold text-success">{formatCurrency(totalPaid)}</span> shown
        </span>
      </div>
      <Table
        columns={columns}
        dataSource={data?.payments ?? []}
        rowKey={(p) => `${p.invoiceId}-${p.recordedAt}`}
        loading={isLoading}
        size="small"
        pagination={{ pageSize: 50, total: data?.total ?? 0 }}
        locale={{ emptyText: "No payments recorded yet." }}
      />
    </div>
  );
}
