import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { DatePicker, Input, Pagination } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { BarChart3, ChevronLeft, Search } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import SellerCard, { SellerCardGrid, SellerCardStats } from "@/components/common/SellerCard";
import { useDebounce } from "@/hooks/useDebounce";
import { formatCurrency } from "@/lib/utils";
import { useSellerPerformanceReport, type SellerPerformanceRow } from "./queries";
import { Growth, percent, RiskBar, RiskTag, sellerName, StatCard, useSmartBack } from "./shared";

const { RangePicker } = DatePicker;

/** Far enough back to cover every order, however old. Used for the "All time" view and for a cleared filter. */
const ALL_TIME_START = dayjs("2000-01-01");

// ── Seller card ──

function SellerPerformanceCard({ row, period }: { row: SellerPerformanceRow; period: { from: string; to: string } }) {
  const navigate = useNavigate();

  return (
    <SellerCard
      title={sellerName(row)}
      subtitle={row.merchantId ?? "—"}
      aside={<RiskTag risk={row.risk} />}
      onClick={() => navigate(`/seller-performance/${row.userId}?from=${period.from}&to=${period.to}`)}
      footer={
        <>
          <Growth value={row.growth} />
          <span className={`text-xs ${row.walletBalance < 0 ? "text-danger" : "text-muted"}`}>
            Wallet {formatCurrency(row.walletBalance)}
          </span>
        </>
      }
    >
      <SellerCardStats
        stats={[
          { label: "Shipments", value: row.shipments.toLocaleString("en-IN") },
          { label: "Delivery Rate", value: percent(row.deliveryRate) },
          { label: "NDR Rate", value: percent(row.ndrRate) },
        ]}
      />
    </SellerCard>
  );
}

// ── Page ──

export default function SellerPerformancePage() {
  const today = dayjs();
  const goBack = useSmartBack("/finance");
  const [searchParams, setSearchParams] = useSearchParams();

  // Read-once-at-mount initial values, from the URL when present.
  const [dateRange, setDateRange] = useState<[Dayjs, Dayjs]>(() => {
    const f = searchParams.get("from");
    const to = searchParams.get("to");
    if (f && to && dayjs(f).isValid() && dayjs(to).isValid()) return [dayjs(f), dayjs(to)];
    return [today.startOf("month"), today];
  });
  const [search, setSearch] = useState(() => searchParams.get("search") ?? "");
  const debouncedSearch = useDebounce(search, 250);
  const [page, setPage] = useState(() => Math.max(1, Number(searchParams.get("page")) || 1));
  const [pageSize, setPageSize] = useState(() => Number(searchParams.get("pageSize")) || 12);

  const period = { from: dateRange[0].format("YYYY-MM-DD"), to: dateRange[1].format("YYYY-MM-DD") };

  const { data, isLoading, isPlaceholderData } = useSellerPerformanceReport(period);
  const loading = isLoading || isPlaceholderData;
  const t = data?.totals;

  const sellers = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const rows = data?.sellers ?? [];
    if (!q) return rows;
    return rows.filter((r) => [r.businessName, r.name, r.email, r.merchantId].some((v) => v?.toLowerCase().includes(q)));
  }, [data, debouncedSearch]);

  // Search, date range or page size changing can move a seller off the current page or shrink
  // the list below it, so always land back on page 1 rather than showing an empty page.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setPage(1), [debouncedSearch, period.from, period.to, pageSize]);

  // Keep this page's own URL in sync with its filters.
  useEffect(() => {
    const next: Record<string, string> = { from: period.from, to: period.to };
    if (debouncedSearch.trim()) next.search = debouncedSearch.trim();
    if (page !== 1) next.page = String(page);
    if (pageSize !== 12) next.pageSize = String(pageSize);
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period.from, period.to, debouncedSearch, page, pageSize]);

  const pagedSellers = useMemo(() => sellers.slice((page - 1) * pageSize, page * pageSize), [sellers, page, pageSize]);

  return (
    <div className="space-y-5">
      <button onClick={goBack} className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors bg-transparent border-none cursor-pointer p-0">
        <ChevronLeft size={13} /> Back
      </button>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <PageHeader card={false} icon={BarChart3} title="Seller Performance" subtitle="Shipments, delivery, growth and financial health of each seller" />
        <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
          <RangePicker
            value={dateRange}
            onChange={(vals) => setDateRange(vals && vals[0] && vals[1] ? [vals[0], vals[1]] : [ALL_TIME_START, today])}
            disabledDate={(d) => d.isAfter(today, "day")}
            allowClear
            format="DD MMM YYYY"
            presets={[
              { label: "This month", value: [today.startOf("month"), today] },
              { label: "Last month", value: [today.subtract(1, "month").startOf("month"), today.subtract(1, "month").endOf("month")] },
              { label: "Last 30 days", value: [today.subtract(29, "day"), today] },
              { label: "Last 90 days", value: [today.subtract(89, "day"), today] },
              { label: "All time", value: [ALL_TIME_START, today] },
            ]}
          />
        </div>
      </div>

      {/* ── Stats ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Total Sellers"
          value={t?.sellers ?? 0}
          sub={t ? `${t.activeSellers} shipped in this period` : undefined}
          color="#168594"
          loading={loading}
        />
        <StatCard
          label="Total Shipments"
          value={(t?.shipments ?? 0).toLocaleString("en-IN")}
          sub={t ? `${t.attempted.toLocaleString("en-IN")} attempted` : undefined}
          color="#3B82F6"
          loading={loading}
        />
        <StatCard
          label="Delivery Rate"
          value={t?.deliveryRate == null ? "—" : `${t.deliveryRate}%`}
          sub={t ? `${t.delivered.toLocaleString("en-IN")} of ${t.attempted.toLocaleString("en-IN")} attempted` : undefined}
          color="#10B981"
          loading={loading}
        />
        <StatCard
          label="NDR Rate"
          value={t?.ndrRate == null ? "—" : `${t.ndrRate}%`}
          sub={t ? `${t.ndr.toLocaleString("en-IN")} open NDR` : undefined}
          color="#D97706"
          loading={loading}
        />
        <StatCard
          label="RTO Rate"
          value={t?.rtoRate == null ? "—" : `${t.rtoRate}%`}
          sub={t ? `${t.rto.toLocaleString("en-IN")} of ${t.attempted.toLocaleString("en-IN")} attempted` : undefined}
          color="#0891B2"
          loading={loading}
        />
        <StatCard
          label="Negative Wallet Sellers"
          value={t?.negativeWalletSellers ?? 0}
          sub="Wallet balance below zero"
          color="#DC2626"
          loading={loading}
        />
        <StatCard
          label="Advance Outstanding"
          value={formatCurrency(t?.advanceOutstanding ?? 0)}
          sub="Bank advances not recovered"
          color="#168594"
          loading={loading}
        />
      </div>

      <RiskBar counts={t?.risk} loading={loading} />

      {/* ── Seller-wise list ── */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">Seller-wise Performance</h2>
            <span className="text-xs font-medium rounded-full px-2 py-0.5 bg-primary-bg text-primary">
              {sellers.length} seller{sellers.length === 1 ? "" : "s"}
            </span>
          </div>
          <Input
            placeholder="Search seller or merchant ID..."
            prefix={<Search size={13} className="text-muted" />}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            allowClear
            className="w-full sm:w-64"
          />
        </div>

        <SellerCardGrid loading={loading} isEmpty={sellers.length === 0} empty="No sellers match this period or search">
          {pagedSellers.map((r) => (
            <SellerPerformanceCard key={r.userId} row={r} period={period} />
          ))}
        </SellerCardGrid>

        {!loading && sellers.length > pageSize && (
          <div className="flex justify-center sm:justify-end mt-4">
            <Pagination
              current={page}
              pageSize={pageSize}
              total={sellers.length}
              onChange={(p, size) => { setPage(p); setPageSize(size); }}
              showSizeChanger
              pageSizeOptions={["12", "24", "48", "96"]}
              showTotal={(total, range) => `${range[0]}–${range[1]} of ${total} sellers`}
              responsive
            />
          </div>
        )}
        <p className="text-xs text-muted mt-3">Click a seller to see their full performance, with charts. Wallet, pending COD and advances are current balances.</p>
      </div>
    </div>
  );
}
