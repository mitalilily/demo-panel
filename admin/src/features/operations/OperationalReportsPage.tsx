import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Button, Input, Space, Table, message } from "antd";
import { FileSpreadsheet } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { api } from "@/lib/api";
import { SellerSelect, QueryError, downloadResponse } from "./shared";

export const operationalReportNames: Record<string, string> = {
  user_wise: "User wise report",
  shipping_summary: "Shipping summary",
  recharge_history: "Recharge history",
  shipping_charges: "Shipping charges",
  billing_invoices: "Billing invoices",
};
export default function OperationalReportsPage() {
  const [params] = useSearchParams(),
    raw = params.get("report") || "user_wise",
    kind = raw === "table:billing_invoices" ? "billing_invoices" : raw;
  const [filters, setFilters] = useState<any>({ page: 1 }),
    [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ["operational-report", kind, filters],
    queryFn: async () =>
      (await api.get(`/portal/reports/${kind}`, { params: filters })).data,
  });
  async function download() {
    setBusy(true);
    try {
      const queryString = new URLSearchParams(
        Object.fromEntries(
          Object.entries({ ...filters, download: "1" })
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, String(value)]),
        ),
      );
      await downloadResponse(
        `/portal/reports/${kind}?${queryString}`,
        `demo-panel-${kind}.xlsx`,
      );
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <PageHeader
        icon={FileSpreadsheet}
        title={operationalReportNames[kind] || "Operational report"}
        subtitle="Seller-scoped reports with Excel downloads."
        titleExtra={<Link to="/reports">Custom order report</Link>}
      />
      <div className="rounded-xl border bg-white p-5">
        <Space wrap className="mb-5">
          <SellerSelect
            allowClear
            value={filters.userId}
            onChange={(userId) => setFilters({ ...filters, userId, page: 1 })}
          />
          <Input
            type="date"
            aria-label="From date"
            onChange={(event) =>
              setFilters({
                ...filters,
                from: event.target.value || undefined,
                page: 1,
              })
            }
          />
          <Input
            type="date"
            aria-label="To date"
            onChange={(event) =>
              setFilters({
                ...filters,
                to: event.target.value || undefined,
                page: 1,
              })
            }
          />
          <Button type="primary" loading={busy} onClick={download}>
            Download Excel
          </Button>
        </Space>
        <QueryError error={query.error} />
        <Table<any>
          rowKey={(_, index) => String(index)}
          loading={query.isLoading}
          scroll={{ x: "max-content" }}
          dataSource={query.data?.rows || []}
          columns={(query.data?.columns || []).map((key: string) => ({
            key,
            dataIndex: key,
            title: key.replace(/([A-Z])/g, " $1"),
            render: (value: any) =>
              typeof value === "object"
                ? JSON.stringify(value)
                : String(value ?? "—"),
          }))}
          pagination={{
            current: filters.page,
            pageSize: 25,
            total: query.data?.pagination.total,
            onChange: (page) => setFilters({ ...filters, page }),
          }}
        />
      </div>
    </div>
  );
}
export function DashboardOperations({
  from,
  to,
}: {
  from: string;
  to: string;
}) {
  const query = useQuery({
    queryKey: ["operations-dashboard", from, to],
    queryFn: async () =>
      (await api.get("/portal/dashboard", { params: { from, to } })).data,
    refetchInterval: 60000,
  });
  return (
    <section className="space-y-5">
      <QueryError error={query.error} />
      <div className="grid gap-4 md:grid-cols-3">
        {[
          {
            key: "pickups",
            label: "Pickup requests to review",
            url: "/pickup-requests",
          },
          {
            key: "freezes",
            label: "Pending weight freezes",
            url: "/weight-freezes",
          },
          {
            key: "recharges",
            label: "Recharge reviews",
            url: "/recharge-requests",
          },
        ]
          .filter((item) => query.data?.queue[item.key] != null)
          .map((item) => (
            <Link
              key={item.key}
              to={item.url}
              className="rounded-xl border bg-white p-5"
            >
              <p className="text-sm text-slate-500">{item.label}</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900">
                {query.data?.queue[item.key] || 0}
              </p>
            </Link>
          ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="rounded-xl border bg-white p-5">
          <h2 className="mb-4 font-semibold">Delivery zones with returns</h2>
          <Table<any>
            size="small"
            rowKey="_id"
            loading={query.isLoading}
            dataSource={query.data?.riskZones || []}
            pagination={{ pageSize: 5 }}
            columns={[
              { title: "Pincode", dataIndex: "_id" },
              { title: "Orders", dataIndex: "orders" },
              { title: "RTO", dataIndex: "rto" },
              { title: "RTO %", dataIndex: "rtoPercent" },
            ]}
          />
          <Link to="/reports?report=shipping_summary">Shipping summary</Link>
        </div>
        <div className="rounded-xl border bg-white p-5">
          <h2 className="mb-4 font-semibold">Seller shipment pipeline</h2>
          <Table<any>
            size="small"
            rowKey="_id"
            scroll={{ x: 650 }}
            loading={query.isLoading}
            dataSource={query.data?.topClients || []}
            pagination={{ pageSize: 5 }}
            columns={[
              { title: "Seller", dataIndex: "seller" },
              ...[
                "total",
                "ready",
                "pickup",
                "transit",
                "out",
                "delivered",
                "rto",
              ].map((key) => ({ title: key, dataIndex: key })),
            ]}
          />
          <Link to="/reports?report=user_wise">View user wise report</Link>
        </div>
      </div>
    </section>
  );
}
