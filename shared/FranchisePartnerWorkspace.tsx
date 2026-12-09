import { useState } from "react";
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Form,
  Input,
  Table,
  Tabs,
  Tag,
  message,
} from "antd";
import {
  Banknote,
  Download as DownloadIcon,
  HelpCircle,
  MapPin,
  Settings,
} from "lucide-react";
import type { AxiosInstance } from "axios";
import {
  day,
  Download,
  Feedback,
  Fields,
  label,
  Metrics,
  money,
  Status,
  useResource,
  type Row,
} from "./PortalKit";
import "./network.css";
export function Terms({ terms }: { terms?: Row }) {
  return terms ? (
    <>
      <div className="network-actions">
        {terms.territories?.map((t: Row, i: number) => (
          <Tag key={i} color="cyan">
            <MapPin size={12} style={{ display: "inline", marginRight: 5 }} />
            {t.name} · {label(t.kind)}
          </Tag>
        ))}
      </div>
      <p style={{ marginTop: 16 }}>
        Orders qualify by{" "}
        {terms.attribution === "introduced"
          ? "assigned introduced sellers"
          : "pickup territory"}
        . Commission becomes payable {terms.holdDays} days after delivery,
        excluding cancelled, returned or refunded shipments. Changes apply to
        future bookings.
      </p>
      <Descriptions
        column={{ xs: 1, sm: 3 }}
        items={["parcel", "international", "ftl"].map((k) => ({
          key: k,
          label: label(k),
          children:
            terms.rates?.[k]?.type === "flat"
              ? `${money(terms.rates[k].value)} / shipment`
              : `${(terms.rates?.[k]?.value || 0) / 100}% of freight`,
        }))}
      />
    </>
  ) : (
    <Alert
      type="info"
      message="Your administrator has not assigned commission terms yet."
    />
  );
}
export function EarningsTable({
  api,
  admin = false,
  partnerId,
  revision = 0,
}: {
  api: AxiosInstance;
  admin?: boolean;
  partnerId?: string;
  revision?: number;
}) {
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [service, setService] = useState<string>();
  const path = admin
    ? `/franchises/commissions?partnerId=${partnerId}&`
    : `/shipments?search=${encodeURIComponent(search)}&service=${service || ""}&`;
  const { data, loading, error } = useResource(
    api,
    `${path}page=${page}`,
    revision,
  );
  return (
    <>
      {!admin && (
        <div className="network-toolbar">
          <Input.Search
            allowClear
            aria-label="Search shipments"
            placeholder="Shipment, tracking or seller"
            onSearch={(v) => {
              setSearch(v);
              setPage(1);
            }}
          />
          <select
            className="network-select"
            aria-label="Service"
            value={service || ""}
            onChange={(e) => {
              setService(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All services</option>
            {["parcel", "international", "ftl", "adjustment"].map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
          <Download
            api={api}
            path="/shipments/export"
            name="searchcraft-earnings.csv"
          >
            <DownloadIcon
              size={14}
              style={{ display: "inline", marginRight: 6 }}
            />
            Export earnings
          </Download>
        </div>
      )}
      <Feedback loading={loading} error={error}>
        <Table
          rowKey="_id"
          dataSource={data.rows || []}
          scroll={{ x: 950 }}
          pagination={{
            current: page,
            total: data.total,
            pageSize: 20,
            showSizeChanger: false,
            onChange: setPage,
          }}
          columns={[
            {
              title: "Shipment",
              dataIndex: "orderReference",
              render: (v: string, r: Row) => (
                <>
                  <strong>{v}</strong>
                  <small style={{ display: "block" }}>
                    {r.awb || "Tracking pending"}
                  </small>
                </>
              ),
            },
            { title: "Seller", dataIndex: "sellerName" },
            { title: "Service", dataIndex: "service", render: label },
            {
              title: "Route",
              render: (_: unknown, r: Row) =>
                `${r.origin?.city || r.origin?.pincode || "—"} → ${r.destination?.city || "—"}`,
            },
            { title: "Booked", dataIndex: "bookedAt", render: day },
            {
              title: "Shipment status",
              dataIndex: "shipmentStatus",
              render: label,
            },
            { title: "Commission", dataIndex: "amountPaise", render: money },
            {
              title: "Earning status",
              dataIndex: "state",
              render: (v: string) => <Status value={v} />,
            },
            {
              title: "Statement",
              render: (_: unknown, r: Row) =>
                r.settlementId?.reference || "Not yet included",
            },
          ]}
        />
      </Feedback>
    </>
  );
}
export function PartnerSupport({
  api,
  admin = false,
  rows,
  refresh,
}: {
  api: AxiosInstance;
  admin?: boolean;
  rows?: Row[];
  refresh?: () => void;
}) {
  const [rev, setRev] = useState(0),
    resource = useResource(
      api,
      admin ? "/franchises/summary" : "/support",
      rev,
    ),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState("");
  const tickets = admin ? rows || [] : resource.data.rows || [];
  const run = async (path: string, values: Row) => {
    setBusy(true);
    setFailure("");
    try {
      await api.post(path, values);
      message.success("Message sent");
      setRev((x) => x + 1);
      refresh?.();
    } catch (e: any) {
      setFailure(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {failure && <Alert type="error" message={failure} />}
      <Feedback
        loading={!admin && resource.loading}
        error={!admin ? resource.error : undefined}
      >
        {tickets.map((t: Row) => (
          <section className="network-surface" key={t._id}>
            <h3>
              {t.subject} <Status value={t.status} />
            </h3>
            <small>{t.reference}</small>
            {t.messages?.map((m: Row, i: number) => (
              <div key={i} className={`network-thread from-${m.from}`}>
                {m.body}
                <small>
                  {m.actor} · {day(m.at)}
                </small>
              </div>
            ))}
            {t.status === "open" && (
              <Form
                key={`${t._id}-${rev}`}
                onFinish={(v) =>
                  run(`${admin ? "/franchises" : ""}/support/${t._id}/reply`, v)
                }
                layout="vertical"
              >
                <Form.Item
                  name="body"
                  label="Reply"
                  rules={[{ required: true, message: "Write a reply" }]}
                >
                  <Input.TextArea rows={2} />
                </Form.Item>
                <div className="network-actions">
                  <Button htmlType="submit" loading={busy}>
                    Send reply
                  </Button>
                  {admin && (
                    <Button
                      loading={busy}
                      onClick={() =>
                        run(`/franchises/support/${t._id}/reply`, {
                          close: true,
                        })
                      }
                    >
                      Close request
                    </Button>
                  )}
                </div>
              </Form>
            )}
          </section>
        ))}
      </Feedback>
      {!admin && (
        <section className="network-surface">
          <h2>Contact the franchise team</h2>
          <p>
            Ask about a shipment, your agreement, or request a commission
            statement.
          </p>
          <Form
            layout="vertical"
            key={rev}
            onFinish={(v) => run("/support", v)}
          >
            <Fields
              fields={[
                { name: "subject", label: "Subject" },
                { name: "body", label: "How can we help?", type: "textarea" },
              ]}
            />
            <Button htmlType="submit" type="primary" loading={busy}>
              Send request
            </Button>
          </Form>
        </section>
      )}
    </>
  );
}
export default function FranchisePartnerWorkspace({
  api,
}: {
  api: AxiosInstance;
}) {
  const [rev, setRev] = useState(0),
    [tab, setTab] = useState("overview"),
    [drawer, setDrawer] = useState<string>(),
    [page, setPage] = useState(1);
  const { data, loading, error } = useResource(api, "/summary", rev),
    statements = useResource(api, `/settlements?page=${page}`, rev);
  const p = data.partner || {},
    summary = data.summary || {},
    terms = p.termsHistory?.[p.termsHistory.length - 1];
  return (
    <main id="main-content" className="network-workspace">
      <div className="network-heading">
        <div>
          <h1>Your franchise</h1>
          <p>
            {p.businessName ||
              "Shipments, earnings and your agreement, together."}
          </p>
        </div>
        <div className="network-actions">
          <Button
            icon={<HelpCircle size={16} />}
            onClick={() => setDrawer("support")}
          >
            Help & requests{data.openTickets ? ` (${data.openTickets})` : ""}
          </Button>
          <Button
            icon={<Settings size={16} />}
            onClick={() => setDrawer("profile")}
          >
            Account & documents
          </Button>
          <Button onClick={() => setRev((x) => x + 1)}>Refresh</Button>
        </div>
      </div>
      <Feedback loading={loading} error={error}>
        <div className="network-banner">
          <div>
            <h2>
              {terms?.territories?.map((t: Row) => t.name).join(" · ") ||
                "Your territory"}
            </h2>
            <p>
              {p.code} ·{" "}
              {p.status === "active"
                ? "Your network is active"
                : "Your team is reviewing this account"}
            </p>
          </div>
          <MapPin size={40} />
        </div>
        <Metrics
          items={[
            { label: "Attributed shipments", value: summary.shipments || 0 },
            { label: "Earned commission", value: money(summary.earnedPaise) },
            { label: "Payable balance", value: money(summary.payablePaise) },
            { label: "Paid to you", value: money(summary.paidPaise) },
          ]}
        />
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            { key: "overview", label: "Overview" },
            { key: "shipments", label: "Shipments & earnings" },
            { key: "statements", label: "Statements" },
          ]}
        />
        {tab === "overview" && (
          <>
            <section className="network-surface">
              <h2>Your agreement at a glance</h2>
              <Terms terms={terms} />
              <p style={{ marginTop: 18, marginBottom: 0 }}>
                Pending delivery / hold period:{" "}
                <strong>{money(summary.pendingPaise)}</strong>
              </p>
            </section>
            <section className="network-surface">
              <h2>Latest shipments</h2>
              <Table
                rowKey="_id"
                dataSource={data.recent || []}
                pagination={false}
                scroll={{ x: 600 }}
                columns={[
                  { title: "Shipment", dataIndex: "orderReference" },
                  { title: "Service", dataIndex: "service", render: label },
                  {
                    title: "Status",
                    dataIndex: "shipmentStatus",
                    render: label,
                  },
                  {
                    title: "Commission",
                    dataIndex: "amountPaise",
                    render: money,
                  },
                ]}
              />
              <Button type="link" onClick={() => setTab("shipments")}>
                View all shipments
              </Button>
            </section>
          </>
        )}
        {tab === "shipments" && <EarningsTable api={api} revision={rev} />}
        {tab === "statements" && (
          <>
            <p>
              Statements include eligible earnings for the stated period.
              Payments appear after the admin team records the bank reference.
            </p>
            <Feedback loading={statements.loading} error={statements.error}>
              <Table
                rowKey="_id"
                dataSource={statements.data.rows || []}
                scroll={{ x: 750 }}
                pagination={{
                  current: page,
                  total: statements.data.total,
                  pageSize: 20,
                  onChange: setPage,
                  showSizeChanger: false,
                }}
                columns={[
                  { title: "Statement", dataIndex: "reference" },
                  {
                    title: "Period",
                    render: (_: unknown, r: Row) =>
                      `${day(r.from)} – ${day(r.to)}`,
                  },
                  {
                    title: "Commission",
                    dataIndex: "amountPaise",
                    render: money,
                  },
                  {
                    title: "Status",
                    dataIndex: "status",
                    render: (v: string) => <Status value={v} />,
                  },
                  {
                    title: "Payment reference",
                    dataIndex: "paymentReference",
                    render: (v: string) => v || "—",
                  },
                  {
                    title: "Document",
                    render: (_: unknown, r: Row) => (
                      <Download
                        api={api}
                        path={`/settlements/${r._id}/pdf`}
                        name={`${r.reference}.pdf`}
                      >
                        PDF
                      </Download>
                    ),
                  },
                ]}
              />
            </Feedback>
            <Button
              icon={<Banknote size={16} />}
              onClick={() => setDrawer("support")}
            >
              Ask about a settlement
            </Button>
          </>
        )}
      </Feedback>
      <Drawer
        title={drawer === "support" ? "Help & requests" : "Account & documents"}
        open={!!drawer}
        width={760}
        destroyOnClose
        onClose={() => setDrawer(undefined)}
        className="network-workspace network-drawer"
      >
        {drawer === "support" ? (
          <PartnerSupport api={api} refresh={() => setRev((x) => x + 1)} />
        ) : drawer === "profile" ? (
          <PartnerProfile
            api={api}
            documents={data.documents || []}
            onChange={() => setRev((x) => x + 1)}
          />
        ) : null}
      </Drawer>
    </main>
  );
}
function PartnerProfile({
  api,
  documents,
  onChange,
}: {
  api: AxiosInstance;
  documents: Row[];
  onChange: () => void;
}) {
  const { data, loading, error } = useResource(api, "/profile"),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState("");
  const p = data.partner;
  const save = async (path: string, values: Row) => {
    setBusy(true);
    setFailure("");
    try {
      await api.put(path, values);
      message.success(
        path.endsWith("bank")
          ? "Bank details submitted for verification"
          : "Profile saved",
      );
      onChange();
    } catch (e: any) {
      setFailure(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Feedback loading={loading} error={error}>
      {p && (
        <>
          <Tabs
            items={[
              {
                key: "profile",
                label: "Profile",
                children: (
                  <Form
                    layout="vertical"
                    initialValues={p}
                    onFinish={(v) => save("/profile", v)}
                  >
                    <Fields
                      fields={[
                        { name: "name", label: "Contact name" },
                        { name: "phone", label: "Phone" },
                        { name: "address", label: "Address", required: false },
                        { name: "taxId", label: "Tax ID", required: false },
                      ]}
                    />
                    <Button htmlType="submit" type="primary" loading={busy}>
                      Save profile
                    </Button>
                  </Form>
                ),
              },
              {
                key: "bank",
                label: "Bank account",
                children: (
                  <>
                    <Alert
                      type="info"
                      showIcon
                      message={`Verification: ${label(p.bank?.status || "pending")}`}
                      description="Changing bank details requires admin verification before the next statement. An open unpaid statement must be resolved first."
                      style={{ marginBottom: 20 }}
                    />
                    <Form
                      layout="vertical"
                      initialValues={p.bank}
                      onFinish={(v) => save("/profile/bank", v)}
                    >
                      <Fields
                        fields={[
                          { name: "accountName", label: "Account holder" },
                          { name: "bankName", label: "Bank name" },
                          { name: "accountNumber", label: "Account number" },
                          { name: "ifsc", label: "IFSC" },
                        ]}
                      />
                      <Button htmlType="submit" type="primary" loading={busy}>
                        Submit bank details
                      </Button>
                    </Form>
                  </>
                ),
              },
              {
                key: "documents",
                label: "Documents",
                children: (
                  <>
                    <p>
                      Identity and agreement documents are checked by the admin
                      team. Contact the team to replace a document.
                    </p>
                    {documents.map((d) => (
                      <div className="network-document" key={d._id}>
                        <span>
                          {d.name}
                          <br />
                          <Status
                            value={d.verifiedAt ? "verified" : "pending"}
                          />
                        </span>
                        <Download
                          api={api}
                          path={`/documents/${d._id}`}
                          name={d.name}
                        >
                          Download
                        </Download>
                      </div>
                    ))}
                  </>
                ),
              },
              {
                key: "password",
                label: "Password",
                children: (
                  <Form
                    layout="vertical"
                    onFinish={async (v) => {
                      setBusy(true);
                      setFailure("");
                      try {
                        await api.post("/auth/change-password", v);
                        window.location.reload();
                      } catch (e: any) {
                        setFailure(e.response?.data?.error || e.message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Fields
                      fields={[
                        {
                          name: "currentPassword",
                          label: "Current password",
                          type: "password",
                        },
                        {
                          name: "newPassword",
                          label: "New password",
                          type: "password",
                          hint: "At least 12 characters. You will sign in again.",
                        },
                      ]}
                    />
                    <Button type="primary" htmlType="submit" loading={busy}>
                      Change password
                    </Button>
                  </Form>
                ),
              },
            ]}
          />
          {failure && (
            <Alert
              type="error"
              showIcon
              message={failure}
              style={{ marginTop: 16 }}
            />
          )}
        </>
      )}
    </Feedback>
  );
}
