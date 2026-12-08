import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button, Input, Select, Tabs, Tag, Tooltip, message } from "antd";
import { AlertCircle, Download, Hash, Package, ReceiptIndianRupee, Search, ShoppingCart } from "lucide-react";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { DateRangeFilter } from "@/components/common/DateRangeFilter";
import { SectionLabel, StatCard } from "@/components/finance/FinanceCards";
import FinanceSubHeader from "@/components/finance/FinanceSubHeader";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { useDebounce } from "@/hooks/useDebounce";
import { formatCurrency, formatDate } from "@/lib/utils";
import { salesPurchaseApi } from "../api";
import { useCourierPurchases, useVendorPurchases } from "../queries";
import { BACK, GstCell, PAYMENT_OPTIONS, PaymentTag, RECON_OPTIONS, ReconTag, fyToDate } from "../shared";
import type { CourierBillRow, PaymentState, PurchaseSummary, ReconciliationState, VendorBillRow } from "../types";

const ACCOUNTING_LABEL: Record<string, string> = {
  operating_expense: "Operating expense",
  fixed_asset: "Fixed asset",
  refundable_deposit: "Refundable deposit",
  prepaid_expense: "Prepaid expense",
  vendor_advance: "Vendor advance",
  other: "Other",
};

function Summary({ sum, loading }: { sum?: PurchaseSummary; loading: boolean }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <StatCard label="Bills" value={String(sum?.count ?? 0)} sub="In this range" icon={Hash} color="#168594" loading={loading} />
      <StatCard label="Taxable value" value={formatCurrency(sum?.taxable ?? 0)} sub="Before GST" icon={Package} color="#C28E4E" loading={loading} />
      <StatCard label="Input GST" value={formatCurrency(sum?.gst ?? 0)} sub="CGST + SGST + IGST" icon={ReceiptIndianRupee} color="#D97706" loading={loading} />
      <StatCard label="Unpaid" value={formatCurrency(sum?.unpaid ?? 0)} sub="Still owed to vendors" icon={AlertCircle} color="#DC2626" loading={loading} />
    </div>
  );
}

const pagination = (page: number, limit: number, total: number, set: (p: number, l: number) => void) => ({
  current: page,
  pageSize: limit,
  total,
  showSizeChanger: true,
  pageSizeOptions: [10, 20, 50, 100],
  onChange: (p: number, size: number) => set(size !== limit ? 1 : p, size),
});

export default function PurchaseRegisterPage() {
  const navigate = useNavigate();
  const canCourierBilling = useCan(PERMISSIONS.COURIER_BILLING_MANAGE);
  const canExpenses = useCan(PERMISSIONS.EXPENSE_VIEW);
  const [params] = useSearchParams();
  const [fyFrom, fyTo] = fyToDate();
  const [tab, setTab] = useState<"couriers" | "vendors">("couriers");
  const [dateFrom, setDateFrom] = useState(() => params.get("dateFrom") ?? fyFrom);
  const [dateTo, setDateTo] = useState(() => params.get("dateTo") ?? fyTo);
  const [search, setSearch] = useState("");
  const [reconciliation, setReconciliation] = useState<ReconciliationState | undefined>();
  const [paymentStatus, setPaymentStatus] = useState<PaymentState | undefined>();
  const [cPage, setCPage] = useState({ page: 1, limit: 20 });
  const [vPage, setVPage] = useState({ page: 1, limit: 20 });
  const [exporting, setExporting] = useState(false);
  const debouncedSearch = useDebounce(search, 300);

  const range = { dateFrom: dateFrom || undefined, dateTo: dateTo || undefined };
  const common = { ...range, search: debouncedSearch.trim() || undefined, paymentStatus };
  const couriers = useCourierPurchases({ ...common, reconciliation, ...cPage });
  const vendors = useVendorPurchases({ ...common, ...vPage });

  const resetPages = () => {
    setCPage((p) => ({ ...p, page: 1 }));
    setVPage((p) => ({ ...p, page: 1 }));
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      await salesPurchaseApi.exportPurchases(range);
    } catch {
      message.error("Export failed");
    } finally {
      setExporting(false);
    }
  };

  const courierColumns: ResponsiveColumnsType<CourierBillRow> = [
    {
      title: "Bill",
      key: "bill",
      width: 180,
      render: (_, r) => (
        <div>
          <div className="text-sm font-medium">{r.invoiceNumber}</div>
          <div className="text-xs text-muted">
            {formatDate(r.periodFrom)} – {formatDate(r.periodTo)}
          </div>
        </div>
      ),
    },
    {
      title: "Courier",
      key: "vendor",
      width: 210,
      ellipsis: true,
      render: (_, r) => (
        <div className="min-w-0">
          <div className="text-sm font-medium truncate">{r.vendor}</div>
          {r.vendorGstin ? (
            <div className="text-xs text-muted font-mono">{r.vendorGstin}</div>
          ) : (
            <div className="text-xs text-[#DC2626]">No GSTIN saved</div>
          )}
        </div>
      ),
    },
    {
      title: "Shipments",
      dataIndex: "shipments",
      key: "shipments",
      width: 100,
      align: "right",
      mobileHidden: true,
      render: (v: number) => <span className="text-sm tabular-nums">{v}</span>,
    },
    {
      title: "Taxable",
      dataIndex: "taxable",
      key: "taxable",
      width: 130,
      align: "right",
      render: (v: number) => <span className="text-sm tabular-nums">{formatCurrency(v)}</span>,
    },
    { title: "GST", key: "gst", width: 160, align: "right", render: (_, r) => <GstCell {...r} /> },
    {
      title: "Invoice total",
      key: "total",
      width: 150,
      align: "right",
      render: (_, r) => (
        <div className="tabular-nums">
          <div className="text-sm font-semibold">{formatCurrency(r.total)}</div>
          {r.creditNotes > 0 && <div className="text-xs text-muted">Credit notes −{formatCurrency(r.creditNotes)}</div>}
        </div>
      ),
    },
    {
      title: "Reconciliation",
      key: "recon",
      width: 150,
      render: (_, r) => (
        <Tooltip title={`Expected ${formatCurrency(r.expectedAmount)} from our rate card · difference ${formatCurrency(r.difference)}`}>
          <div>
            <ReconTag status={r.reconciliation} />
            {Math.abs(r.difference) >= 1 && (
              <div className={`text-xs tabular-nums mt-0.5 ${r.difference > 0 ? "text-[#DC2626]" : "text-[#168594]"}`}>
                {r.difference > 0 ? "+" : "−"}
                {formatCurrency(Math.abs(r.difference))} vs expected
              </div>
            )}
          </div>
        </Tooltip>
      ),
    },
    {
      title: "Payment",
      key: "payment",
      width: 140,
      render: (_, r) => (
        <div>
          <PaymentTag status={r.paymentStatus} />
          {r.unpaid > 0 && <div className="text-xs text-[#DC2626] tabular-nums mt-0.5">Due {formatCurrency(r.unpaid)}</div>}
        </div>
      ),
    },
    ...(canCourierBilling
      ? ([
          {
            title: "",
            key: "open",
            width: 70,
            align: "right",
            fixed: "right",
            render: (_, r) => (
              <button className="text-xs text-primary hover:underline" onClick={() => navigate(`/courier-billing/${r._id}`)}>
                Open
              </button>
            ),
          },
        ] as ResponsiveColumnsType<CourierBillRow>)
      : []),
  ];

  const vendorColumns: ResponsiveColumnsType<VendorBillRow> = [
    {
      title: "Bill",
      key: "bill",
      width: 170,
      render: (_, r) => (
        <div>
          <div className="text-sm font-medium">{r.invoiceNumber || "—"}</div>
          <div className="text-xs text-muted">
            {formatDate(r.invoiceDate)} · {r.expenseId}
          </div>
        </div>
      ),
    },
    {
      title: "Vendor",
      key: "vendor",
      width: 210,
      ellipsis: true,
      render: (_, r) => (
        <div className="min-w-0">
          <div className="text-sm font-medium truncate">{r.vendor}</div>
          <div className="text-xs text-muted font-mono">{r.vendorGstin || "No GSTIN"}</div>
        </div>
      ),
    },
    {
      title: "Category",
      key: "category",
      width: 170,
      ellipsis: true,
      render: (_, r) => (
        <div className="min-w-0">
          <div className="text-sm truncate">{r.category}</div>
          <div className="text-xs text-muted">{ACCOUNTING_LABEL[r.accountingType] ?? r.accountingType}</div>
        </div>
      ),
    },
    {
      title: "Taxable",
      dataIndex: "taxable",
      key: "taxable",
      width: 130,
      align: "right",
      render: (v: number) => <span className="text-sm tabular-nums">{formatCurrency(v)}</span>,
    },
    {
      title: "GST",
      key: "gst",
      width: 170,
      align: "right",
      render: (_, r) => (
        <div className="flex flex-col items-end">
          <GstCell {...r} />
          {r.gst > 0 && (
            <Tag color={r.itcEligible ? "green" : "default"} className="!m-0 !mt-0.5">
              {r.itcEligible ? "ITC" : "No ITC"}
            </Tag>
          )}
        </div>
      ),
    },
    {
      title: "Invoice total",
      dataIndex: "total",
      key: "total",
      width: 130,
      align: "right",
      render: (v: number) => <span className="text-sm font-semibold tabular-nums">{formatCurrency(v)}</span>,
    },
    {
      title: "Payment",
      key: "payment",
      width: 140,
      render: (_, r) => (
        <div>
          <PaymentTag status={r.paymentStatus} />
          {r.unpaid > 0 && <div className="text-xs text-[#DC2626] tabular-nums mt-0.5">Due {formatCurrency(r.unpaid)}</div>}
        </div>
      ),
    },
    ...(canExpenses
      ? ([
          {
            title: "",
            key: "open",
            width: 70,
            align: "right",
            fixed: "right",
            render: () => (
              <button className="text-xs text-primary hover:underline" onClick={() => navigate("/expenses/register?status=posted")}>
                Open
              </button>
            ),
          },
        ] as ResponsiveColumnsType<VendorBillRow>)
      : []),
  ];

  const active = tab === "couriers" ? couriers : vendors;

  return (
    <div className="space-y-6">
      <FinanceSubHeader
        {...BACK}
        icon={ShoppingCart}
        title="Purchase Register"
        subtitle="What couriers and other vendors bill SearchCraft"
        right={
          <Button icon={<Download size={14} />} loading={exporting} onClick={exportCsv}>
            Export Excel
          </Button>
        }
      />

      <section>
        <SectionLabel>{tab === "couriers" ? "Courier bills" : "Other vendor bills"}</SectionLabel>
        <Summary sum={active.data?.summary} loading={active.isLoading} />
      </section>

      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-2">
        <Input
          placeholder={tab === "couriers" ? "Search invoice number..." : "Search vendor, invoice no., GSTIN..."}
          prefix={<Search size={14} className="text-muted" />}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            resetPages();
          }}
          allowClear
          className="w-full lg:w-72"
        />
        {tab === "couriers" && (
          <Select
            value={reconciliation}
            onChange={(v) => {
              setReconciliation(v);
              resetPages();
            }}
            placeholder="Any reconciliation"
            allowClear
            options={RECON_OPTIONS}
            className="w-full lg:w-48"
          />
        )}
        <Select
          value={paymentStatus}
          onChange={(v) => {
            setPaymentStatus(v);
            resetPages();
          }}
          placeholder="Any payment"
          allowClear
          options={PAYMENT_OPTIONS}
          className="w-full lg:w-40"
        />
        <DateRangeFilter
          allowAllTime
          from={dateFrom}
          to={dateTo}
          onChange={(from, to) => {
            setDateFrom(from);
            setDateTo(to);
            resetPages();
          }}
          className="w-full lg:w-[380px] shrink-0"
        />
      </div>

      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as "couriers" | "vendors")}
        items={[
          {
            key: "couriers",
            label: `Courier bills${couriers.data ? ` (${couriers.data.summary.count})` : ""}`,
            children: (
              <ResponsiveTable
                columns={courierColumns}
                dataSource={couriers.data?.bills ?? []}
                rowKey="_id"
                loading={couriers.isLoading || (couriers.isFetching && !couriers.data)}
                size="middle"
                scroll={{ x: 1400 }}
                locale={{ emptyText: "No courier bills in this range" }}
                pagination={pagination(cPage.page, cPage.limit, couriers.data?.pagination.total ?? 0, (page, limit) => setCPage({ page, limit }))}
              />
            ),
          },
          {
            key: "vendors",
            label: `Other vendor bills${vendors.data ? ` (${vendors.data.summary.count})` : ""}`,
            children: (
              <ResponsiveTable
                columns={vendorColumns}
                dataSource={vendors.data?.bills ?? []}
                rowKey="_id"
                loading={vendors.isLoading || (vendors.isFetching && !vendors.data)}
                size="middle"
                scroll={{ x: 1300 }}
                locale={{ emptyText: "No posted vendor bills in this range" }}
                pagination={pagination(vPage.page, vPage.limit, vendors.data?.pagination.total ?? 0, (page, limit) => setVPage({ page, limit }))}
              />
            ),
          },
        ]}
      />
      <p className="text-xs text-muted">
        Courier bills are dated by the end of their billing period. Other vendor bills are approved (posted) Office Expenses, dated by expense date.
      </p>
    </div>
  );
}
