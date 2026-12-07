import { useMemo, useState, type ReactNode } from "react";
import { Button, Drawer, Table } from "antd";
import { Link } from "react-router-dom";
import { Wallet, Banknote, CalendarClock, ExternalLink, TrendingUp, TrendingDown } from "lucide-react";
import Card from "@/components/common/Card";
import { Skeleton } from "@/components/common/Skeleton";
import { formatCurrency, formatDate, formatCourierDisplay } from "@/lib/utils";
import { useSellerPnlDetail, useSellerWallet, useSellerPendingCod } from "../queries";
import type { CourierPnlRow } from "../types";
import type { PeriodParams } from "../api";
import NotCostedModal from "./NotCostedModal";
import { BreakdownTable, CostCell, MarginCell, PaidCell, PartialNote } from "./figures";

interface Props {
  open: boolean;
  onClose: () => void;
  userId: string | null;
  period: PeriodParams;
  periodLabel: string;
}

export default function SellerPnlDrawer({ open, onClose, userId, period, periodLabel }: Props) {
  const { data, isLoading } = useSellerPnlDetail(open ? userId : null, period);
  const { data: walletData, isLoading: walletLoading } = useSellerWallet(open ? userId : null);
  const { data: codData, isLoading: codLoading } = useSellerPendingCod(open ? userId : null);

  const sellerName = data?.seller.businessName || data?.seller.name || "Seller";
  const totals = data?.totals;
  const [notCostedOpen, setNotCostedOpen] = useState(false);

  const pendingCodAmount = useMemo(() => {
    if (!codData?.remittances) return null;
    return codData.remittances.reduce((sum, r) => sum + (r.remittableAmount ?? 0), 0);
  }, [codData]);

  const nextPayoutDate = useMemo(() => {
    if (!codData?.remittances) return null;
    const dates = codData.remittances
      .map((r) => r.expectedPayoutAt)
      .filter((d): d is string => !!d)
      .sort();
    return dates[0] ?? null;
  }, [codData]);

  const walletBalance = walletData?.wallet?.balance ?? null;
  const marginPositive = (totals?.margin?.total ?? 0) >= 0;

  return (
    <Drawer
      title={
        <div className="flex items-center justify-between gap-3 pr-8">
          <div className="flex items-center gap-3">
            {/* Avatar */}
            <div className="w-9 h-9 rounded-lg bg-primary-bg flex items-center justify-center shrink-0">
              <span className="text-sm font-bold text-primary">
                {(sellerName)[0]?.toUpperCase() ?? "?"}
              </span>
            </div>
            <div>
              <div className="font-semibold text-sm text-foreground leading-tight">{sellerName}</div>
              <div className="text-xs text-muted font-normal">{periodLabel}</div>
            </div>
          </div>
          {userId && (
            <Link to={`/users-management/${userId}`} onClick={onClose}>
              <Button size="small" icon={<ExternalLink size={13} />} className="text-xs">Profile</Button>
            </Link>
          )}
        </div>
      }
      open={open}
      onClose={onClose}
      width={860}
      destroyOnClose
    >
      {isLoading || !data || !totals ? (
        <div className="space-y-4" aria-busy="true">
          <div className="grid grid-cols-3 gap-3">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
          <Skeleton className="h-10 rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : (
        <div className="space-y-6">

          {/* ── Financial snapshot cards ── */}
          <div className="grid grid-cols-3 gap-3">
            <SnapCard
              icon={<Wallet size={16} className="text-primary" />}
              bgClass="bg-primary-bg"
              label="Wallet Balance"
              loading={walletLoading}
              href={userId ? `/wallet?userId=${userId}` : undefined}
              onLinkClick={onClose}
            >
              {walletBalance !== null ? (
                <span className={walletBalance < 0 ? "text-danger" : "text-foreground"}>
                  {formatCurrency(walletBalance)}
                </span>
              ) : <span className="text-muted">—</span>}
            </SnapCard>

            <SnapCard
              icon={<Banknote size={16} className="text-muted" />}
              bgClass="bg-accent-bg"
              label="Pending COD"
              loading={codLoading}
              href={userId ? `/cod-remittance?userId=${userId}` : undefined}
              onLinkClick={onClose}
            >
              {pendingCodAmount !== null ? (
                <span className={pendingCodAmount > 0 ? "text-foreground font-bold" : "text-muted"}>
                  {formatCurrency(pendingCodAmount)}
                </span>
              ) : <span className="text-muted">—</span>}
            </SnapCard>

            <SnapCard
              icon={<CalendarClock size={16} className="text-success" />}
              bgClass="bg-success-bg"
              label="Next COD Payout"
              loading={codLoading}
            >
              {nextPayoutDate ? (
                <span className="text-success">{formatDate(nextPayoutDate)}</span>
              ) : (
                <span className="text-muted text-sm font-normal">No pending</span>
              )}
            </SnapCard>
          </div>

          {/* ── P&L headline banner ── */}
          {totals.margin !== null && (
            <div className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-4 ${
              marginPositive
                ? "bg-success-bg border-success/30"
                : "bg-danger-bg border-danger/30"
            }`}>
              <div className="flex items-center gap-2">
                {marginPositive
                  ? <TrendingUp size={18} className="text-success shrink-0" />
                  : <TrendingDown size={18} className="text-danger shrink-0" />}
                <div>
                  <div className={`text-lg font-bold tabular-nums ${marginPositive ? "text-success" : "text-danger"}`}>
                    {formatCurrency(totals.margin.total)}
                  </div>
                  <div className="text-xs text-muted">
                    {marginPositive ? "Margin" : "Loss"} this month
                    {totals.marginPercent !== null && ` · ${totals.marginPercent}%`}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-semibold text-foreground tabular-nums">
                  {formatCurrency(totals.sellerPaid.total)}
                </div>
                <div className="text-xs text-muted">seller paid</div>
              </div>
            </div>
          )}

          {/* ── P&L breakdown ── */}
          <div>
            <div className="flex items-center justify-between gap-3 mb-3">
              <div className="text-sm font-semibold text-foreground">Profit & Loss</div>
              {totals.costedOrders < totals.orders && (
                <Button type="link" size="small" className="px-0 text-xs text-muted" onClick={() => setNotCostedOpen(true)}>
                  {totals.orders - totals.costedOrders} orders without cost →
                </Button>
              )}
            </div>
            <BreakdownTable f={totals} />
            <PartialNote f={totals} />
            <NotCostedModal
              open={notCostedOpen}
              onClose={() => setNotCostedOpen(false)}
              period={period}
              periodLabel={periodLabel}
              userId={userId ?? undefined}
            />
          </div>

          {/* ── Notes ── */}
          <div className="rounded-xl border border-border-light bg-surface-muted px-4 py-3 space-y-2">
            <div className="text-xs font-semibold text-tertiary uppercase tracking-wide">Notes</div>
            <InfoLine label="GST (included in seller paid)">{formatCurrency(totals.gst)}</InfoLine>
            {totals.courierGst !== null && (
              <InfoLine label="GST (included in courier cost)">{formatCurrency(totals.courierGst)}</InfoLine>
            )}
            <InfoLine label="Cancelled orders">Not counted</InfoLine>
          </div>

          {/* ── By courier ── */}
          <div>
            <div className="text-sm font-semibold text-foreground mb-3">Breakdown by Courier</div>
            <Table<CourierPnlRow>
              size="small"
              rowKey="courier"
              pagination={false}
              dataSource={data.couriers}
              scroll={{ x: 680 }}
              locale={{ emptyText: "No booked B2C orders this month" }}
              columns={[
                {
                  title: "Courier",
                  key: "courier",
                  render: (_, r) => (
                    <div>
                      <div className="text-sm font-medium text-foreground">{r.courierName}</div>
                      {r.variants.length > 0 && (
                        <div className="text-xs text-muted">{r.variants.map(formatCourierDisplay).join(" · ")}</div>
                      )}
                    </div>
                  ),
                },
                {
                  title: "Orders",
                  dataIndex: "orders",
                  align: "right",
                  width: 70,
                  render: (v: number) => <span className="tabular-nums font-medium text-foreground">{v}</span>,
                },
                {
                  title: "Seller Paid",
                  key: "paid",
                  align: "right",
                  width: 140,
                  render: (_, r) => <PaidCell f={r} />,
                },
                {
                  title: "Courier Cost",
                  key: "cost",
                  align: "right",
                  width: 140,
                  render: (_, r) => <CostCell f={r} />,
                },
                {
                  title: "Margin",
                  key: "margin",
                  align: "right",
                  width: 120,
                  render: (_, r) => <MarginCell f={r} />,
                },
              ]}
            />
          </div>
        </div>
      )}
    </Drawer>
  );
}

// ── SnapCard ─────────────────────────────────────────────────────────────────

function SnapCard({
  icon, bgClass, label, loading, href, onLinkClick, children,
}: {
  icon: ReactNode;
  bgClass: string;
  label: string;
  loading?: boolean;
  href?: string;
  onLinkClick?: () => void;
  children: ReactNode;
}) {
  return (
    <Card padding="sm">
      <div className="flex items-center justify-between gap-1 mb-2">
        <div className="flex items-center gap-1.5">
          <div className={`rounded-md ${bgClass} p-1.5`}>{icon}</div>
          <span className="text-xs text-muted">{label}</span>
        </div>
        {href && (
          <Link to={href} onClick={onLinkClick} className="text-muted hover:text-primary transition-colors">
            <ExternalLink size={12} />
          </Link>
        )}
      </div>
      {loading ? (
        <Skeleton className="h-5 w-24 rounded" />
      ) : (
        <div className="text-base font-bold tabular-nums">{children}</div>
      )}
    </Card>
  );
}

function InfoLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-muted">{label}</span>
      <span className="text-sm tabular-nums text-foreground">{children}</span>
    </div>
  );
}
