import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Table } from "antd";
import { Receipt } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { api } from "@/lib/api";
import { QueryError, sellerName, money, dateTime, Status } from "./shared";

export default function BillingPage() {
  const invoice = useCan(PERMISSIONS.INVOICE_VIEW),
    credit = useCan(PERMISSIONS.CREDIT_BILLING_VIEW),
    wallet = useCan(PERMISSIONS.WALLET_VIEW),
    courier = useCan(PERMISSIONS.COURIER_BILLING_MANAGE),
    cod = useCan(PERMISSIONS.COD_REMITTANCE_VIEW);
  const query = useQuery({
    queryKey: ["billing-overview"],
    queryFn: async () => (await api.get("/portal/billing")).data,
  });
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Receipt}
        title="Billing"
        subtitle="Seller invoices, credit statements, wallet recharges and courier bills in one place."
      />
      <QueryError error={query.error} />
      <div className="grid gap-4 md:grid-cols-3">
        {invoice && (
          <div className="rounded-xl border bg-white p-6">
            <p className="text-sm text-slate-500">Invoiced amount</p>
            <p className="mt-2 text-3xl font-semibold">
              {money(query.data?.invoices?.amount)}
            </p>
            <p className="mt-2 text-sm text-slate-500">
              {query.data?.invoices?.count || 0} invoices
            </p>
          </div>
        )}
        {credit && (
          <div className="rounded-xl border bg-white p-6">
            <p className="text-sm text-slate-500">
              Credit statements outstanding
            </p>
            <p className="mt-2 text-3xl font-semibold">
              {money(query.data?.statements?.amount)}
            </p>
            <p className="mt-2 text-sm text-slate-500">
              {query.data?.statements?.count || 0} open statements
            </p>
          </div>
        )}
        {wallet && (
          <div className="rounded-xl border bg-white p-6">
            <p className="text-sm text-slate-500">Seller wallet balances</p>
            <p className="mt-2 text-3xl font-semibold">
              {money(query.data?.wallet)}
            </p>
            <p className="mt-2 text-sm text-slate-500">
              Across sellers you can access
            </p>
          </div>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {[
          {
            visible: invoice,
            title: "Seller invoices",
            subtitle: "Generate, download and review GST invoices.",
            path: "/billing-invoices",
          },
          {
            visible: credit,
            title: "Prepaid credit",
            subtitle: "Credit limits, statements and settlements.",
            path: "/credit-billing",
          },
          {
            visible: wallet,
            title: "Recharge requests",
            subtitle: "Verify transfers and credit seller wallets.",
            path: "/recharge-requests",
          },
          {
            visible: wallet,
            title: "Wallet ledger",
            subtitle: "Credits, shipping debits and adjustments.",
            path: "/wallet",
          },
          {
            visible: cod,
            title: "COD remittances",
            subtitle: "Collections, payouts and pending remittances.",
            path: "/cod-remittance",
          },
          {
            visible: courier,
            title: "Courier bills",
            subtitle: "Courier invoices, reconciliation and payments.",
            path: "/courier-billing",
          },
        ]
          .filter((item) => item.visible)
          .map((item) => (
            <Link
              key={item.path}
              to={item.path}
              className="rounded-xl border border-slate-200 bg-white p-6 transition-colors hover:border-teal-400"
            >
              <h2 className="font-semibold text-slate-900">
                {item.title}{" "}
                <span className="float-right text-teal-700">→</span>
              </h2>
              <p className="mt-2 text-sm text-slate-500">{item.subtitle}</p>
            </Link>
          ))}
      </div>
      {invoice && (
        <div className="rounded-xl border bg-white p-6">
          <div className="mb-4 flex justify-between">
            <h2 className="font-semibold">Recent invoices</h2>
            <Link to="/billing-invoices">View all invoices</Link>
          </div>
          <Table<any>
            rowKey="_id"
            loading={query.isLoading}
            dataSource={query.data?.recent || []}
            pagination={false}
            scroll={{ x: 750 }}
            columns={[
              { title: "Invoice", dataIndex: "invoiceNumber" },
              { title: "Seller", render: (_, row) => sellerName(row.userId) },
              { title: "Issued", render: (_, row) => dateTime(row.createdAt) },
              { title: "Orders", dataIndex: "orderCount" },
              { title: "Total", render: (_, row) => money(row.totalAmount) },
              {
                title: "Status",
                render: (_, row) => <Status value={row.status} />,
              },
            ]}
          />
        </div>
      )}
    </div>
  );
}
