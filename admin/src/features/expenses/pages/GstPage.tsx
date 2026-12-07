import { useState } from "react";
import { DatePicker, Segmented, Switch, Table, Tag, Tooltip, message } from "antd";
import type { Dayjs } from "dayjs";
import { BadgeCheck, Ban, FileCheck2, Percent, ReceiptIndianRupee, Scissors } from "lucide-react";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { formatCurrency, formatDate } from "@/lib/utils";
import { useGstBills, useGstSummary, useSetItcVerified } from "../queries";
import { GST_FLAG_META } from "../schemas";
import { currentFy, periodLabel, toPeriod } from "../period";
import type { GstBill, GstBillFlag, GstSummary } from "../types";
import { PANEL, SectionLabel, StatCard } from "@/components/finance/FinanceCards";
import FinanceSubHeader from "@/components/finance/FinanceSubHeader";
import ExpenseDetailDrawer from "../components/ExpenseDetailDrawer";
import { StatusTag } from "../components/StatusTags";

type MonthRow = GstSummary["months"][number];

export default function GstPage() {
  const canApprove = useCan(PERMISSIONS.EXPENSE_APPROVE);
  const [range, setRange] = useState<[Dayjs, Dayjs]>(currentFy);
  const period = toPeriod(range);
  const [flag, setFlag] = useState<GstBillFlag | "all">("all");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [viewing, setViewing] = useState<string | null>(null);

  const { data: summary, isLoading } = useGstSummary(period);
  const { data: billData, isLoading: billsLoading, isFetching } = useGstBills({
    ...period,
    flag: flag === "all" ? undefined : flag,
    page,
    limit,
  });
  const verify = useSetItcVerified();
  const t = summary?.totals;
  const verifiedPct = t && t.eligibleItc > 0 ? Math.round((t.verifiedItc / t.eligibleItc) * 100) : 0;

  const monthColumns: ResponsiveColumnsType<MonthRow> = [
    { title: "Month", dataIndex: "period", key: "period", render: (v: string) => <span className="text-sm font-medium">{periodLabel(v)}</span> },
    { title: "Bills", dataIndex: "bills", key: "bills", align: "right", width: 70 },
    ...(["taxable", "cgst", "sgst", "igst", "gst", "eligibleItc", "verifiedItc", "blockedGst"] as const).map((k) => ({
      title: { taxable: "Taxable", cgst: "CGST", sgst: "SGST", igst: "IGST", gst: "Total GST", eligibleItc: "Eligible ITC", verifiedItc: "Verified ITC", blockedGst: "Blocked GST" }[k],
      dataIndex: k,
      key: k,
      align: "right" as const,
      render: (v: number) => <span className={`text-sm tabular-nums ${k === "gst" ? "font-semibold" : ""}`}>{formatCurrency(v)}</span>,
    })),
  ];

  const billColumns: ResponsiveColumnsType<GstBill> = [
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
      title: "Vendor",
      key: "vendor",
      width: 220,
      ellipsis: true,
      render: (_, r) => (
        <button className="min-w-0 max-w-full text-left block" onClick={() => setViewing(r._id)}>
          <div className="text-sm font-medium truncate hover:text-primary">{r.vendor}</div>
          <div className="text-xs text-muted font-mono">{r.vendorGstin || "—"}</div>
        </button>
      ),
    },
    {
      title: "Invoice",
      key: "invoice",
      width: 140,
      render: (_, r) => (
        <div>
          <div className="text-sm">{r.invoiceNumber || "—"}</div>
          <div className="text-xs text-muted">{r.invoiceDate ? formatDate(r.invoiceDate) : ""}</div>
        </div>
      ),
    },
    {
      title: "Taxable",
      dataIndex: "amount",
      key: "amount",
      align: "right",
      width: 120,
      render: (v: number) => <span className="text-sm tabular-nums">{formatCurrency(v)}</span>,
    },
    {
      title: "GST",
      key: "gst",
      align: "right",
      width: 150,
      render: (_, r) => (
        <div className="tabular-nums">
          <div className="text-sm font-semibold">{formatCurrency(r.gstAmount)}</div>
          <div className="text-xs text-muted">
            {r.gstType === "intra" ? `C ${formatCurrency(r.cgst)} · S ${formatCurrency(r.sgst)}` : `IGST ${r.gstPercent}%`}
          </div>
        </div>
      ),
    },
    {
      title: "ITC",
      key: "itc",
      width: 150,
      render: (_, r) =>
        !r.itcEligible ? (
          <Tag>Not claimed</Tag>
        ) : r.status !== "posted" ? (
          <Tooltip title="Can be verified after it is posted">
            <Tag color="gold">Claimed</Tag>
          </Tooltip>
        ) : (
          <Tooltip title={r.itcVerified ? `Verified by ${r.itcVerifiedBy || "—"}` : "Tick once matched with the vendor's GSTR-2B"}>
            <label className="flex items-center gap-1.5 text-xs">
              <Switch
                size="small"
                checked={!!r.itcVerified}
                disabled={!canApprove}
                loading={verify.isPending && verify.variables?.id === r._id}
                onChange={(checked) =>
                  verify.mutate({ id: r._id, verified: checked }, { onSuccess: (res) => message.success(res.message) })
                }
              />
              {r.itcVerified ? "Verified" : "Unverified"}
            </label>
          </Tooltip>
        ),
    },
    {
      title: "Checks",
      key: "flags",
      width: 220,
      render: (_, r) =>
        r.flags.length === 0 ? (
          <Tag color="green">OK</Tag>
        ) : (
          <div className="flex flex-wrap gap-1">
            {r.flags.map((f) => (
              <Tag key={f} color={GST_FLAG_META[f].color} className="!m-0">
                {GST_FLAG_META[f].label}
              </Tag>
            ))}
          </div>
        ),
    },
    { title: "Status", key: "status", width: 140, render: (_, r) => <StatusTag status={r.status} /> },
  ];

  const counts = billData?.flagCounts;

  return (
    <div className="space-y-6">
      <FinanceSubHeader backTo="/expenses" backLabel="Office Expenses"
        icon={FileCheck2}
        title="GST & Bills"
        subtitle="Input GST, ITC eligibility and vendor bill checks"
        right={
          <DatePicker.RangePicker
            picker="month"
            value={range}
            onChange={(v) => {
              if (v?.[0] && v?.[1]) {
                setRange([v[0], v[1]]);
                setPage(1);
              }
            }}
            allowClear={false}
            format="MMM YYYY"
          />
        }
      />

      <section>
        <SectionLabel>Input tax (posted bills)</SectionLabel>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <StatCard label="Input GST recorded" value={formatCurrency(t?.gst ?? 0)} sub={`${t?.bills ?? 0} posted bills`} icon={ReceiptIndianRupee} color="#168594" loading={isLoading} />
          <StatCard label="Eligible ITC" value={formatCurrency(t?.eligibleItc ?? 0)} sub="Claimable input credit" icon={Percent} color="#3B82F6" loading={isLoading} />
          <StatCard label="Verified ITC" value={formatCurrency(t?.verifiedItc ?? 0)} sub={`${verifiedPct}% of eligible matched with GSTR-2B`} icon={BadgeCheck} color="#10B981" loading={isLoading} />
          <StatCard label="Blocked GST" value={formatCurrency(t?.blockedGst ?? 0)} sub="Not claimed, so booked as cost" icon={Ban} color="#DC2626" loading={isLoading} />
          <StatCard label="TDS deducted" value={formatCurrency(t?.tds ?? 0)} sub="Payable to government" icon={Scissors} color="#8B5CF6" loading={isLoading} />
        </div>
      </section>

      <section>
        <SectionLabel>Month-wise GST</SectionLabel>
        <div className={`${PANEL} p-2`}>
          <ResponsiveTable
            columns={monthColumns}
            dataSource={summary?.months ?? []}
            rowKey="period"
            loading={isLoading}
            size="small"
            pagination={false}
            scroll={{ x: 1000 }}
            locale={{ emptyText: "No posted GST bills in this period" }}
            summary={() =>
              t && (summary?.months.length ?? 0) > 1 ? (
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0}><span className="font-bold">Total</span></Table.Summary.Cell>
                  <Table.Summary.Cell index={1} align="right"><span className="font-bold">{t.bills}</span></Table.Summary.Cell>
                  {(["taxable", "cgst", "sgst", "igst", "gst", "eligibleItc", "verifiedItc", "blockedGst"] as const).map((k, i) => (
                    <Table.Summary.Cell key={k} index={i + 2} align="right">
                      <span className="font-bold tabular-nums">{formatCurrency(t[k])}</span>
                    </Table.Summary.Cell>
                  ))}
                </Table.Summary.Row>
              ) : null
            }
          />
        </div>
      </section>

      <section>
        <SectionLabel>Vendor bills with GST</SectionLabel>
        <div className="space-y-3">
          <Segmented
            value={flag}
            onChange={(v) => {
              setFlag(v as GstBillFlag | "all");
              setPage(1);
            }}
            options={[
              { value: "all", label: "All bills" },
              ...(Object.keys(GST_FLAG_META) as GstBillFlag[]).map((f) => ({
                value: f,
                label: `${GST_FLAG_META[f].label}${counts ? ` (${counts[f]})` : ""}`,
              })),
            ]}
          />
          <ResponsiveTable
            columns={billColumns}
            dataSource={billData?.bills ?? []}
            rowKey="_id"
            loading={billsLoading || (isFetching && !billData)}
            size="middle"
            scroll={{ x: 1300 }}
            locale={{ emptyText: "No GST bills match" }}
            pagination={{
              current: page,
              pageSize: limit,
              total: billData?.pagination.total ?? 0,
              showSizeChanger: true,
              pageSizeOptions: [10, 20, 50, 100],
              onChange: (p, size) => {
                setPage(size !== limit ? 1 : p);
                setLimit(size);
              },
            }}
          />
        </div>
      </section>

      <section>
        <SectionLabel>Top vendors by GST</SectionLabel>
        <div className={`${PANEL} p-2`}>
          <ResponsiveTable
            columns={[
              {
                title: "Vendor",
                key: "vendor",
                render: (_, r) => (
                  <div>
                    <div className="text-sm font-medium">{r.vendor}</div>
                    <div className="text-xs text-muted font-mono">{r.vendorGstin || "No GSTIN"}</div>
                  </div>
                ),
              },
              { title: "Bills", dataIndex: "bills", key: "bills", align: "right", width: 80 },
              { title: "Taxable", dataIndex: "taxable", key: "taxable", align: "right", render: (v: number) => formatCurrency(v) },
              { title: "GST", dataIndex: "gst", key: "gst", align: "right", render: (v: number) => <span className="font-semibold">{formatCurrency(v)}</span> },
              { title: "Eligible ITC", dataIndex: "eligibleItc", key: "eligibleItc", align: "right", render: (v: number) => formatCurrency(v) },
            ]}
            dataSource={summary?.vendors ?? []}
            rowKey={(r) => `${r.vendorGstin}-${r.vendor}`}
            loading={isLoading}
            size="small"
            pagination={false}
            scroll={{ x: 640 }}
            locale={{ emptyText: "No vendors yet" }}
          />
        </div>
      </section>

      <ExpenseDetailDrawer expenseId={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
