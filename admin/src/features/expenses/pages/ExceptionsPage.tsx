import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { FileWarning, Pencil } from "lucide-react";
import dayjs from "dayjs";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { formatCurrency, formatDate } from "@/lib/utils";
import { useExpenseExceptions } from "../queries";
import { EXCEPTION_META } from "../schemas";
import type { ExceptionType, Expense, ExpenseStatus } from "../types";
import { PANEL, SectionLabel } from "@/components/finance/FinanceCards";
import FinanceSubHeader from "@/components/finance/FinanceSubHeader";
import ExpenseDetailDrawer from "../components/ExpenseDetailDrawer";
import { PaymentTag, StatusTag } from "../components/StatusTags";

const EDITABLE: ExpenseStatus[] = ["draft", "pending_approval", "rejected"];

/** Why the row is listed, in plain words. */
function reason(type: ExceptionType, e: Expense) {
  switch (type) {
    case "duplicate":
      return `GSTIN ${e.vendorGstin} · Inv ${e.invoiceNumber}`;
    case "overdue_unpaid":
      return `${formatCurrency(e.unpaidAmount)} due · ${dayjs().diff(dayjs(e.date), "day")} days old`;
    case "stale_approval":
      return e.submittedAt ? `Waiting ${dayjs().diff(dayjs(e.submittedAt), "day")} days` : "Waiting";
    case "unreconciled": {
      const open = e.payments.filter((p) => !p.reconciled);
      return `${open.length} payment${open.length === 1 ? "" : "s"} · ${formatCurrency(open.reduce((s, p) => s + p.amount, 0))}`;
    }
    case "missing_gstin":
    case "missing_invoice":
      return `GST ${formatCurrency(e.gstAmount)}`;
    default:
      return EXCEPTION_META[type].hint;
  }
}

export default function ExceptionsPage() {
  const navigate = useNavigate();
  const canManage = useCan(PERMISSIONS.EXPENSE_MANAGE);
  const [type, setType] = useState<ExceptionType>("missing_bill");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [viewing, setViewing] = useState<string | null>(null);

  const { data, isLoading, isFetching } = useExpenseExceptions({ type, page, limit });
  const counts = data?.counts;
  const total = counts ? Object.values(counts).reduce((s, n) => s + n, 0) : 0;

  const columns: ResponsiveColumnsType<Expense> = [
    {
      title: "Date",
      key: "date",
      width: 120,
      render: (_, r) => (
        <div>
          <div className="text-sm">{formatDate(r.date)}</div>
          <div className="text-xs text-muted">{r.expenseId}</div>
        </div>
      ),
    },
    {
      title: "Vendor / description",
      key: "vendor",
      width: 240,
      ellipsis: true,
      render: (_, r) => (
        <button className="min-w-0 max-w-full text-left block" onClick={() => setViewing(r._id)}>
          <div className="text-sm font-medium truncate hover:text-primary">{r.vendor}</div>
          <div className="text-xs text-muted truncate">{r.description}</div>
        </button>
      ),
    },
    {
      title: "Issue",
      key: "reason",
      width: 240,
      render: (_, r) => <span className="text-xs" style={{ color: EXCEPTION_META[type].color }}>{reason(type, r)}</span>,
    },
    {
      title: "Invoice total",
      dataIndex: "totalAmount",
      key: "totalAmount",
      width: 130,
      align: "right",
      render: (v: number) => <span className="text-sm font-semibold tabular-nums">{formatCurrency(v)}</span>,
    },
    { title: "Payment", key: "payment", width: 110, render: (_, r) => <PaymentTag status={r.paymentStatus} /> },
    { title: "Status", key: "status", width: 150, render: (_, r) => <StatusTag status={r.status} /> },
    {
      title: "",
      key: "actions",
      width: 90,
      align: "right",
      fixed: "right",
      render: (_, r) => (
        <div className="flex items-center justify-end gap-2">
          <button className="text-xs text-primary hover:underline" onClick={() => setViewing(r._id)}>
            View
          </button>
          {canManage && EDITABLE.includes(r.status) && (
            <button
              className="p-1 rounded text-muted hover:text-foreground"
              onClick={() => navigate(`/expenses/${r._id}/edit`)}
              aria-label={`Edit ${r.expenseId}`}
            >
              <Pencil size={14} />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <FinanceSubHeader backTo="/expenses" backLabel="Office Expenses"
        icon={FileWarning}
        title="Exceptions"
        subtitle={`CFO verification: missing bills, duplicates and mismatches${counts ? ` · ${total} open` : ""}`}
      />

      <section>
        <SectionLabel>Checks</SectionLabel>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(Object.keys(EXCEPTION_META) as ExceptionType[]).map((key) => {
            const meta = EXCEPTION_META[key];
            const n = counts?.[key] ?? 0;
            const active = key === type;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setType(key);
                  setPage(1);
                }}
                className={`${PANEL} text-left px-4 py-3 transition-all hover:-translate-y-0.5 hover:shadow-md ${active ? "!border-primary ring-1 ring-primary" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-foreground">{meta.label}</span>
                  <span
                    className="min-w-6 h-6 px-2 rounded-full text-xs font-bold flex items-center justify-center tabular-nums"
                    style={{ backgroundColor: n > 0 ? `${meta.color}18` : "transparent", color: n > 0 ? meta.color : "var(--color-text-muted)" }}
                  >
                    {counts ? n : "–"}
                  </span>
                </div>
                <p className="text-xs text-muted mt-1 leading-snug">{meta.hint}</p>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <SectionLabel>{EXCEPTION_META[type].label}</SectionLabel>
        <ResponsiveTable
          columns={columns}
          dataSource={data?.type === type ? data.items : []}
          rowKey="_id"
          loading={isLoading || isFetching}
          size="middle"
          scroll={{ x: 1100 }}
          locale={{ emptyText: "Nothing here. All clear." }}
          pagination={{
            current: page,
            pageSize: limit,
            total: data?.pagination.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50, 100],
            onChange: (p, size) => {
              setPage(size !== limit ? 1 : p);
              setLimit(size);
            },
          }}
        />
      </section>

      <ExpenseDetailDrawer expenseId={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
