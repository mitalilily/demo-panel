import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Select, DatePicker, Skeleton, Button, message } from "antd";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  Legend,
} from "recharts";
import {
  Package,
  Truck,
  MapPin,
  CheckCircle,
  AlertTriangle,
  RotateCcw,
  Download,
  ArrowRight,
  Wallet,
  Users,
  CreditCard,
  Plus,
} from "lucide-react";
import { useAdminDashboard } from "./queries";
import { api } from "@/lib/api";
import {
  QueryError,
  SellerSelect,
  money,
  exportRows,
  downloadResponse,
} from "@/features/operations/shared";

const stages = [
  { name: "All shipments", statuses: [], icon: Package, color: "#1585cf" },
  {
    name: "Pending Pickup",
    statuses: ["created", "processing", "booked", "pickup_initiated"],
    icon: Package,
    color: "#f39337",
  },
  {
    name: "In-Transit",
    statuses: ["shipped", "in_transit"],
    icon: Truck,
    color: "#775ad0",
  },
  {
    name: "Out For Delivery",
    statuses: ["out_for_delivery"],
    icon: MapPin,
    color: "#07a4aa",
  },
  {
    name: "Delivered",
    statuses: ["delivered"],
    icon: CheckCircle,
    color: "#23ad73",
  },
  { name: "NDR", statuses: ["ndr"], icon: AlertTriangle, color: "#e4605a" },
  {
    name: "RTO",
    statuses: ["rto_initiated", "rto_in_transit", "rto_delivered"],
    icon: RotateCcw,
    color: "#dd8f3d",
  },
];
export default function ReferenceDashboard() {
  const [from, setFrom] = useState(dayjs().subtract(6, "day").format("YYYY-MM-DD")),
    [to, setTo] = useState(dayjs().format("YYYY-MM-DD")),
    [userId, setUserId] = useState<string>(),
    [courier, setCourier] = useState<string>();
  const filters = { from, to, userId, serviceProvider: courier };
  const dashboard = useAdminDashboard(filters);
  const portal = useQuery({
    queryKey: ["portal-reference-dashboard", filters],
    queryFn: async () =>
      (await api.get("/portal/dashboard", { params: filters })).data,
  });
  const data = dashboard.data,
    extra = portal.data;
  const total = data?.overview.totalOrders || 0;
  const count = (statuses: string[]) =>
    !statuses.length
      ? total
      : (data?.statusDistribution || [])
          .filter((row) => statuses.includes(row.status))
          .reduce((sum, row) => sum + row.count, 0);
  const chartData = stages
    .slice(1)
    .map((stage) => ({
      name: stage.name,
      count: count(stage.statuses),
      color: stage.color,
    }));
  const info = (
    title: string,
    rows: Array<[string, string | number]>,
    link: string,
    label: string,
  ) => (
    <section className="portal-info-card">
      <h3>{title}</h3>
      {rows.map(([key, value]) => (
        <div className="portal-info-row" key={key}>
          <span>{key}</span>
          <b>{value}</b>
        </div>
      ))}
      <Link to={link}>{label}</Link>
    </section>
  );
  return (
    <div className="portal-dashboard">
      <div className="portal-dashboard-filters">
        <SellerSelect value={userId} allowClear onChange={setUserId} />
        <Select
          aria-label="Courier"
          allowClear
          placeholder="All Couriers"
          value={courier}
          onChange={setCourier}
          options={(data?.courierInsights || []).map((row) => ({
            value: row.courier,
            label: row.courier.replace(/_/g, " "),
          }))}
        />
        <label className="sr-only" htmlFor="overview-date-from">Overview start date</label>
        <label className="sr-only" htmlFor="overview-date-to">Overview end date</label>
        <DatePicker.RangePicker
          id={{start:"overview-date-from",end:"overview-date-to"}}
          allowClear={false}
          value={[dayjs(from), dayjs(to)]}
          onChange={(dates) => {
            if (dates?.[0] && dates[1]) {
              setFrom(dates[0].format("YYYY-MM-DD"));
              setTo(dates[1].format("YYYY-MM-DD"));
            }
          }}
        />
      </div>
      <QueryError error={dashboard.error || portal.error} />
      <section className="portal-welcome">
        <div>

          <h2>
            Shipping overview
          </h2>
          <p>
            The shipment picture for your selected period.
            <br />
            You have <strong>{total} active orders</strong> and{" "}
            <strong>
              {extra?.pendingClients || 0} pending client requests.
            </strong>
          </p>
          <div className="portal-welcome-actions">
            <Link to="/orders/create">
              <Plus size={15} />
              Book Shipment
            </Link>
            <Link to="/order-tracking">
              <MapPin size={15} />
              Track Order
            </Link>
          </div>
        </div>
        <div className="portal-welcome-wallet">
          <span>Available Wallet Balance</span>
          <strong>
            {extra?.walletBalance == null ? "—" : money(extra.walletBalance)}
          </strong>
          <div>
            <span>Today’s Recharge</span>
            <b>
              {extra?.todayRecharge == null ? "—" : money(extra.todayRecharge)}
            </b>
          </div>
        </div>
      </section>
      {dashboard.isLoading ? (
        <Skeleton active paragraph={{ rows: 5 }} />
      ) : (
        <>
          <div className="portal-shipment-cards">
            {stages.map((stage) => (
              <article
                key={stage.name}
                className="portal-shipment-card"
                style={{ "--stage": stage.color } as CSSProperties}
              >
                <span>{stage.name}</span>
                <div>
                  <strong>{count(stage.statuses)}</strong>
                  {stage.statuses.length > 0 && (
                    <small>
                      {total
                        ? Math.round((count(stage.statuses) / total) * 100)
                        : 0}
                      %
                    </small>
                  )}
                </div>
                <button aria-label={`Download ${stage.name.toLowerCase()} report`} className="portal-stage-download" onClick={() => { const params = new URLSearchParams({ from, to, ...(stage.statuses.length ? { status: stage.statuses.join(",") } : {}), ...(userId ? { userId } : {}), ...(courier ? { serviceProvider: courier } : {}) }); void downloadResponse(`/portal/shipments/export?${params}`, "searchcraft-shipments.xlsx").catch(error => message.error(error.message)); }}><Download size={12} /> Download</button>
                <span className="stage-icon">
                  <stage.icon size={21} />
                </span>
              </article>
            ))}
          </div>
          <div className="portal-kpis">
            {[
              {
                title: "Total Orders",
                value: String(total),
                note: "Portal orders this period",
                icon: Package,
              },
              {
                title: "Wallet Balance",
                value:
                  extra?.walletBalance == null
                    ? "—"
                    : money(extra.walletBalance),
                note: `Recharged ${money(extra?.todayRecharge)} today`,
                icon: Wallet,
              },
              {
                title: "Today’s Recharge",
                value:
                  extra?.todayRecharge == null
                    ? "—"
                    : money(extra.todayRecharge),
                note: `${extra?.todayRechargeCount || 0} transactions processed`,
                icon: CreditCard,
              },
              {
                title: "Active Clients",
                value: String(data?.overview.activeSellers || 0),
                note: "Registered clients",
                icon: Users,
              },
            ].map((item) => (
              <article className="portal-kpi" key={item.title}>
                <div className="portal-kpi-icon">
                  <item.icon size={22} />
                </div>
                <span>{item.title}</span>
                <strong>{item.value}</strong>
                <div className="portal-kpi-line">
                  <i />
                </div>
                <small>{item.note}</small>
              </article>
            ))}
          </div>
          <div className="portal-dashboard-charts">
            <section className="portal-chart">
              <h3>Courier-Wise Count</h3>
              <p>Shipment stage distribution</p>
              <div className="portal-chart-body">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 8 }} interval={0} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                      {chartData.map((row) => (
                        <Cell key={row.name} fill={row.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
            <section className="portal-chart">
              <h3>Shipment Trends</h3>
              <p>Daily volume · selected period</p>
              <div className="portal-chart-body">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data?.trends || []}>
                    <defs>
                      <linearGradient
                        id="searchcraft-chart-fill"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor="#168594"
                          stopOpacity={0.3}
                        />
                        <stop
                          offset="100%"
                          stopColor="#168594"
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(value) => dayjs(value).format("DD MMM")}
                      tick={{ fontSize: 9 }}
                    />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="orders"
                      stroke="#168594"
                      fill="url(#searchcraft-chart-fill)"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>
            <section className="portal-chart">
              <h3>Order Status</h3>
              <p>Delivery lifecycle breakdown</p>
              <div className="portal-chart-body">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={chartData.filter((row) => row.count)}
                      dataKey="count"
                      nameKey="name"
                      innerRadius={45}
                      outerRadius={65}
                      paddingAngle={3}
                    >
                      {chartData
                        .filter((row) => row.count)
                        .map((row) => (
                          <Cell key={row.name} fill={row.color} />
                        ))}
                    </Pie>
                    <Tooltip />
                    <Legend iconSize={7} wrapperStyle={{ fontSize: 9 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
          <div className="portal-dashboard-grid">
            {info(
              "Remittance & Payout",
              [
                [
                  "Total COD Amount",
                  extra?.codTotal == null ? "—" : money(extra.codTotal),
                ],
                [
                  "Pending COD Remittance",
                  extra?.codPending == null ? "—" : money(extra.codPending),
                ],
                [
                  "Last Payout",
                  extra?.lastPayout
                    ? dayjs(extra.lastPayout).format("DD MMM YYYY")
                    : "—",
                ],
                [
                  "Upcoming",
                  `${data?.pendingActions.codRemittancesPending || 0} pending remittances`,
                ],
              ],
              "/cod-remittance",
              "View Payouts",
            )}
            {info(
              "Client Insights",
              [
                ["Active Clients", data?.overview.activeSellers || 0],
                ["Pending KYC Requests", data?.pendingActions.kycPending || 0],
                ["Pending Request Clients", extra?.pendingClients || 0],
              ],
              "/reports?report=user_wise",
              "View seller report",
            )}
            {info(
              "NDR Status",
              [
                ["Total NDR Orders", count(["ndr"])],
                ["Pending NDR", data?.alerts.ndrPending || 0],
                ["Pickup Requests", extra?.queue.pickups || 0],
              ],
              "/ops/ndr",
              "Manage NDR",
            )}
            {info(
              "Tickets & Support",
              [
                ["Total Tickets", extra?.tickets?.total || 0],
                ["Open Tickets", extra?.tickets?.open || 0],
                ["Closed Tickets", extra?.tickets?.closed || 0],
              ],
              "/support-tickets",
              "Open Tickets",
            )}
            <section className="portal-info-card">
              <div className="flex items-center justify-between">
                <h3>High-Risk Delivery Zones</h3>
                <button
                  className="portal-inline-link"
                  onClick={() =>
                    exportRows(
                      extra?.riskZones || [],
                      [
                        { title: "Pincode", value: (row) => row._id },
                        { title: "Orders", value: (row) => row.orders },
                        { title: "RTO", value: (row) => row.rto },
                        { title: "RTO %", value: (row) => row.rtoPercent },
                      ],
                      "searchcraft-risk-zones.csv",
                    )
                  }
                >
                  Download in Excel ↓
                </button>
              </div>
              <table>
                <thead>
                  <tr>
                    {["Pincode", "Orders", "RTO", "RTO %"].map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(extra?.riskZones || []).map((row: any) => (
                    <tr key={row._id}>
                      <td>{row._id}</td>
                      <td>{row.orders}</td>
                      <td>{row.rto}</td>
                      <td>{row.rtoPercent}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!extra?.riskZones?.length && (
                <div className="portal-empty">No risk zones detected</div>
              )}
            </section>
            <section className="portal-info-card">
              <h3>Recent Activity</h3>
              {(extra?.activity || []).map((row: any) => (
                <div className="portal-activity-row" key={row._id}>
                  <span className="portal-activity-dot" />
                  <div>
                    <b>{row.actorName}</b>
                    <p>
                      {row.action.replace(/\./g, " ")}{" "}
                      {row.sellerName ? `· ${row.sellerName}` : ""}
                    </p>
                    <small>
                      {dayjs(row.createdAt).format("DD MMM · HH:mm")}
                    </small>
                  </div>
                </div>
              ))}
              {!extra?.activity?.length && (
                <div className="portal-empty">No recent activity</div>
              )}
            </section>
          </div>
          <section className="portal-info-card">
            <div className="flex items-center justify-between">
              <div>
                <h3>Top Clients</h3>
                <small className="portal-subtitle">
                  Order pipeline by client
                </small>
              </div>
              <Link to="/reports?report=user_wise" className="portal-inline-link">
                View all <ArrowRight size={12} className="inline" />
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    {[
                      "Client",
                      "Total",
                      "Ready",
                      "Pickup",
                      "Transit",
                      "Out",
                      "Delivered",
                      "RTO",
                    ].map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(extra?.topClients || []).map((row: any) => (
                    <tr key={row._id}>
                      <td>{row.seller}</td>
                      {[
                        "total",
                        "ready",
                        "pickup",
                        "transit",
                        "out",
                        "delivered",
                        "rto",
                      ].map((key) => (
                        <td key={key}>{row[key]}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <div className="portal-dashboard-links">
            <Link to="/billing">
              Billing overview <ArrowRight size={14} />
            </Link>
            <Button
              onClick={() =>
                downloadResponse(
                  `/portal/reports/shipping_summary?download=1&from=${from}&to=${to}`,
                  "searchcraft-summary.xlsx",
                )
              }
            >
              Download shipping summary
            </Button>
            <Link to="/finance">
              Finance analytics <ArrowRight size={14} />
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
