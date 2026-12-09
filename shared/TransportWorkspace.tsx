import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Form,
  Input,
  Modal,
  Select,
  Table,
  Tabs,
  Tag,
  Timeline,
  Upload,
  message,
} from "antd";
import { ArrowRight, Globe2, Plus, Truck } from "lucide-react";
import type { AxiosInstance } from "axios";
import {
  day,
  Download,
  Feedback,
  Fields,
  label,
  money,
  Status,
  useResource,
  type Row,
} from "./PortalKit";
import "./network.css";
const statuses = [
  "requested",
  "reviewing",
  "quoted",
  "confirmed",
  "in_transit",
  "delivered",
  "cancelled",
];
const vehicleTypes = [
  "Pickup (1 tonne)",
  "14 ft truck",
  "17 ft truck",
  "19 ft truck",
  "22 ft truck",
  "32 ft SXL",
  "32 ft MXL",
  "40 ft trailer",
  "Special vehicle",
];
export default function TransportWorkspace({
  api,
  admin = false,
  kind: initialKind = "international",
  canManage = true,
  canSettle = true,
}: {
  api: AxiosInstance;
  admin?: boolean;
  kind?: string;
  canManage?: boolean;
  canSettle?: boolean;
}) {
  const [kind, setKind] = useState(initialKind),
    [status, setStatus] = useState<string>(),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<string>(),
    [create, setCreate] = useState(false);
  useEffect(() => {
    setKind(initialKind);
    setPage(1);
  }, [initialKind]);
  const base = admin ? "/transport-bookings" : "/transport-bookings";
  const { data, loading, error } = useResource(
    api,
    `${base}?kind=${kind}&page=${page}&status=${status || ""}&search=${encodeURIComponent(search)}`,
    revision,
  );
  const refresh = () => setRevision((x) => x + 1);
  return (
    <div className="network-workspace">
      <div className="network-heading">
        <div>
          <h1>
            {admin
              ? "Transport bookings"
              : kind === "ftl"
                ? "Full truck load"
                : "International shipping"}
          </h1>
          <p>
            {admin
              ? "Quote requests, arrange dispatch and keep sellers informed."
              : kind === "ftl"
                ? "A dedicated truck for your goods, with a quote agreed before dispatch."
                : "Send goods across borders. Request a quote, add your documents and follow the shipment."}
          </p>
        </div>
        <div className="network-actions">
          {!admin && (
            <Button
              type="primary"
              icon={<Plus size={16} />}
              onClick={() => setCreate(true)}
            >
              Request {kind === "ftl" ? "a truck" : "a shipment"}
            </Button>
          )}
          <Button onClick={refresh}>Refresh</Button>
        </div>
      </div>
      {admin && (
        <Tabs
          activeKey={kind}
          onChange={(v) => {
            setKind(v);
            setPage(1);
          }}
          items={[
            {
              key: "international",
              label: (
                <span>
                  <Globe2
                    size={15}
                    style={{ display: "inline", marginRight: 8 }}
                  />
                  International
                </span>
              ),
            },
            {
              key: "ftl",
              label: (
                <span>
                  <Truck
                    size={15}
                    style={{ display: "inline", marginRight: 8 }}
                  />
                  Full truck load
                </span>
              ),
            },
          ]}
        />
      )}
      {!admin && (
        <div className="network-banner">
          <div>
            <h2>
              {kind === "ftl"
                ? "Room for the whole load."
                : "Your next destination, connected."}
            </h2>
            <p>
              {kind === "ftl"
                ? "Tell us your route and cargo. Our team will confirm the right vehicle and freight."
                : "Clear freight, customs details and shipment updates in one place."}
            </p>
          </div>
          {kind === "ftl" ? <Truck size={44} /> : <Globe2 size={44} />}
        </div>
      )}
      <div className="network-toolbar">
        <Input.Search
          aria-label="Search bookings"
          placeholder="Reference or destination"
          allowClear
          onSearch={(v) => {
            setSearch(v);
            setPage(1);
          }}
        />
        <Select
          aria-label="Booking status"
          placeholder="All statuses"
          allowClear
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={statuses.map((value) => ({ value, label: label(value) }))}
        />
      </div>
      <Feedback loading={loading} error={error}>
        <Table
          rowKey="_id"
          dataSource={data.rows || []}
          scroll={{ x: 940 }}
          pagination={{
            current: page,
            total: data.total || 0,
            pageSize: 20,
            showSizeChanger: false,
            onChange: setPage,
          }}
          columns={[
            {
              title: "Booking",
              dataIndex: "reference",
              render: (v: string, r: Row) => (
                <Button type="link" onClick={() => setSelected(r._id)}>
                  {v}
                </Button>
              ),
            },
            ...(admin
              ? [
                  {
                    title: "Seller",
                    dataIndex: "userId",
                    render: (u: Row) => u?.businessName || u?.name || "Seller",
                  },
                ]
              : []),
            {
              title: "Route",
              render: (_: unknown, r: Row) => (
                <div className="network-route">
                  {r.origin?.city}
                  <ArrowRight size={14} />
                  {r.destination?.city}
                  <small>{r.destination?.country}</small>
                </div>
              ),
            },
            {
              title: "Cargo",
              render: (_: unknown, r: Row) =>
                `${r.cargo?.weightKg || 0} kg · ${r.cargo?.pieces || 0} packages`,
            },
            { title: "Pickup", dataIndex: "pickupDate", render: day },
            {
              title: "Status",
              dataIndex: "status",
              render: (value: string) => <Status value={value} />,
            },
            {
              title: "Quote",
              render: (_: unknown, r: Row) =>
                r.quote?.amountPaise
                  ? money(r.quote.amountPaise + (r.quote.taxPaise || 0))
                  : "Awaiting quote",
            },
            {
              title: "Payment",
              render: (_: unknown, r: Row) => (
                <Status value={r.billing?.status || "unpaid"} />
              ),
            },
          ]}
        />
      </Feedback>
      <Drawer
        title={`Request ${kind === "ftl" ? "full truck load" : "international shipping"}`}
        open={create}
        onClose={() => setCreate(false)}
        width={760}
        destroyOnClose
        className="network-workspace network-drawer"
      >
        <RequestForm
          api={api}
          kind={kind}
          onDone={(id) => {
            setCreate(false);
            setSelected(id);
            refresh();
          }}
        />
      </Drawer>
      <Drawer
        title="Booking details"
        open={!!selected}
        onClose={() => setSelected(undefined)}
        width={820}
        destroyOnClose
        className="network-workspace network-drawer"
      >
        {selected && (
          <BookingDetail
            api={api}
            id={selected}
            admin={admin}
            canManage={canManage}
            canSettle={canSettle}
            onChange={refresh}
          />
        )}
      </Drawer>
    </div>
  );
}
function RequestForm({
  api,
  kind,
  onDone,
}: {
  api: AxiosInstance;
  kind: string;
  onDone: (id: string) => void;
}) {
  const { data, loading, error } = useResource(api, "/pickup-addresses"),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState(""),
    [key] = useState(() => crypto.randomUUID());
  const addresses = data.addresses || data.pickupAddresses || data.data || [];
  return (
    <Feedback loading={loading} error={error}>
      <Alert
        type="info"
        showIcon
        message="Our team reviews your request and sends a quote. Nothing is charged when you submit."
        style={{ marginBottom: 20 }}
      />
      <Form
        layout="vertical"
        initialValues={{
          cargo: {
            pieces: 1,
            currency: "INR",
            purpose: "commercial",
            incoterm: "DAP",
            vehicleType: vehicleTypes[0],
            loadType: "general",
          },
          destination: { country: kind === "ftl" ? "IN" : "US" },
        }}
        onFinish={async (values) => {
          setBusy(true);
          setFailure("");
          try {
            const r = await api.post("/transport-bookings", {
              ...values,
              kind,
              requestKey: key,
            });
            message.success("Request sent. Your quote will appear here.");
            onDone(r.data.row._id);
          } catch (e: any) {
            setFailure(e.response?.data?.error || e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2>Pickup</h2>
        <Form.Item
          name="pickupAddressId"
          label="Pickup warehouse"
          rules={[{ required: true, message: "Choose a warehouse" }]}
        >
          <Select
            placeholder="Choose a saved warehouse"
            options={addresses.map((r: Row) => ({
              value: r.id || r._id,
              label: `${r.nickname || r.contactName} · ${r.city} ${r.pincode}`,
            }))}
          />
        </Form.Item>
        {!addresses.length && (
          <Alert
            type="warning"
            message="Add a pickup warehouse in Settings before requesting transport."
          />
        )}
        <Fields
          fields={[
            {
              name: "pickupDate",
              label: "Preferred pickup date",
              type: "date",
            },
          ]}
        />
        <h2>Delivery</h2>
        <Fields
          fields={[
            { name: ["destination", "contactName"], label: "Recipient name" },
            { name: ["destination", "phone"], label: "Phone" },
            {
              name: ["destination", "email"],
              label: "Email",
              type: "email",
              required: false,
            },
            { name: ["destination", "address"], label: "Street address" },
            { name: ["destination", "city"], label: "City" },
            { name: ["destination", "state"], label: "State / province" },
            { name: ["destination", "pincode"], label: "Postal code" },
            {
              name: ["destination", "country"],
              label: "Country code",
              hint:
                kind === "ftl"
                  ? "India only: IN"
                  : "Two-letter code, e.g. US, GB, AE",
            },
          ]}
        />
        <h2>Cargo</h2>
        <Fields
          fields={[
            { name: ["cargo", "description"], label: "Description of goods" },
            {
              name: ["cargo", "pieces"],
              label: "Packages",
              type: "number",
              min: 1,
              max: 10000,
            },
            {
              name: ["cargo", "weightKg"],
              label: "Total weight (kg)",
              type: "number",
              min: 0.01,
              max: 100000,
            },
            {
              name: ["cargo", "declaredValue"],
              label: "Declared goods value",
              type: "number",
              min: 0,
            },
            ...(kind === "international"
              ? [
                  {
                    name: ["cargo", "currency"],
                    label: "Currency",
                    options: [
                      "INR",
                      "USD",
                      "EUR",
                      "GBP",
                      "AED",
                      "AUD",
                      "CAD",
                      "SGD",
                      "JPY",
                      "CHF",
                      "CNY",
                    ],
                  },
                  {
                    name: ["cargo", "lengthCm"],
                    label: "Package length (cm)",
                    type: "number",
                    min: 0.1,
                  },
                  {
                    name: ["cargo", "widthCm"],
                    label: "Package width (cm)",
                    type: "number",
                    min: 0.1,
                  },
                  {
                    name: ["cargo", "heightCm"],
                    label: "Package height (cm)",
                    type: "number",
                    min: 0.1,
                  },
                  {
                    name: ["cargo", "purpose"],
                    label: "Purpose",
                    options: ["commercial", "gift", "sample", "personal"],
                  },
                  {
                    name: ["cargo", "hsCode"],
                    label: "HS code",
                    required: false,
                    hint: "Required for commercial goods",
                  },
                  {
                    name: ["cargo", "invoiceNumber"],
                    label: "Invoice number",
                    required: false,
                    hint: "Required for commercial goods",
                  },
                  {
                    name: ["cargo", "incoterm"],
                    label: "Incoterm",
                    options: ["DAP", "DDP", "EXW", "FCA"],
                  },
                ]
              : [
                  {
                    name: ["cargo", "vehicleType"],
                    label: "Vehicle",
                    options: vehicleTypes,
                  },
                  {
                    name: ["cargo", "loadType"],
                    label: "Load type",
                    options: [
                      "general",
                      "fragile",
                      "temperature_controlled",
                      "hazardous",
                    ],
                  },
                ]),
            {
              name: "notes",
              label: "Handling instructions",
              type: "textarea",
              required: false,
            },
          ]}
        />
        {failure && (
          <Alert
            type="error"
            showIcon
            message={failure}
            style={{ marginBottom: 16 }}
          />
        )}
        <Button
          type="primary"
          htmlType="submit"
          loading={busy}
          disabled={!addresses.length}
        >
          Send quote request
        </Button>
      </Form>
    </Feedback>
  );
}
function BookingDetail({
  api,
  id,
  admin,
  canManage,
  canSettle,
  onChange,
}: {
  api: AxiosInstance;
  id: string;
  admin: boolean;
  canManage: boolean;
  canSettle: boolean;
  onChange: () => void;
}) {
  const [rev, setRev] = useState(0),
    { data, loading, error } = useResource(
      api,
      `/transport-bookings/${id}`,
      rev,
    ),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState(""),
    [docKind, setDocKind] = useState("commercial_invoice"),
    [action, setAction] = useState<string>();
  const row = data.row as Row | undefined,
    refresh = () => {
      setRev((x) => x + 1);
      onChange();
    };
  async function run(path: string, body: Row) {
    setBusy(true);
    setFailure("");
    try {
      await api.post(`/transport-bookings/${id}/${path}`, body);
      message.success("Booking updated");
      setAction(undefined);
      refresh();
    } catch (e: any) {
      setFailure(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Feedback loading={loading} error={error}>
      {row && (
        <>
          <div className="network-heading">
            <div>
              <h2>{row.reference}</h2>
              <Status value={row.status} />
              {row.isDemoData && <Tag>Demo data</Tag>}
            </div>
            <div className="network-actions">
              {row.quote?.amountPaise > 0 && (
                <Download
                  api={api}
                  path={`/transport-bookings/${id}/statement`}
                  name={`${row.reference}.pdf`}
                >
                  Download statement
                </Download>
              )}
            </div>
          </div>
          {failure && (
            <Alert
              type="error"
              showIcon
              message={failure}
              style={{ marginBottom: 16 }}
            />
          )}
          {row.cancellationRequestedAt && (
            <Alert
              type="warning"
              message="Cancellation requested"
              description={row.cancellationReason}
              style={{ marginBottom: 16 }}
            />
          )}
          <div className="network-surface">
            <h2>
              {row.origin?.city} → {row.destination?.city}
            </h2>
            <Descriptions
              column={1}
              size="small"
              items={[
                {
                  key: "pickup",
                  label: "Pickup",
                  children: [
                    row.origin?.contactName,
                    row.origin?.address,
                    row.origin?.pincode,
                  ]
                    .filter(Boolean)
                    .join(", "),
                },
                {
                  key: "delivery",
                  label: "Delivery",
                  children: [
                    row.destination?.contactName,
                    row.destination?.address,
                    row.destination?.state,
                    row.destination?.country,
                    row.destination?.pincode,
                  ]
                    .filter(Boolean)
                    .join(", "),
                },
                {
                  key: "contact",
                  label: "Delivery phone",
                  children: row.destination?.phone,
                },
                {
                  key: "date",
                  label: "Preferred pickup",
                  children: day(row.pickupDate),
                },
                {
                  key: "cargo",
                  label: "Goods",
                  children: `${row.cargo?.description} · ${row.cargo?.pieces} packages · ${row.cargo?.weightKg} kg`,
                },
                {
                  key: "value",
                  label: "Declared value",
                  children: `${row.cargo?.currency} ${row.cargo?.declaredValue}`,
                },
                {
                  key: "vehicle",
                  label: row.kind === "ftl" ? "Vehicle" : "Customs",
                  children:
                    row.kind === "ftl"
                      ? row.cargo?.vehicleType
                      : `HS ${row.cargo?.hsCode || "—"} · ${row.cargo?.incoterm || "—"} · ${row.cargo?.purpose || "—"}`,
                },
                {
                  key: "notes",
                  label: "Instructions",
                  children: row.notes || "None",
                },
              ]}
            />
          </div>
          {row.quote?.amountPaise > 0 && (
            <div className="network-surface">
              <h2>
                Quote {money(row.quote.amountPaise + (row.quote.taxPaise || 0))}
              </h2>
              <p>
                Freight {money(row.quote.amountPaise)} + tax{" "}
                {money(row.quote.taxPaise || 0)}. {row.quote.carrier} ·{" "}
                {row.quote.transitDays} transit days. Valid until{" "}
                {day(row.quote.validUntil)}.
              </p>
              {row.quote.notes && <p>{row.quote.notes}</p>}
              <Status value={row.billing?.status || "unpaid"} />
              {row.billing?.reference && (
                <p>Payment reference: {row.billing.reference}</p>
              )}
              {!admin && row.status === "quoted" && (
                <Button
                  type="primary"
                  loading={busy}
                  onClick={() =>
                    Modal.confirm({
                      title: "Accept this quote?",
                      content: `Confirm freight of ${money(row.quote.amountPaise + (row.quote.taxPaise || 0))}. Our team will arrange dispatch after acceptance.`,
                      okText: "Accept quote",
                      onOk: () => run("accept", { version: row.quote.version }),
                    })
                  }
                >
                  Accept quote
                </Button>
              )}
            </div>
          )}
          <div className="network-actions">
            {admin &&
              canManage &&
              ["requested", "reviewing", "quoted"].includes(row.status) && (
                <Button type="primary" onClick={() => setAction("quote")}>
                  Issue / revise quote
                </Button>
              )}
            {admin &&
              canManage &&
              !["delivered", "cancelled"].includes(row.status) && (
                <Button onClick={() => setAction("status")}>
                  Update fulfilment
                </Button>
              )}
            {admin &&
              canSettle &&
              ["confirmed", "in_transit", "delivered"].includes(row.status) &&
              row.billing?.status !== "paid" && (
                <Button onClick={() => setAction("payment")}>
                  Record full payment
                </Button>
              )}
            {!admin &&
              !["delivered", "cancelled"].includes(row.status) &&
              !row.cancellationRequestedAt && (
                <Button danger onClick={() => setAction("cancel")}>
                  {["confirmed", "in_transit"].includes(row.status)
                    ? "Request cancellation"
                    : "Cancel request"}
                </Button>
              )}
          </div>
          {action && (
            <div className="network-surface">
              <h2>{label(action)}</h2>
              <Form
                layout="vertical"
                key={action}
                initialValues={
                  action === "quote"
                    ? {
                        version: row.quote?.version || 0,
                        amount: (row.quote?.amountPaise || 0) / 100,
                        tax: (row.quote?.taxPaise || 0) / 100,
                        carrier: row.quote?.carrier,
                        transitDays: row.quote?.transitDays,
                      }
                    : undefined
                }
                onFinish={(values) =>
                  run(
                    action,
                    action === "quote"
                      ? { ...values, version: row.quote?.version || 0 }
                      : values,
                  )
                }
              >
                <Fields
                  fields={
                    action === "quote"
                      ? [
                          {
                            name: "amount",
                            label: "Freight (INR)",
                            type: "number",
                            min: 0.01,
                          },
                          { name: "tax", label: "Tax (INR)", type: "number" },
                          { name: "carrier", label: "Carrier / fleet" },
                          {
                            name: "transitDays",
                            label: "Transit days",
                            type: "number",
                            min: 1,
                          },
                          {
                            name: "validUntil",
                            label: "Quote expiry",
                            type: "date",
                          },
                          {
                            name: "notes",
                            label: "Quote notes",
                            type: "textarea",
                            required: false,
                          },
                        ]
                      : action === "payment"
                        ? [
                            {
                              name: "reference",
                              label: "Bank / payment reference",
                            },
                          ]
                        : action === "cancel"
                          ? [
                              {
                                name: "reason",
                                label: "Reason",
                                type: "textarea",
                              },
                            ]
                          : [
                              {
                                name: "status",
                                label: "Next status",
                                options:
                                  row.status === "requested"
                                    ? ["reviewing", "cancelled"]
                                    : row.status === "confirmed"
                                      ? ["in_transit", "cancelled"]
                                      : row.status === "in_transit"
                                        ? ["delivered", "cancelled"]
                                        : ["cancelled"],
                              },
                              {
                                name: "carrierReference",
                                label: "Carrier booking / tracking reference",
                                required: false,
                              },
                              {
                                name: "vehicleNumber",
                                label: "Vehicle number (FTL dispatch)",
                                required: false,
                              },
                              {
                                name: "driverName",
                                label: "Driver name (FTL dispatch)",
                                required: false,
                              },
                              {
                                name: "driverPhone",
                                label: "Driver phone (FTL dispatch)",
                                required: false,
                              },
                              { name: "message", label: "Update for seller" },
                            ]
                  }
                />
                <div className="network-actions">
                  <Button htmlType="submit" type="primary" loading={busy}>
                    {action === "payment"
                      ? "Record received payment"
                      : "Save update"}
                  </Button>
                  <Button onClick={() => setAction(undefined)}>Close</Button>
                </div>
              </Form>
            </div>
          )}
          <div className="network-surface">
            <h2>Documents</h2>
            <p>
              PDF, PNG or JPEG, up to 8 MB. Commercial international shipments
              need an invoice before dispatch.
            </p>
            {row.documents?.map((d: Row) => (
              <div className="network-document" key={d._id}>
                <span>
                  {d.name}
                  <small> · {label(d.kind)}</small>
                </span>
                <Download
                  api={api}
                  path={`/transport-bookings/${id}/documents/${d._id}`}
                  name={d.name}
                >
                  Download
                </Download>
              </div>
            ))}
            <div className="network-toolbar">
              <Select
                aria-label="Document category"
                value={docKind}
                onChange={setDocKind}
                options={[
                  "commercial_invoice",
                  "packing_list",
                  "proof_of_delivery",
                  "other",
                ].map((value) => ({ value, label: label(value) }))}
              />
              <Upload
                showUploadList={false}
                accept=".pdf,.png,.jpg,.jpeg"
                beforeUpload={(file) => {
                  if (file.size > 8 * 1024 * 1024) {
                    message.error("Choose a file smaller than 8 MB");
                    return false;
                  }
                  const body = new FormData();
                  body.append("file", file);
                  body.append("kind", docKind);
                  setBusy(true);
                  api
                    .post(`/transport-bookings/${id}/documents`, body, {
                      headers: { "Content-Type": "multipart/form-data" },
                    })
                    .then(refresh)
                    .catch((e) =>
                      setFailure(e.response?.data?.error || e.message),
                    )
                    .finally(() => setBusy(false));
                  return false;
                }}
              >
                <Button loading={busy}>Upload document</Button>
              </Upload>
            </div>
          </div>
          <div className="network-surface">
            <h2>Shipment history</h2>
            <Timeline
              items={[...(row.timeline || [])].reverse().map((event: Row) => ({
                children: (
                  <>
                    <strong>{label(event.status)}</strong>
                    <div>{event.message}</div>
                    <small>
                      {day(event.at)} · {event.actor}
                    </small>
                  </>
                ),
              }))}
            />
          </div>
        </>
      )}
    </Feedback>
  );
}
