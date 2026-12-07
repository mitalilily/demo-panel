import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button, Table, message } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ArrowDownToLine, ArrowUpFromLine, BadgePercent, Download, Percent, Scale } from "lucide-react";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { DateRangeFilter } from "@/components/common/DateRangeFilter";
import { PANEL, SectionLabel, StatCard } from "@/components/finance/FinanceCards";
import FinanceSubHeader from "@/components/finance/FinanceSubHeader";
import { formatCurrency } from "@/lib/utils";
import { salesPurchaseApi } from "../api";
import { useGstSummary } from "../queries";
import { BACK, fyToDate, periodLabel } from "../shared";
import type { GstMonth } from "../types";

const money = (v: number, bold = false) => <span className={`text-sm tabular-nums ${bold ? "font-semibold" : ""}`}>{formatCurrency(v)}</span>;

export default function GstReportPage() {
  const [params] = useSearchParams();
  const [fyFrom, fyTo] = fyToDate();
  const [dateFrom, setDateFrom] = useState(() => params.get("dateFrom") ?? fyFrom);
  const [dateTo, setDateTo] = useState(() => params.get("dateTo") ?? fyTo);
  const [exporting, setExporting] = useState(false);
  const range = { dateFrom: dateFrom || undefined, dateTo: dateTo || undefined };
  const { data, isLoading } = useGstSummary(range);
  const t = data?.totals;
  const months = data?.months ?? [];

  const exportCsv = async () => {
    setExporting(true);
    try {
      await salesPurchaseApi.exportGstSummary(range);
    } catch {
      message.error("Export failed");
    } finally {
      setExporting(false);
    }
  };

  // Grouped headers: plain antd Table, since the mobile card view cannot render column groups
  const columns: ColumnsType<GstMonth> = [
    { title: "Month", dataIndex: "period", key: "period", width: 110, fixed: "left", render: (v: string) => <span className="text-sm font-medium">{periodLabel(v)}</span> },
    {
      title: "Output (sales)",
      key: "output",
      children: [
        { title: "Taxable", key: "ot", align: "right", width: 120, render: (_, r) => money(r.output.taxable) },
        { title: "CGST", key: "oc", align: "right", width: 100, render: (_, r) => money(r.output.cgst) },
        { title: "SGST", key: "os", align: "right", width: 100, render: (_, r) => money(r.output.sgst) },
        { title: "IGST", key: "oi", align: "right", width: 100, render: (_, r) => money(r.output.igst) },
        { title: "Output GST", key: "og", align: "right", width: 120, render: (_, r) => money(r.output.gst, true) },
      ],
    },
    {
      title: "Input (purchases)",
      key: "input",
      children: [
        { title: "Taxable", key: "it", align: "right", width: 120, render: (_, r) => money(r.input.taxable) },
        { title: "Input GST", key: "ig", align: "right", width: 120, render: (_, r) => money(r.input.gst) },
        { title: "Eligible ITC", key: "ie", align: "right", width: 120, render: (_, r) => money(r.eligibleItc, true) },
      ],
    },
    {
      title: "Net GST",
      key: "net",
      align: "right",
      width: 130,
      render: (_, r) => (
        <span className={`text-sm font-bold tabular-nums ${r.netGst >= 0 ? "text-[#168594] dark:text-[#a8cf8d]" : "text-[#C28E4E]"}`}>
          {r.netGst < 0 ? "−" : ""}
          {formatCurrency(Math.abs(r.netGst))}
        </span>
      ),
    },
  ];

  const salesColumns: ResponsiveColumnsType<GstMonth> = [
    { title: "Month", dataIndex: "period", key: "period", render: (v: string) => <span className="text-sm font-medium">{periodLabel(v)}</span> },
    { title: "Invoices", dataIndex: "salesInvoices", key: "n", align: "right", width: 90 },
    { title: "To GST-registered sellers", key: "b2b", align: "right", render: (_, r) => money(r.b2bTaxable) },
    { title: "To unregistered sellers", key: "b2c", align: "right", render: (_, r) => money(r.b2cTaxable) },
    { title: "Nil-rated", key: "nil", align: "right", render: (_, r) => money(r.nilRated) },
    { title: "Courier input GST", key: "ci", align: "right", render: (_, r) => money(r.courierInput) },
    { title: "Vendor input GST", key: "vi", align: "right", render: (_, r) => money(r.vendorInput) },
  ];

  const totalRow = (cells: (string | number)[]) => (
    <Table.Summary fixed>
      <Table.Summary.Row>
        {cells.map((c, i) => (
          <Table.Summary.Cell key={i} index={i} align={i === 0 ? "left" : "right"}>
            <span className="font-bold tabular-nums">{typeof c === "number" ? formatCurrency(c) : c}</span>
          </Table.Summary.Cell>
        ))}
      </Table.Summary.Row>
    </Table.Summary>
  );

  return (
    <div className="space-y-6">
      <FinanceSubHeader
        {...BACK}
        icon={Percent}
        title="GST Reports"
        subtitle="Output GST on sales vs input GST on purchases, month by month"
        right={
          <>
            <DateRangeFilter
              allowAllTime
              from={dateFrom}
              to={dateTo}
              onChange={(from, to) => {
                setDateFrom(from);
                setDateTo(to);
              }}
              className="w-full sm:w-[380px]"
            />
            <Button icon={<Download size={14} />} loading={exporting} onClick={exportCsv}>
              Export Excel
            </Button>
          </>
        }
      />

      <section>
        <SectionLabel>Totals for the range</SectionLabel>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard label="Output GST" value={formatCurrency(t?.output.gst ?? 0)} sub={`On ${formatCurrency(t?.output.taxable ?? 0)} taxable sales`} icon={ArrowUpFromLine} color="#168594" loading={isLoading} />
          <StatCard label="Input GST" value={formatCurrency(t?.input.gst ?? 0)} sub={`On ${formatCurrency(t?.input.taxable ?? 0)} taxable purchases`} icon={ArrowDownToLine} color="#C28E4E" loading={isLoading} />
          <StatCard label="Eligible ITC" value={formatCurrency(t?.eligibleItc ?? 0)} sub="Courier GST + ITC-eligible vendor GST" icon={BadgePercent} color="#3B82F6" loading={isLoading} />
          <StatCard
            label="Net GST (indicative)"
            value={`${(t?.netGst ?? 0) < 0 ? "−" : ""}${formatCurrency(Math.abs(t?.netGst ?? 0))}`}
            sub={(t?.netGst ?? 0) >= 0 ? "Output − eligible ITC, payable" : "More input credit than output"}
            icon={Scale}
            color="#D97706"
            loading={isLoading}
          />
        </div>
      </section>

      <section>
        <SectionLabel>Month-wise output vs input</SectionLabel>
        <Table
          columns={columns}
          dataSource={months}
          rowKey="period"
          loading={isLoading}
          size="small"
          bordered
          pagination={false}
          scroll={{ x: 1350 }}
          locale={{ emptyText: "No invoices or bills in this range" }}
          summary={() =>
            t && months.length > 1
              ? totalRow([
                  "Total",
                  t.output.taxable,
                  t.output.cgst,
                  t.output.sgst,
                  t.output.igst,
                  t.output.gst,
                  t.input.taxable,
                  t.input.gst,
                  t.eligibleItc,
                  t.netGst,
                ])
              : null
          }
        />
      </section>

      <section>
        <SectionLabel>Sales split and input sources</SectionLabel>
        <div className={`${PANEL} p-2`}>
          <ResponsiveTable
            columns={salesColumns}
            dataSource={months}
            rowKey="period"
            loading={isLoading}
            size="small"
            pagination={false}
            scroll={{ x: 900 }}
            locale={{ emptyText: "—" }}
            summary={() =>
              t && months.length > 1
                ? totalRow(["Total", String(t.salesInvoices), t.b2bTaxable, t.b2cTaxable, t.nilRated, t.courierInput, t.vendorInput])
                : null
            }
          />
        </div>
        <p className="text-xs text-muted mt-2">
          Indicative only: your CA applies ITC eligibility checks, reversals and other liabilities when filing. Sales are dated by billing
          period end; courier bills by their period end; vendor bills by expense date.
        </p>
      </section>
    </div>
  );
}
