import { useState } from "react";
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Table,
  Tabs,
  Timeline,
  Upload,
  message,
} from "antd";
import { Plus, RefreshCw, UsersRound } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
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
} from "../../../../shared/PortalKit";
import {
  EarningsTable,
  PartnerSupport,
  Terms,
} from "../../../../shared/FranchisePartnerWorkspace";
import "../../../../shared/network.css";
const root = "/franchises";
export default function FranchisePage() {
  const { can } = useAuth(),
    manage = can(PERMISSIONS.FRANCHISE_MANAGE),
    finance = can(PERMISSIONS.FRANCHISE_SETTLE);
  const [tab, setTab] = useState("partners"),
    [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState<string>(),
    [rev, setRev] = useState(0),
    [partner, setPartner] = useState<string>(),
    [application, setApplication] = useState<Row>(),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState("");
  const refresh = () => setRev((x) => x + 1),
    summary = useResource(api, root + "/summary", rev),
    list = useResource(
      api,
      `${root}/${tab}?page=${page}&search=${encodeURIComponent(search)}&status=${status || ""}`,
      rev,
    );
  async function sync() {
    setBusy(true);
    setFailure("");
    try {
      await api.post(root + "/reconcile");
      message.success("Earnings refreshed from shipment records");
      refresh();
    } catch (e: any) {
      setFailure(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="network-workspace">
      <div className="network-heading">
        <div>
          <h1>Franchise network</h1>
          <p>
            Onboard partners, agree territories and settle their commission in
            one workspace.
          </p>
        </div>
        {finance && (
          <Button icon={<RefreshCw size={15} />} loading={busy} onClick={sync}>
            Sync earnings
          </Button>
        )}
      </div>
      {failure && <Alert type="error" message={failure} />}
      <Feedback loading={summary.loading} error={summary.error}>
        <Metrics
          items={[
            { label: "Active partners", value: summary.data.active || 0 },
            {
              label: "Applications to review",
              value: summary.data.applications || 0,
            },
            {
              label: "Payable commission",
              value: money(summary.data.payablePaise),
            },
            { label: "Paid commission", value: money(summary.data.paidPaise) },
          ]}
        />
      </Feedback>
      <Tabs
        activeKey={tab}
        onChange={(v) => {
          setTab(v);
          setPage(1);
          setStatus(undefined);
          setSearch("");
        }}
        items={[
          { key: "partners", label: "Partners" },
          { key: "applications", label: "Applications" },
          { key: "settlements", label: "Statements & payouts" },
        ]}
      />
      <div className="network-toolbar">
        {tab !== "settlements" && (
          <Input.Search
            key={tab}
            aria-label="Search franchise network"
            placeholder="Name, business or email"
            allowClear
            onSearch={(v) => {
              setSearch(v);
              setPage(1);
            }}
          />
        )}
        <Select
          aria-label="Filter by status"
          allowClear
          placeholder="All statuses"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={(tab === "partners"
            ? ["draft", "active", "suspended"]
            : tab === "applications"
              ? [
                  "new",
                  "contacted",
                  "under_review",
                  "agreement_pending",
                  "approved",
                  "rejected",
                ]
              : ["ready", "approved", "paid", "void"]
          ).map((value) => ({ value, label: label(value) }))}
        />
        <Button onClick={refresh}>Refresh</Button>
      </div>
      <Feedback loading={list.loading} error={list.error}>
        <Table
          rowKey="_id"
          dataSource={list.data.rows || []}
          scroll={{ x: 900 }}
          pagination={{
            current: page,
            total: list.data.total,
            pageSize: 20,
            showSizeChanger: false,
            onChange: setPage,
          }}
          columns={
            tab === "settlements"
              ? statementColumns(finance, refresh)
              : tab === "partners"
                ? [
                    {
                      title: "Partner",
                      render: (_: unknown, r: Row) => (
                        <Button type="link" onClick={() => setPartner(r._id)}>
                          {r.businessName}
                        </Button>
                      ),
                    },
                    {
                      title: "Contact",
                      render: (_: unknown, r: Row) => (
                        <>
                          {r.name}
                          <br />
                          <small>{r.email}</small>
                        </>
                      ),
                    },
                    {
                      title: "Territory",
                      render: (_: unknown, r: Row) =>
                        r.termsHistory
                          ?.slice(-1)[0]
                          ?.territories?.map((t: Row) => t.name)
                          .join(", ") || "To be assigned",
                    },
                    {
                      title: "Status",
                      dataIndex: "status",
                      render: (v: string) => <Status value={v} />,
                    },
                    { title: "Joined", dataIndex: "createdAt", render: day },
                  ]
                : [
                    {
                      title: "Applicant",
                      render: (_: unknown, r: Row) => (
                        <Button type="link" onClick={() => setApplication(r)}>
                          {r.businessName}
                        </Button>
                      ),
                    },
                    {
                      title: "Contact",
                      render: (_: unknown, r: Row) => (
                        <>
                          {r.name}
                          <br />
                          <small>
                            {r.email} · {r.phone}
                          </small>
                        </>
                      ),
                    },
                    {
                      title: "Requested territory",
                      dataIndex: "preferredTerritory",
                    },
                    {
                      title: "Status",
                      dataIndex: "status",
                      render: (v: string) => <Status value={v} />,
                    },
                    { title: "Received", dataIndex: "createdAt", render: day },
                  ]
          }
        />
      </Feedback>
      <Drawer
        title="Review franchise application"
        open={!!application}
        onClose={() => setApplication(undefined)}
        width={680}
        destroyOnClose
        className="network-workspace network-drawer"
      >
        {application && (
          <ApplicationReview
            row={application}
            manage={manage}
            onDone={(id) => {
              setApplication(undefined);
              refresh();
              if (id) setPartner(id);
            }}
          />
        )}
      </Drawer>
      <Drawer
        title={
          <span>
            <UsersRound
              size={17}
              style={{ display: "inline", marginRight: 8 }}
            />
            Franchise partner
          </span>
        }
        open={!!partner}
        onClose={() => setPartner(undefined)}
        width={940}
        destroyOnClose
        className="network-workspace network-drawer"
      >
        {partner && (
          <PartnerDetail
            id={partner}
            manage={manage}
            finance={finance}
            onChange={refresh}
          />
        )}
      </Drawer>
    </div>
  );
}
function ApplicationReview({
  row,
  manage,
  onDone,
}: {
  row: Row;
  manage: boolean;
  onDone: (id?: string) => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <>
      <h2>{row.businessName}</h2>
      <Descriptions
        column={1}
        items={[
          {
            key: "name",
            label: "Contact",
            children: `${row.name} · ${row.email} · ${row.phone}`,
          },
          {
            key: "territory",
            label: "Territory",
            children: row.preferredTerritory,
          },
          {
            key: "experience",
            label: "Experience",
            children: row.experience || "Not supplied",
          },
          {
            key: "message",
            label: "Message",
            children: row.message || "Not supplied",
          },
        ]}
      />
      {error && <Alert type="error" message={error} />}
      <Form
        layout="vertical"
        initialValues={row}
        onFinish={async (v) => {
          setBusy(true);
          try {
            await api.patch(`${root}/applications/${row._id}`, v);
            onDone();
          } catch (e: any) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Fields
          fields={[
            {
              name: "status",
              label: "Review status",
              options: [
                "contacted",
                "under_review",
                "agreement_pending",
                "rejected",
              ],
            },
            {
              name: "notes",
              label: "Internal review notes",
              type: "textarea",
              required: false,
            },
          ]}
        />
        <div className="network-actions">
          {manage && row.status !== "approved" && (
            <>
              <Button htmlType="submit" loading={busy}>
                Save review
              </Button>
              <Button
                type="primary"
                loading={busy}
                disabled={row.status === "rejected"}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const { data } = await api.post(
                      `${root}/applications/${row._id}/onboard`,
                    );
                    onDone(data.partner._id);
                  } catch (e: any) {
                    setError(e.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Start onboarding
              </Button>
            </>
          )}
          {row.partnerId && (
            <Button onClick={() => onDone(row.partnerId)}>Open partner</Button>
          )}
        </div>
      </Form>
    </>
  );
}
function statementColumns(finance: boolean, refresh: () => void): any[] {
  return [
    { title: "Statement", dataIndex: "reference" },
    { title: "Partner", dataIndex: "partnerName" },
    {
      title: "Period",
      render: (_: unknown, r: Row) => `${day(r.from)} – ${day(r.to)}`,
    },
    { title: "Commission", dataIndex: "amountPaise", render: money },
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
      title: "Actions",
      render: (_: unknown, r: Row) => (
        <StatementActions row={r} finance={finance} refresh={refresh} />
      ),
    },
  ];
}
function StatementActions({
  row,
  finance,
  refresh,
}: {
  row: Row;
  finance: boolean;
  refresh: () => void;
}) {
  const [action, setAction] = useState<string>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <>
      <div className="network-actions">
        <Download
          api={api}
          path={`${root}/settlements/${row._id}/pdf`}
          name={`${row.reference}.pdf`}
        >
          PDF
        </Download>
        {finance && row.status === "ready" && (
          <Button onClick={() => setAction("approve")}>Approve</Button>
        )}
        {finance && row.status === "approved" && (
          <Button onClick={() => setAction("paid")}>Record payout</Button>
        )}
        {finance && ["ready", "approved"].includes(row.status) && (
          <Button danger onClick={() => setAction("void")}>
            Void
          </Button>
        )}
      </div>
      <Modal
        title={
          action === "paid"
            ? "Record completed bank payout"
            : `${label(action)} statement`
        }
        open={!!action}
        onCancel={() => setAction(undefined)}
        footer={null}
        destroyOnClose
      >
        <p>
          {row.reference} · {money(row.amountPaise)}
        </p>
        {action === "paid" && (
          <Alert
            type="info"
            message="Record a payment already made to the verified bank account. This action does not transfer money."
            style={{ marginBottom: 16 }}
          />
        )}
        <Form
          layout="vertical"
          onFinish={async (v) => {
            setBusy(true);
            setError("");
            try {
              await api.post(`${root}/settlements/${row._id}/action`, {
                action,
                ...v,
              });
              setAction(undefined);
              refresh();
            } catch (e: any) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {action === "paid" && (
            <Fields
              fields={[
                { name: "paymentReference", label: "Bank payment reference" },
              ]}
            />
          )}
          <Button type="primary" htmlType="submit" loading={busy}>
            Confirm {action === "paid" ? "payout" : action}
          </Button>
          {error && (
            <Alert type="error" message={error} style={{ marginTop: 16 }} />
          )}
        </Form>
      </Modal>
    </>
  );
}
function PartnerDetail({
  id,
  manage,
  finance,
  onChange,
}: {
  id: string;
  manage: boolean;
  finance: boolean;
  onChange: () => void;
}) {
  const [rev, setRev] = useState(0),
    { data, loading, error } = useResource(api, `${root}/partners/${id}`, rev),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState(""),
    [docKind, setDocKind] = useState("signed_agreement"),
    [tab, setTab] = useState("agreement");
  const p = data.partner || {},
    terms = p.termsHistory?.slice(-1)[0];
  const refresh = () => {
    setRev((x) => x + 1);
    onChange();
  };
  const run = async (path: string, values: Row = {}, method = "post") => {
    setBusy(true);
    setFailure("");
    try {
      const { data: result } = await api.request({
        url: path,
        method,
        data: values,
      });
      if (result.oneTimePassword)
        Modal.info({
          title: "Partner login created",
          width: 580,
          content: (
            <>
              <p>
                Share these credentials securely with the partner. The password
                is shown once.
              </p>
              <p>{result.partner.email}</p>
              <Input.TextArea readOnly value={result.oneTimePassword} />
            </>
          ),
        });
      else message.success("Saved");
      refresh();
      return true;
    } catch (e: any) {
      setFailure(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <Feedback loading={loading} error={error}>
      <h2>{p.businessName}</h2>
      <p>
        {p.code} · {p.email}
      </p>
      <div className="network-actions">
        <Status value={p.status || "draft"} />
        {manage && p.status === "active" && (
          <Button
            loading={busy}
            onClick={() =>
              Modal.confirm({
                title: "Reset partner login?",
                content:
                  "Current sessions will end and a new one-time password will be shown.",
                okText: "Reset login",
                onOk: () =>
                  run(`${root}/partners/${id}/reset-login`).then(() => {}),
              })
            }
          >
            Reset login
          </Button>
        )}
        {manage && p.status !== "active" && (
          <Button
            type="primary"
            loading={busy}
            onClick={() => run(`${root}/partners/${id}/activate`)}
          >
            Activate partner login
          </Button>
        )}
        {manage && p.status === "active" && (
          <Button
            danger
            loading={busy}
            onClick={() =>
              Modal.confirm({
                title: "Suspend this partner?",
                content:
                  "Their login will stop working. Earned commission and statements remain in the ledger.",
                okText: "Suspend access",
                onOk: () =>
                  run(`${root}/partners/${id}/suspend`).then(() => {}),
              })
            }
          >
            Suspend access
          </Button>
        )}
      </div>
      {failure && (
        <Alert
          type="error"
          showIcon
          message={failure}
          style={{ marginTop: 16 }}
        />
      )}
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: "agreement", label: "Territory & agreement" },
          { key: "profile", label: "Profile & bank" },
          { key: "earnings", label: "Earnings & statements" },
          {
            key: "support",
            label: `Support (${data.support?.filter((x: Row) => x.status === "open").length || 0})`,
          },
          { key: "activity", label: "Activity" },
        ]}
      />
      {tab === "agreement" && (
        <>
          <section className="network-surface">
            <h2>Commission terms</h2>
            <Terms terms={terms} />
            {manage && (
              <TermsEditor
                key={rev}
                terms={terms}
                busy={busy}
                save={(v) => run(`${root}/partners/${id}/terms`, v, "put")}
              />
            )}
          </section>
          <section className="network-surface">
            <h2>Identity & agreement documents</h2>
            <p>
              Upload and verify identity and a signed agreement before
              activating the account. Agreement signing takes place outside this
              portal.
            </p>
            {data.documents?.map((d: Row) => (
              <div className="network-document" key={d._id}>
                <span>
                  {d.name}
                  <small> · {label(d.kind)}</small>
                  <br />
                  <Status value={d.verifiedAt ? "verified" : "pending"} />
                </span>
                <div className="network-actions">
                  <Download
                    api={api}
                    path={`${root}/documents/${d._id}`}
                    name={d.name}
                  >
                    Download
                  </Download>
                  {manage && !d.verifiedAt && (
                    <Button
                      loading={busy}
                      onClick={() => run(`${root}/documents/${d._id}/verify`)}
                    >
                      Mark verified
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {manage && (
              <div className="network-toolbar">
                <Select
                  aria-label="Document category"
                  value={docKind}
                  onChange={setDocKind}
                  options={[
                    "identity",
                    "agreement",
                    "signed_agreement",
                    "other",
                  ].map((value) => ({ value, label: label(value) }))}
                />
                <Upload
                  showUploadList={false}
                  accept=".pdf,.png,.jpg,.jpeg"
                  beforeUpload={(file) => {
                    if (file.size > 8 * 1024 * 1024) {
                      message.error("Maximum file size is 8 MB");
                      return false;
                    }
                    const body = new FormData();
                    body.append("file", file);
                    body.append("kind", docKind);
                    setBusy(true);
                    api
                      .post(`${root}/partners/${id}/documents`, body, {
                        headers: { "Content-Type": "multipart/form-data" },
                      })
                      .then(refresh)
                      .catch((e) => setFailure(e.message))
                      .finally(() => setBusy(false));
                    return false;
                  }}
                >
                  <Button loading={busy}>Upload document</Button>
                </Upload>
              </div>
            )}
          </section>
        </>
      )}
      {tab === "profile" && (
        <>
          <section className="network-surface">
            <h2>Partner details</h2>
            <Form
              layout="vertical"
              initialValues={p}
              onFinish={(v) => run(`${root}/partners/${id}`, v, "patch")}
            >
              <Fields
                fields={[
                  { name: "name", label: "Contact name" },
                  { name: "businessName", label: "Business name" },
                  { name: "phone", label: "Phone" },
                  { name: "address", label: "Address", required: false },
                  { name: "taxId", label: "Tax ID", required: false },
                  {
                    name: "notes",
                    label: "Internal notes",
                    type: "textarea",
                    required: false,
                  },
                ]}
              />
              {manage && (
                <Button htmlType="submit" type="primary" loading={busy}>
                  Save partner
                </Button>
              )}
            </Form>
          </section>
          <section className="network-surface">
            <h2>Bank account</h2>
            <Status value={p.bank?.status || "pending"} />
            <p>
              {p.bank?.bankName} · {p.bank?.accountName} ·{" "}
              {p.bank?.accountNumber ||
                p.bank?.accountLast4 ||
                "No account supplied"}{" "}
              · {p.bank?.ifsc}
            </p>
            {finance && (
              <>
                <Form
                  layout="vertical"
                  initialValues={p.bank}
                  onFinish={(v) => run(`${root}/partners/${id}/bank`, v, "put")}
                >
                  <Fields
                    fields={[
                      { name: "accountName", label: "Account holder" },
                      { name: "bankName", label: "Bank name" },
                      { name: "accountNumber", label: "Account number" },
                      { name: "ifsc", label: "IFSC" },
                    ]}
                  />
                  <div className="network-actions">
                    <Button htmlType="submit" loading={busy}>
                      Update bank details
                    </Button>
                    {p.bank?.status !== "verified" && (
                      <Button
                        type="primary"
                        loading={busy}
                        onClick={() =>
                          run(`${root}/partners/${id}/bank/verify`)
                        }
                      >
                        Verify bank account
                      </Button>
                    )}
                  </div>
                </Form>
              </>
            )}
          </section>
        </>
      )}
      {tab === "earnings" && (
        <>
          <Metrics
            items={[
              { label: "Shipments", value: data.summary?.shipments || 0 },
              { label: "Earned", value: money(data.summary?.earnedPaise) },
              { label: "Payable", value: money(data.summary?.payablePaise) },
              { label: "Paid", value: money(data.summary?.paidPaise) },
            ]}
          />
          <EarningsTable api={api} admin partnerId={id} revision={rev} />
          <PartnerStatements
            id={id}
            finance={finance}
            rev={rev}
            refresh={refresh}
            run={run}
            busy={busy}
          />
        </>
      )}
      {tab === "support" && (
        <PartnerSupport api={api} admin rows={data.support} refresh={refresh} />
      )}{" "}
      {tab === "activity" && (
        <Timeline
          items={data.events?.map((e: Row) => ({
            children: (
              <>
                <strong>{label(e.action.replace(/\./g, " "))}</strong>
                <div>{e.detail}</div>
                <small>
                  {e.actor} · {day(e.createdAt)}
                </small>
              </>
            ),
          }))}
        />
      )}
    </Feedback>
  );
}
function TermsEditor({
  terms,
  busy,
  save,
}: {
  terms?: Row;
  busy: boolean;
  save: (v: Row) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false),
    options = useResource(api, root + "/options");
  const rates = Object.fromEntries(
    ["parcel", "international", "ftl"].map((k) => [
      k,
      {
        type: terms?.rates?.[k]?.type || "flat",
        value: (terms?.rates?.[k]?.value || 0) / 100,
      },
    ]),
  );
  return (
    <>
      <Button style={{ marginTop: 20 }} onClick={() => setOpen(!open)}>
        {open ? "Close editor" : "Edit territory & commission"}
      </Button>
      {open && (
        <Form
          layout="vertical"
          style={{ marginTop: 20 }}
          initialValues={{
            attribution: terms?.attribution || "territory",
            holdDays: terms?.holdDays ?? 7,
            territories: terms?.territories?.map((t: Row) => ({
              ...t,
              pins: t.pincodes?.join(", "),
            })) || [{ kind: "state" }],
            sellerIds: terms?.sellerIds || [],
            rates,
          }}
          onFinish={async (v) => {
            const values = {
              ...v,
              territories: v.territories.map((t: Row) => ({
                ...t,
                pincodes: (t.pins || "").split(/[\s,]+/).filter(Boolean),
              })),
              sellerIds: v.sellerIds || [],
              rates: Object.fromEntries(
                Object.entries(v.rates).map(([k, r]: [string, any]) => [
                  k,
                  { ...r, value: Math.round(r.value * 100) },
                ]),
              ),
            };
            if (await save(values)) setOpen(false);
          }}
        >
          <Fields
            fields={[
              {
                name: "attribution",
                label: "Orders qualify by",
                options: ["territory", "introduced"],
              },
              {
                name: "holdDays",
                label: "Days after delivery before payable",
                type: "number",
                max: 90,
              },
            ]}
          />
          <Form.Item
            name="sellerIds"
            label="Introduced sellers (for introduced mode)"
          >
            <Select
              mode="multiple"
              showSearch
              optionFilterProp="label"
              loading={options.loading}
              options={options.data.sellers?.map((s: Row) => ({
                value: s._id,
                label: s.businessName || s.name || s.email,
              }))}
            />
          </Form.Item>
          <Form.List name="territories">
            {(fields, { add, remove }) => (
              <>
                {fields.map((f) => (
                  <div key={f.key} className="network-surface">
                    <Fields
                      fields={[
                        {
                          name: [f.name, "kind"],
                          label: "Territory level",
                          options: ["state", "district", "pincode"],
                        },
                        { name: [f.name, "name"], label: "Territory name" },
                        { name: [f.name, "state"], label: "State" },
                        {
                          name: [f.name, "pins"],
                          label: "Covered pincodes",
                          required: false,
                          hint: "Required for district / pincode territories. Comma-separated six-digit codes.",
                        },
                      ]}
                    />
                    {fields.length > 1 && (
                      <Button danger onClick={() => remove(f.name)}>
                        Remove territory
                      </Button>
                    )}
                  </div>
                ))}
                <Button
                  icon={<Plus size={14} />}
                  onClick={() => add({ kind: "state" })}
                >
                  Add territory
                </Button>
              </>
            )}
          </Form.List>
          <h3>Commission on freight, excluding tax</h3>
          {["parcel", "international", "ftl"].map((k) => (
            <div key={k} className="network-form-grid">
              <Form.Item
                name={["rates", k, "type"]}
                label={`${label(k)} rate`}
                rules={[{ required: true }]}
              >
                <Select
                  options={[
                    { value: "flat", label: "INR per shipment" },
                    { value: "percentage", label: "Percentage of freight" },
                  ]}
                />
              </Form.Item>
              <Form.Item
                name={["rates", k, "value"]}
                label="Amount / percent"
                rules={[{ required: true }]}
              >
                <InputNumber min={0} precision={2} style={{ width: "100%" }} />
              </Form.Item>
            </div>
          ))}
          <Alert
            type="info"
            message="Saving creates a new version for future bookings. Existing earnings keep their original rate."
            style={{ marginBottom: 16 }}
          />
          <Button htmlType="submit" type="primary" loading={busy}>
            Save terms
          </Button>
        </Form>
      )}
    </>
  );
}
function PartnerStatements({
  id,
  finance,
  rev,
  refresh,
  run,
  busy,
}: {
  id: string;
  finance: boolean;
  rev: number;
  refresh: () => void;
  run: (path: string, v: Row) => Promise<boolean>;
  busy: boolean;
}) {
  const [page, setPage] = useState(1),
    { data, loading, error } = useResource(
      api,
      `${root}/settlements?partnerId=${id}&page=${page}`,
      rev,
    );
  return (
    <section className="network-surface">
      <h2>Statements</h2>
      {finance && (
        <Form
          layout="vertical"
          onFinish={(v) =>
            run(`${root}/partners/${id}/settlements`, {
              from: v.from + "T00:00:00+05:30",
              to: v.to + "T23:59:59.999+05:30",
            })
          }
        >
          <Fields
            fields={[
              { name: "from", label: "Earnings eligible from", type: "date" },
              { name: "to", label: "Through", type: "date" },
            ]}
          />
          <Button type="primary" htmlType="submit" loading={busy}>
            Generate statement
          </Button>
        </Form>
      )}
      <Feedback loading={loading} error={error}>
        <Table
          style={{ marginTop: 20 }}
          rowKey="_id"
          dataSource={data.rows || []}
          columns={statementColumns(finance, refresh).filter(
            (c) => c.dataIndex !== "partnerName",
          )}
          scroll={{ x: 900 }}
          pagination={{
            current: page,
            total: data.total,
            pageSize: 20,
            showSizeChanger: false,
            onChange: setPage,
          }}
        />
      </Feedback>
    </section>
  );
}
