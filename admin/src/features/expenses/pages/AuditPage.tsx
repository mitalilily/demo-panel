import { useState } from "react";
import { Input, Select, Tag, Tooltip } from "antd";
import { History, Search } from "lucide-react";
import dayjs from "dayjs";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { DateRangeFilter } from "@/components/common/DateRangeFilter";
import { useDebounce } from "@/hooks/useDebounce";
import { useExpenseAudit } from "../queries";
import { auditActionLabel } from "../schemas";
import type { ExpenseAuditLog } from "../types";
import FinanceSubHeader from "@/components/finance/FinanceSubHeader";
import ExpenseDetailDrawer from "../components/ExpenseDetailDrawer";
import AuditDetails from "../components/AuditDetails";

const ACTION_COLOR: Record<string, string> = {
  "expense.approve": "green",
  "expense.reject": "red",
  "expense.reopen": "volcano",
  "expense.delete": "red",
  "expense.submit": "gold",
  "expense.create": "blue",
  "expense.payment_add": "cyan",
  "expense.itc_verify": "green",
};

export default function AuditPage() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(30);
  const [action, setAction] = useState<string | undefined>();
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [viewing, setViewing] = useState<string | null>(null);
  const debouncedSearch = useDebounce(search, 300);

  const { data, isLoading, isFetching } = useExpenseAudit({
    page,
    limit,
    action,
    search: debouncedSearch.trim() || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });

  const columns: ResponsiveColumnsType<ExpenseAuditLog> = [
    {
      title: "When",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 150,
      render: (v: string) => (
        <Tooltip title={dayjs(v).format("DD MMM YYYY, hh:mm:ss a")}>
          <div>
            <div className="text-sm">{dayjs(v).format("DD MMM YYYY")}</div>
            <div className="text-xs text-muted">{dayjs(v).format("hh:mm a")}</div>
          </div>
        </Tooltip>
      ),
    },
    {
      title: "By",
      key: "actor",
      width: 160,
      ellipsis: true,
      render: (_, r) => (
        <div className="min-w-0">
          <div className="text-sm truncate">{r.actorName}</div>
          <div className="text-xs text-muted capitalize">{r.actorRole}</div>
        </div>
      ),
    },
    {
      title: "Action",
      dataIndex: "action",
      key: "action",
      width: 190,
      render: (v: string) => <Tag color={ACTION_COLOR[v] ?? "default"}>{auditActionLabel(v)}</Tag>,
    },
    {
      title: "Record",
      key: "target",
      width: 190,
      render: (_, r) => {
        const expenseId = r.metadata.expenseId as string | undefined;
        if (r.targetType === "Expense") {
          return r.action === "expense.delete" ? (
            <span className="text-sm text-muted">{expenseId ?? "Deleted expense"}</span>
          ) : (
            <button className="text-sm text-primary hover:underline" onClick={() => setViewing(r.targetId)}>
              {expenseId ?? "View expense"}
            </button>
          );
        }
        return (
          <span className="text-sm">
            {(r.metadata.name as string) ?? "—"}{" "}
            <span className="text-xs text-muted">{r.targetType === "CostCenter" ? "cost center" : "category"}</span>
          </span>
        );
      },
    },
    {
      title: "Details",
      key: "details",
      render: (_, r) => <AuditDetails log={r} />,
    },
  ];

  return (
    <div className="space-y-6">
      <FinanceSubHeader backTo="/expenses" backLabel="Office Expenses" icon={History} title="Audit History" subtitle="Every approval, edit, payment and reversal on office expenses" />

      <div className="flex flex-col lg:flex-row lg:items-center gap-2">
        <Input
          placeholder="Search expense ID or user..."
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
          value={action}
          onChange={(v) => {
            setAction(v);
            setPage(1);
          }}
          placeholder="All actions"
          allowClear
          options={(data?.actions ?? []).map((a) => ({ value: a, label: auditActionLabel(a) }))}
          className="w-full lg:w-60"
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
      </div>

      <ResponsiveTable
        columns={columns}
        dataSource={data?.logs ?? []}
        rowKey="_id"
        loading={isLoading || (isFetching && !data)}
        size="middle"
        scroll={{ x: 1100 }}
        locale={{ emptyText: "No activity recorded" }}
        pagination={{
          current: page,
          pageSize: limit,
          total: data?.pagination.total ?? 0,
          showSizeChanger: true,
          pageSizeOptions: [30, 50, 100],
          onChange: (p, size) => {
            setPage(size !== limit ? 1 : p);
            setLimit(size);
          },
        }}
      />

      <ExpenseDetailDrawer expenseId={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
