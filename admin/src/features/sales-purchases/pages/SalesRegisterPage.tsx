import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button, Input, Select, Tooltip, message } from "antd";
import { AlertCircle, ArrowUpFromLine, Download, FileText, Hash, Package, ReceiptIndianRupee, Search } from "lucide-react";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { DateRangeFilter } from "@/components/common/DateRangeFilter";
import { SectionLabel, StatCard } from "@/components/finance/FinanceCards";
import FinanceSubHeader from "@/components/finance/FinanceSubHeader";
import { billingInvoicesApi } from "@/features/billing-invoices/api";
import { useDebounce } from "@/hooks/useDebounce";
import { formatCurrency, formatDate } from "@/lib/utils";
import { salesPurchaseApi } from "../api";
import { useSalesRegister } from "../queries";
import { BACK, GstCell, PaymentTag, fyToDate } from "../shared";
import type { SalesInvoiceRow, TaxType } from "../types";

export default function SalesRegisterPage() {
  const [params] = useSearchParams();
  const [fyFrom, fyTo] = fyToDate();
  const [dateFrom, setDateFrom] = useState(() => params.get("dateFrom") ?? fyFrom);
  const [dateTo, setDateTo] = useState(() => params.get("dateTo") ?? fyTo);
  const [search, setSearch] = useState("");
  const [taxType, setTaxType] = useState<TaxType | undefined>();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [exporting, setExporting] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const debouncedSearch = useDebounce(search, 300);

  const filters = {
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    search: debouncedSearch.trim() || undefined,
    taxType,
  };
  const { data, isLoading, isFetching } = useSalesRegister({ ...filters, page, limit });
  const sum = data?.summary;

  const exportCsv = async () => {
    setExporting(true);
    try {
      await salesPurchaseApi.exportSales(filters);
    } catch {
      message.error("Export failed");
    } finally {
      setExporting(false);
    }
  };

  const downloadPdf = async (r: SalesInvoiceRow) => {
    setDownloading(r._id);
    try {
      await billingInvoicesApi.downloadDoc(r._id, "pdf", r.invoiceNumber);
    } catch {
      message.error(`Couldn't download ${r.invoiceNumber}`);
    } finally {
      setDownloading(null);
    }
  };

  const columns: ResponsiveColumnsType<SalesInvoiceRow> = [
    {
      title: "Invoice",
      key: "invoice",
      width: 170,
      render: (_, r) => (
        <div>
          <div className="text-sm font-medium">{r.invoiceNumber}</div>
          <div className="text-xs text-muted">
            {formatDate(r.periodStart)} – {formatDate(r.periodEnd)}
          </div>
        </div>
      ),
    },
    {
      title: "Seller",
      key: "seller",
      width: 220,
      ellipsis: true,
      render: (_, r) => (
        <div className="min-w-0">
          <div className="text-sm font-medium truncate">{r.sellerName}</div>
          <div className="text-xs text-muted font-mono truncate">{r.sellerGstin || r.merchantId || "—"}</div>
        </div>
      ),
    },
    {
      title: "PAN",
      dataIndex: "sellerPan",
      key: "pan",
      width: 120,
      render: (v: string) => <span className="text-sm font-mono">{v || "—"}</span>,
    },
    {
      title: "State",
      dataIndex: "sellerState",
      key: "state",
      width: 110,
      mobileHidden: true,
      render: (v: string) => <span className="text-sm">{v || "—"}</span>,
    },
    {
      title: "Shipments",
      dataIndex: "shipmentCount",
      key: "shipmentCount",
      width: 100,
      align: "right",
      mobileHidden: true,
      render: (v: number) => <span className="text-sm tabular-nums">{v}</span>,
    },
    {
      title: "Taxable",
      key: "taxable",
      width: 140,
      align: "right",
      render: (_, r) => (
        <div className="tabular-nums">
          <div className="text-sm">{formatCurrency(r.taxableValue)}</div>
          {r.nilRated > 0 && <div className="text-xs text-[#D97706]">Nil-rated {formatCurrency(r.nilRated)}</div>}
        </div>
      ),
    },
    {
      title: `GST`,
      key: "gst",
      width: 160,
      align: "right",
      render: (_, r) => <GstCell {...r} />,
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
      width: 150,
      render: (_, r) => (
        <div>
          <PaymentTag status={r.paymentStatus} />
          <div className="text-xs text-muted mt-0.5">
            {r.paymentSource === "wallet" ? "Wallet prepaid" : r.statementNumber ? `Credit · ${r.statementNumber}` : "Credit · no statement yet"}
          </div>
        </div>
      ),
    },
    {
      title: "",
      key: "pdf",
      width: 60,
      align: "right",
      fixed: "right",
      render: (_, r) => (
        <Tooltip title="Download PDF">
          <Button size="small" type="text" icon={<FileText size={15} />} loading={downloading === r._id} onClick={() => downloadPdf(r)} />
        </Tooltip>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <FinanceSubHeader
        {...BACK}
        icon={ArrowUpFromLine}
        title="Sales Register"
        subtitle="Every freight invoice SearchCraft issued to sellers"
        right={
          <Button icon={<Download size={14} />} loading={exporting} onClick={exportCsv}>
            Export Excel
          </Button>
        }
      />

      <section>
        <SectionLabel>Summary</SectionLabel>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard label="Invoices" value={String(sum?.count ?? 0)} sub={`${sum?.shipments ?? 0} shipments billed`} icon={Hash} color="#168594" loading={isLoading} />
          <StatCard label="Taxable value" value={formatCurrency(sum?.taxable ?? 0)} sub="Before GST" icon={Package} color="#3B82F6" loading={isLoading} />
          <StatCard label="Output GST" value={formatCurrency(sum?.gst ?? 0)} sub="CGST + SGST + IGST" icon={ReceiptIndianRupee} color="#D97706" loading={isLoading} />
          <StatCard label="Invoice total" value={formatCurrency(sum?.total ?? 0)} sub="Taxable + GST" icon={AlertCircle} color="#C28E4E" loading={isLoading} />
        </div>
      </section>

      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-2">
        <Input
          placeholder="Search invoice no., seller, merchant ID, GSTIN..."
          prefix={<Search size={14} className="text-muted" />}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          allowClear
          className="w-full lg:w-80"
        />
        <Select
          value={taxType}
          onChange={(v) => {
            setTaxType(v);
            setPage(1);
          }}
          placeholder="Any tax type"
          allowClear
          options={[
            { value: "intra", label: "CGST + SGST (same state)" },
            { value: "inter", label: "IGST (other state)" },
          ]}
          className="w-full lg:w-56"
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
        dataSource={data?.invoices ?? []}
        rowKey="_id"
        loading={isLoading || (isFetching && !data)}
        size="middle"
        scroll={{ x: 1350 }}
        locale={{ emptyText: "No seller invoices in this range" }}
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
      <p className="text-xs text-muted">
        Dated by the end of each invoice's billing period. Void invoices are left out. Nil-rated is the part of the taxable value on which no GST was charged.
      </p>
    </div>
  );
}
