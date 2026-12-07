import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button, Dropdown, Input, Popconfirm, Segmented, Select, message, type MenuProps } from "antd";
import {
  Check,
  ChevronLeft,
  ClipboardList,
  Eye,
  AlertCircle,
  Filter,
  Hash,
  ReceiptIndianRupee,
  IndianRupee,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { DateRangeFilter } from "@/components/common/DateRangeFilter";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { useDebounce } from "@/hooks/useDebounce";
import { formatCurrency, formatDate } from "@/lib/utils";
import { useCostCenters, useDeleteExpense, useExpenseCategories, useExpenses } from "../queries";
import { ACCOUNTING_TYPES, ACCOUNTING_TYPE_LABEL, PAYMENT_STATUS_META } from "../schemas";
import type { AccountingType, Expense, ExpenseStatus, PaymentStatus, WorkflowAction } from "../types";
import AttachmentLink from "../../../components/finance/FileLink";
import ExpenseDetailDrawer from "../components/ExpenseDetailDrawer";
import RecordPaymentModal from "../components/RecordPaymentModal";
import { PaymentTag, StatusTag } from "../components/StatusTags";
import WorkflowModal from "../components/WorkflowModal";
import { expensesApi } from "../api";
import { StatCard } from "@/components/finance/FinanceCards";

const STATUS_TABS: { value: ExpenseStatus | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "pending_approval", label: "Pending approval" },
  { value: "posted", label: "Posted" },
  { value: "rejected", label: "Rejected" },
];

const EDITABLE: ExpenseStatus[] = ["draft", "pending_approval", "rejected"];

export default function RegisterPage() {
  const navigate = useNavigate();
  const canManage = useCan(PERMISSIONS.EXPENSE_MANAGE);
  const canApprove = useCan(PERMISSIONS.EXPENSE_APPROVE);
  const [params, setParams] = useSearchParams();

  const status = (params.get("status") as ExpenseStatus | null) ?? undefined;
  const accountingType = (params.get("accountingType") as AccountingType | null) ?? undefined;
  const paymentStatus = (params.get("paymentStatus") as PaymentStatus | null) ?? undefined;
  const setParam = (key: string, value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setPage(1);
  };

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [category, setCategory] = useState<string | undefined>();
  const [costCenter, setCostCenter] = useState<string | undefined>();
  // The Office Expenses dashboard passes its date range in the URL
  const [dateFrom, setDateFrom] = useState(() => params.get("dateFrom") ?? "");
  const [dateTo, setDateTo] = useState(() => params.get("dateTo") ?? "");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);

  const { data, isLoading, isFetching } = useExpenses({
    page,
    limit,
    status,
    accountingType,
    paymentStatus,
    category,
    costCenter,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    search: debouncedSearch.trim() || undefined,
  });
  const { data: categoryData } = useExpenseCategories();
  const { data: costCenterData } = useCostCenters();
  const deleteExpense = useDeleteExpense();

  const [viewing, setViewing] = useState<string | null>(null);
  const [paying, setPaying] = useState<Expense | null>(null);
  const [workflow, setWorkflow] = useState<{ expense: Expense; action: WorkflowAction } | null>(null);

  const summary = data?.summary;

  const actionsFor = (r: Expense): MenuProps["items"] => {
    const items: NonNullable<MenuProps["items"]> = [
      { key: "view", icon: <Eye size={14} />, label: "View details", onClick: () => setViewing(r._id) },
    ];
    if (canManage && EDITABLE.includes(r.status)) {
      items.push({ key: "edit", icon: <Pencil size={14} />, label: "Edit", onClick: () => navigate(`/expenses/${r._id}/edit`) });
    }
    if (canManage && (r.status === "draft" || r.status === "rejected")) {
      items.push({ key: "submit", icon: <Send size={14} />, label: "Submit for approval", onClick: () => setWorkflow({ expense: r, action: "submit" }) });
    }
    if (canApprove && r.status === "pending_approval") {
      items.push(
        { key: "approve", icon: <Check size={14} />, label: "Approve & post", onClick: () => setWorkflow({ expense: r, action: "approve" }) },
        { key: "reject", icon: <X size={14} />, label: "Reject", danger: true, onClick: () => setWorkflow({ expense: r, action: "reject" }) },
      );
    }
    if (canManage && r.status !== "rejected" && r.unpaidAmount > 0) {
      items.push({ key: "pay", icon: <IndianRupee size={14} />, label: "Record payment", onClick: () => setPaying(r) });
    }
    if (canApprove && r.status === "posted") {
      items.push({ key: "reopen", icon: <RotateCcw size={14} />, label: "Reopen as draft", danger: true, onClick: () => setWorkflow({ expense: r, action: "reopen" }) });
    }
    return items;
  };

  const columns: ResponsiveColumnsType<Expense> = [
    {
      title: "Date",
      dataIndex: "date",
      key: "date",
      width: 120,
      render: (d: string, r) => (
        <div>
          <div className="text-sm text-foreground">{formatDate(d)}</div>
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
          <div className="text-sm font-medium text-foreground truncate hover:text-primary">{r.vendor}</div>
          <div className="text-xs text-muted line-clamp-1">{r.description}</div>
          {r.invoiceNumber && <div className="text-xs text-muted">Inv {r.invoiceNumber}</div>}
        </button>
      ),
    },
    {
      title: "Category · Cost center",
      key: "category",
      width: 170,
      ellipsis: true,
      mobileHidden: true,
      render: (_, r) => (
        <div className="min-w-0">
          <div className="text-sm truncate">{r.category?.name ?? "—"}</div>
          <div className="text-xs text-muted truncate">{r.costCenter?.name ?? "No cost center"}</div>
        </div>
      ),
    },
    {
      title: "Type",
      key: "accountingType",
      width: 140,
      mobileHidden: true,
      render: (_, r) => <span className="text-xs">{ACCOUNTING_TYPE_LABEL[r.accountingType]}</span>,
    },
    {
      title: "Invoice total",
      dataIndex: "totalAmount",
      key: "totalAmount",
      width: 140,
      align: "right",
      render: (v: number, r) => (
        <div className="tabular-nums">
          <div className="text-sm font-semibold">{formatCurrency(v)}</div>
          <div className="text-xs text-muted">
            GST {formatCurrency(r.gstAmount)}
            {r.itcEligible ? " · ITC" : ""}
          </div>
        </div>
      ),
    },
    {
      title: "Payment",
      key: "payment",
      width: 140,
      render: (_, r) => (
        <div>
          <PaymentTag status={r.paymentStatus} />
          {r.unpaidAmount > 0 && <div className="text-xs text-red-500 tabular-nums mt-0.5">Due {formatCurrency(r.unpaidAmount)}</div>}
        </div>
      ),
    },
    {
      title: "Status",
      key: "status",
      width: 150,
      render: (_, r) => (
        <div>
          <StatusTag status={r.status} />
          {r.approvedBy && r.status === "posted" && <div className="text-xs text-muted truncate mt-0.5">by {r.approvedBy}</div>}
        </div>
      ),
    },
    {
      title: "Bill",
      key: "attachment",
      width: 150,
      ellipsis: true,
      mobileHidden: true,
      render: (_, r) =>
        r.attachment ? (
          <AttachmentLink path={expensesApi.attachmentPath(r._id)} attachment={r.attachment} />
        ) : (
          <span className="text-xs text-red-500">Missing</span>
        ),
    },
    {
      title: "",
      key: "actions",
      width: 80,
      align: "right",
      fixed: "right",
      render: (_, r) => (
        <div className="flex items-center justify-end gap-1">
          <Dropdown menu={{ items: actionsFor(r) }} trigger={["click"]} placement="bottomRight">
            <button className="p-1 rounded hover:bg-background text-muted hover:text-foreground" aria-label="Actions">
              <MoreHorizontal size={16} />
            </button>
          </Dropdown>
          {canManage && EDITABLE.includes(r.status) && (
            <Popconfirm
              title="Delete expense?"
              description={`Remove ${r.expenseId} (${formatCurrency(r.totalAmount)})? This can't be undone.`}
              onConfirm={() => deleteExpense.mutate(r._id, { onSuccess: () => message.success("Expense deleted") })}
              okText="Delete"
              okButtonProps={{ danger: true }}
            >
              <button className="p-1 rounded hover:bg-background text-muted hover:text-red-500" aria-label={`Delete ${r.expenseId}`}>
                <Trash2 size={15} />
              </button>
            </Popconfirm>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <button
        onClick={() => navigate("/expenses")}
        className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors bg-transparent border-none cursor-pointer p-0"
      >
        <ChevronLeft size={13} /> Office Expenses
      </button>

      <PageHeader icon={ClipboardList} title="Expense Register" subtitle="All original expense records, with status and payment" />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Expenses" value={String(summary?.count ?? 0)} sub="Matching the filters" icon={Hash} color="#168594" loading={isLoading} />
        <StatCard label="Taxable value" value={formatCurrency(summary?.amount ?? 0)} sub="Before GST" icon={IndianRupee} color="#3B82F6" loading={isLoading} />
        <StatCard label="Invoice total" value={formatCurrency(summary?.totalAmount ?? 0)} sub="Including GST and charges" icon={ReceiptIndianRupee} color="#D97706" loading={isLoading} />
        <StatCard label="Unpaid" value={formatCurrency(summary?.unpaidAmount ?? 0)} sub="Still due to vendors" icon={AlertCircle} color="#DC2626" loading={isLoading} />
      </div>

      <Segmented
        value={status ?? "all"}
        onChange={(v) => setParam("status", v === "all" ? undefined : String(v))}
        options={STATUS_TABS}
      />

      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-2">
        <Input
          placeholder="Search vendor, invoice no., GSTIN, ID..."
          prefix={<Search size={14} className="text-muted" />}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          allowClear
          className="w-full lg:w-72"
        />
        <Select
          value={category}
          onChange={(v) => {
            setCategory(v);
            setPage(1);
          }}
          placeholder="All categories"
          allowClear
          showSearch
          optionFilterProp="label"
          options={(categoryData?.categories ?? []).map((c) => ({ value: c._id, label: c.name }))}
          suffixIcon={<Filter className="w-3.5 h-3.5 text-muted" />}
          className="w-full lg:w-44"
        />
        <Select
          value={costCenter}
          onChange={(v) => {
            setCostCenter(v);
            setPage(1);
          }}
          placeholder="All cost centers"
          allowClear
          options={(costCenterData?.costCenters ?? []).map((c) => ({ value: c._id, label: c.name }))}
          className="w-full lg:w-40"
        />
        <Select
          value={accountingType}
          onChange={(v) => setParam("accountingType", v)}
          placeholder="All types"
          allowClear
          options={ACCOUNTING_TYPES.map((t) => ({ value: t.value, label: t.label }))}
          className="w-full lg:w-44"
        />
        <Select
          value={paymentStatus}
          onChange={(v) => setParam("paymentStatus", v)}
          placeholder="Any payment"
          allowClear
          options={Object.entries(PAYMENT_STATUS_META).map(([value, m]) => ({ value, label: m.label }))}
          className="w-full lg:w-36"
        />
        <DateRangeFilter
          allowAllTime
          from={dateFrom}
          to={dateTo}
          onChange={(from, to) => {
            setDateFrom(from);
            setDateTo(to);
            setPage(1);
          }}
          className="w-full lg:w-[380px] shrink-0"
        />
        {canManage && (
          <Button type="primary" icon={<Plus size={14} />} onClick={() => navigate("/expenses/new")} className="lg:ml-auto">
            Add expense
          </Button>
        )}
      </div>

      <ResponsiveTable
        columns={columns}
        dataSource={data?.expenses ?? []}
        rowKey="_id"
        loading={isLoading || (isFetching && !data)}
        size="middle"
        scroll={{ x: 1400 }}
        locale={{ emptyText: "No expenses found" }}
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

      <ExpenseDetailDrawer expenseId={viewing} onClose={() => setViewing(null)} />
      <RecordPaymentModal expense={paying} onClose={() => setPaying(null)} />
      <WorkflowModal expense={workflow?.expense ?? null} action={workflow?.action ?? null} onClose={() => setWorkflow(null)} />
    </div>
  );
}
