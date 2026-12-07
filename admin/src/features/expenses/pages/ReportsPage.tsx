import { useState } from "react";
import { Button, DatePicker, Segmented, Select, Table, message } from "antd";
import type { Dayjs } from "dayjs";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Download, FileSpreadsheet } from "lucide-react";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { formatCurrency } from "@/lib/utils";
import { expensesApi } from "../api";
import { useExpenseReport } from "../queries";
import { REPORT_GROUP_OPTIONS } from "../schemas";
import { compactInr, currentFy, periodLabel, toPeriod } from "../period";
import type { ExpenseReport, ReportGroup, ReportScope } from "../types";
import { PANEL, SectionLabel } from "@/components/finance/FinanceCards";
import FinanceSubHeader from "@/components/finance/FinanceSubHeader";

type Row = ExpenseReport["rows"][number];

const MONEY_COLUMNS = [
  { key: "taxable", title: "Taxable" },
  { key: "gst", title: "GST" },
  { key: "total", title: "Invoice total" },
  { key: "booked", title: "Booked" },
  { key: "tds", title: "TDS" },
  { key: "paid", title: "Paid" },
  { key: "unpaid", title: "Unpaid" },
] as const;

export default function ReportsPage() {
  const [range, setRange] = useState<[Dayjs, Dayjs]>(currentFy);
  const [groupBy, setGroupBy] = useState<ReportGroup>("month");
  const [scope, setScope] = useState<ReportScope>("posted");
  const [exporting, setExporting] = useState<"summary" | "register" | null>(null);
  const params = { ...toPeriod(range), groupBy, scope };

  const { data, isLoading, isFetching } = useExpenseReport(params);
  const rows = data?.rows ?? [];
  const totals = data?.totals;
  const groupLabel = REPORT_GROUP_OPTIONS.find((o) => o.value === groupBy)?.label ?? "";
  const labelOf = (r: Row) => (groupBy === "month" ? periodLabel(r.label) : r.label);

  const chartData = (groupBy === "month" || groupBy === "year" ? rows : rows.slice(0, 12)).map((r) => ({
    name: labelOf(r),
    booked: r.booked,
  }));

  const run = async (kind: "summary" | "register") => {
    setExporting(kind);
    try {
      if (kind === "summary") await expensesApi.exportReport(params);
      else await expensesApi.exportRegister(params);
    } catch {
      message.error("Export failed");
    } finally {
      setExporting(null);
    }
  };

  const columns: ResponsiveColumnsType<Row> = [
    {
      title: groupLabel.replace("-wise", ""),
      key: "label",
      width: 220,
      ellipsis: true,
      render: (_, r) => <span className="text-sm font-medium">{labelOf(r)}</span>,
    },
    { title: "Bills", dataIndex: "count", key: "count", width: 80, align: "right" },
    ...MONEY_COLUMNS.map((c) => ({
      title: c.title,
      dataIndex: c.key,
      key: c.key,
      align: "right" as const,
      width: 130,
      render: (v: number) => (
        <span className={`text-sm tabular-nums ${c.key === "total" ? "font-semibold" : ""} ${c.key === "unpaid" && v > 0 ? "text-[#DC2626]" : ""}`}>
          {formatCurrency(v)}
        </span>
      ),
    })),
  ];

  return (
    <div className="space-y-6">
      <FinanceSubHeader backTo="/expenses" backLabel="Office Expenses"
        icon={BarChart3}
        title="Expense Reports"
        subtitle="Monthly, yearly, vendor, category and cost-center summaries"
        right={
          <DatePicker.RangePicker
            picker="month"
            value={range}
            onChange={(v) => v?.[0] && v?.[1] && setRange([v[0], v[1]])}
            allowClear={false}
            format="MMM YYYY"
          />
        }
      />

      <div className="flex flex-col lg:flex-row lg:items-center gap-2">
        <Segmented value={groupBy} onChange={(v) => setGroupBy(v as ReportGroup)} options={REPORT_GROUP_OPTIONS} />
        <Select
          value={scope}
          onChange={setScope}
          options={[
            { value: "posted", label: "Posted only (books)" },
            { value: "all", label: "Submitted + posted" },
          ]}
          className="w-full lg:w-52"
        />
        <div className="flex gap-2 lg:ml-auto">
          <Button icon={<Download size={14} />} loading={exporting === "summary"} onClick={() => run("summary")}>
            Export summary
          </Button>
          <Button icon={<FileSpreadsheet size={14} />} loading={exporting === "register"} onClick={() => run("register")}>
            Export all bills
          </Button>
        </div>
      </div>

      <section>
        <SectionLabel>{groupLabel} · booked amount</SectionLabel>
        <div className={`${PANEL} p-4`}>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} interval={0} angle={rows.length > 6 ? -25 : 0} textAnchor={rows.length > 6 ? "end" : "middle"} height={rows.length > 6 ? 60 : 30} />
                <YAxis tickFormatter={compactInr} tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} width={56} />
                <Tooltip
                  formatter={(v) => formatCurrency(Number(v ?? 0))}
                  contentStyle={{ background: "var(--color-bg-elevated)", border: "1px solid var(--color-border-light)", borderRadius: 8, fontSize: 12 }}
                />
                <Bar dataKey="booked" name="Booked" fill="#168594" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          {groupBy !== "month" && groupBy !== "year" && rows.length > 12 && (
            <p className="text-xs text-muted mt-2">Chart shows the top 12; the table below has all {rows.length}.</p>
          )}
        </div>
      </section>

      <section>
        <SectionLabel>Breakdown</SectionLabel>
        <ResponsiveTable
          columns={columns}
          dataSource={rows}
          rowKey="key"
          loading={isLoading || (isFetching && !data)}
          size="middle"
          pagination={false}
          scroll={{ x: 1250 }}
          locale={{ emptyText: "No expenses in this period" }}
          summary={() =>
            totals && rows.length > 0 ? (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0}>
                    <span className="font-bold">Total</span>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={1} align="right">
                    <span className="font-bold">{totals.count}</span>
                  </Table.Summary.Cell>
                  {MONEY_COLUMNS.map((c, i) => (
                    <Table.Summary.Cell key={c.key} index={i + 2} align="right">
                      <span className="font-bold tabular-nums">{formatCurrency(totals[c.key])}</span>
                    </Table.Summary.Cell>
                  ))}
                </Table.Summary.Row>
              </Table.Summary>
            ) : null
          }
        />
        <p className="text-xs text-muted mt-2">
          Booked = invoice total less eligible ITC: what lands in the P&L or asset account. Periods follow the accounting period, not the payment date.
        </p>
      </section>
    </div>
  );
}
