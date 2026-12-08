import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tabs,
  Upload,
  message,
} from "antd";
import { Link } from "react-router-dom";
import { Scale, Webhook as WebhookIcon } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { api } from "@/lib/api";
import {
  SellerSelect,
  sellerName,
  Status,
  QueryError,
  dateTime,
  downloadResponse,
} from "./shared";

const required = [{ required: true, message: "Required" }];
export function Evidence({
  kind,
  id,
}: {
  kind: "freezes" | "discrepancies" | "international";
  id: string;
}) {
  const [busy, setBusy] = useState(false),
    [note, setNote] = useState("");
  const query = useQuery({
    queryKey: ["operation-evidence", kind, id],
    queryFn: async () =>
      (await api.get(`/operation-documents/${kind}/${id}`)).data,
  });
  async function upload(file: File) {
    setBusy(true);
    try {
      const data = new FormData();
      data.append("file", file);
      data.append("note", note);
      await api.post(`/operation-documents/${kind}/${id}`, data);
      setNote("");
      message.success("Evidence uploaded");
      await query.refetch();
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
    return false;
  }
  return (
    <div className="mt-6">
      <h3 className="mb-3 font-semibold">Evidence and documents</h3>
      <QueryError error={query.error} />
      <Space.Compact className="mb-3 w-full">
        <Input
          placeholder="Evidence note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={2000}
        />
        <Upload
          beforeUpload={upload}
          accept=".pdf,.jpg,.jpeg,.png"
          showUploadList={false}
          disabled={busy}
        >
          <Button loading={busy}>Upload file</Button>
        </Upload>
      </Space.Compact>
      <p className="mb-3 text-xs text-slate-500">
        PDF, PNG or JPEG · up to 10 MB · access restricted to authorized staff
      </p>
      <Table<any>
        size="small"
        rowKey="_id"
        pagination={false}
        dataSource={query.data?.rows || []}
        columns={[
          { title: "File", dataIndex: "originalName" },
          { title: "Note", dataIndex: "note" },
          {
            title: "Action",
            render: (_, row) => (
              <Button
                size="small"
                onClick={() =>
                  downloadResponse(
                    `/operation-document-files/${row._id}`,
                    row.originalName,
                  ).catch((error) => message.error(error.message))
                }
              >
                Download
              </Button>
            ),
          },
        ]}
      />
    </div>
  );
}
export function WeightFreezesPage() {
  const [filters, setFilters] = useState<any>({ page: 1 }),
    [create, setCreate] = useState(false),
    [review, setReview] = useState<any>(),
    [detail, setDetail] = useState<any>(),
    [form] = Form.useForm(),
    [reviewForm] = Form.useForm(),
    [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ["weight-freezes", filters],
    queryFn: async () =>
      (await api.get("/weight-management/freezes", { params: filters })).data,
  });
  async function run(work: () => Promise<any>) {
    setBusy(true);
    try {
      await work();
      message.success("Saved");
      setCreate(false);
      setReview(undefined);
      form.resetFields();
      await query.refetch();
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <PageHeader
        icon={Scale}
        title="Weight freezes"
        subtitle="Review product weight agreements, retain evidence and record defreeze decisions."
        titleExtra={
          <Button type="primary" onClick={() => setCreate(true)}>
            Request weight freeze
          </Button>
        }
      />
      <Alert
        type="info"
        message="A panel approval records the agreed product measurements. Courier billing still follows the carrier's accepted agreement and measured shipment weight."
      />
      <QueryError error={query.error} />
      <div className="rounded-xl border bg-white p-5">
        <Space wrap className="mb-4">
          <Input.Search
            placeholder="Search SKU or product"
            onSearch={(search) => setFilters({ ...filters, search, page: 1 })}
          />
          <SellerSelect
            allowClear
            value={filters.userId}
            onChange={(userId) => setFilters({ ...filters, userId, page: 1 })}
          />
          <Select
            allowClear
            placeholder="All statuses"
            style={{ width: 170 }}
            onChange={(status) => setFilters({ ...filters, status, page: 1 })}
            options={["requested", "accepted", "rejected", "defrozen"].map(
              (value) => ({ value, label: value }),
            )}
          />
        </Space>
        <Table<any>
          rowKey="_id"
          loading={query.isLoading}
          dataSource={query.data?.rows || []}
          scroll={{ x: 900 }}
          pagination={{
            current: filters.page,
            total: query.data?.pagination.total,
            pageSize: 25,
            onChange: (page) => setFilters({ ...filters, page }),
          }}
          columns={[
            { title: "Seller", render: (_, row) => sellerName(row.userId) },
            { title: "SKU", dataIndex: "sku" },
            { title: "Product", dataIndex: "productName" },
            { title: "Weight", render: (_, row) => `${row.weightKg} kg` },
            {
              title: "Dimensions",
              render: (_, row) =>
                `${row.length} × ${row.breadth} × ${row.height} cm`,
            },
            {
              title: "Status",
              render: (_, row) => <Status value={row.status} />,
            },
            {
              title: "Actions",
              render: (_, row) => (
                <Space>
                  <Button size="small" onClick={() => setDetail(row)}>
                    Evidence
                  </Button>
                  <Button
                    size="small"
                    onClick={() => {
                      reviewForm.resetFields();
                      setReview(row);
                    }}
                  >
                    Review
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </div>
      <Modal
        title="Request weight freeze"
        open={create}
        onCancel={() => setCreate(false)}
        onOk={() => form.submit()}
        confirmLoading={busy}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) =>
            run(() => api.post("/weight-management/freezes", values))
          }
        >
          <Form.Item name="userId" label="Seller" rules={required}>
            <SellerSelect />
          </Form.Item>
          {["sku", "productName"].map((key) => (
            <Form.Item
              key={key}
              name={key}
              label={key === "sku" ? "SKU" : "Product name"}
              rules={required}
            >
              <Input />
            </Form.Item>
          ))}
          <div className="grid grid-cols-2 gap-x-4">
            {["weightKg", "length", "breadth", "height"].map((key) => (
              <Form.Item
                key={key}
                name={key}
                label={key === "weightKg" ? "Weight (kg)" : `${key} (cm)`}
                rules={required}
              >
                <InputNumber min={0.001} style={{ width: "100%" }} />
              </Form.Item>
            ))}
          </div>
          <Form.Item name="reason" label="Reason" rules={required}>
            <Input.TextArea maxLength={2000} />
          </Form.Item>
        </Form>
      </Modal>
      <Modal
        title={`Review ${review?.sku || "weight freeze"}`}
        open={!!review}
        onCancel={() => setReview(undefined)}
        onOk={() => reviewForm.submit()}
        confirmLoading={busy}
      >
        <Form
          form={reviewForm}
          layout="vertical"
          onFinish={(values) =>
            run(() =>
              api.post(`/weight-management/freezes/${review._id}/action`, {
                ...values,
                revision: review.revision,
              }),
            )
          }
        >
          <Form.Item name="action" label="Decision" rules={required}>
            <Select
              options={(review?.status === "requested"
                ? ["accept", "reject"]
                : review?.status === "accepted"
                  ? ["defreeze"]
                  : ["request"]
              ).map((value) => ({ value, label: value }))}
            />
          </Form.Item>
          <Form.Item name="note" label="Review note" rules={required}>
            <Input.TextArea maxLength={2000} />
          </Form.Item>
        </Form>
      </Modal>
      <Drawer
        title="Weight freeze evidence"
        open={!!detail}
        onClose={() => setDetail(undefined)}
        width={720}
      >
        {detail && (
          <>
            <Descriptions
              column={1}
              items={[
                { label: "Product", children: detail.productName },
                { label: "SKU", children: detail.sku },
                { label: "Reason", children: detail.reason },
                { label: "Review", children: detail.reviewNote },
              ]}
            />
            <Evidence kind="freezes" id={detail._id} />
          </>
        )}
      </Drawer>
    </div>
  );
}
export function WebhookMonitorPage() {
  const [tab, setTab] = useState("deliveries"),
    [page, setPage] = useState(1),
    [userId, setUserId] = useState<string>(),
    [status, setStatus] = useState<string>(),
    [detail, setDetail] = useState<any>(),
    [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ["webhook-monitor", tab, page, userId, status],
    queryFn: async () =>
      (
        await api.get(`/webhooks/${tab}`, {
          params: {
            page,
            userId,
            status: tab === "deliveries" ? status : undefined,
          },
        })
      ).data,
    refetchInterval: 30000,
  });
  const health = useQuery({
    queryKey: ["webhook-health", userId],
    queryFn: async () =>
      (await api.get("/webhooks/health", { params: { userId } })).data,
    refetchInterval: 30000,
  });
  async function run(work: () => Promise<any>) {
    setBusy(true);
    try {
      await work();
      message.success("Updated");
      await query.refetch();
      await health.refetch();
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <PageHeader
        icon={WebhookIcon}
        title="Webhook delivery"
        subtitle="Monitor endpoint health, inspect delivery attempts and retry failed events."
      />
      <QueryError error={query.error || health.error} />
      <div className="grid gap-4 md:grid-cols-5">
        {["pending", "delivering", "success", "failed"].map((key) => (
          <div className="rounded-xl border bg-white p-4" key={key}>
            <p className="text-sm capitalize text-slate-500">{key}</p>
            <p className="mt-1 text-2xl font-semibold">
              {health.data?.counts[key] || 0}
            </p>
          </div>
        ))}
        <div className="rounded-xl border bg-white p-4">
          <p className="text-sm text-slate-500">Active endpoints</p>
          <p className="mt-1 text-2xl font-semibold">
            {health.data?.activeEndpoints || 0}
          </p>
        </div>
      </div>
      <div className="rounded-xl border bg-white p-5">
        <Tabs
          activeKey={tab}
          onChange={(key) => {
            setTab(key);
            setPage(1);
          }}
          items={[
            { key: "deliveries", label: "Delivery history" },
            { key: "endpoints", label: "Endpoints" },
          ]}
        />
        <Space className="mb-4" wrap>
          <SellerSelect
            allowClear
            value={userId}
            onChange={(value) => {
              setUserId(value);
              setPage(1);
            }}
          />
          {tab === "deliveries" && (
            <Select
              allowClear
              placeholder="All statuses"
              style={{ width: 180 }}
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
              options={["pending", "delivering", "success", "failed"].map(
                (value) => ({ value, label: value }),
              )}
            />
          )}
          <Button onClick={() => query.refetch()}>Refresh</Button>
        </Space>
        <Table<any>
          rowKey="_id"
          loading={query.isLoading}
          scroll={{ x: 1100 }}
          dataSource={query.data?.rows || []}
          pagination={{
            current: page,
            total: query.data?.pagination.total,
            pageSize: 25,
            onChange: setPage,
          }}
          columns={[
            { title: "Seller", render: (_, row) => sellerName(row.userId) },
            { title: "Endpoint", dataIndex: "url", ellipsis: true },
            ...(tab === "deliveries"
              ? [
                  { title: "Event", dataIndex: "event" },
                  {
                    title: "Status",
                    render: (_: any, row: any) => <Status value={row.status} />,
                  },
                  { title: "Attempts", dataIndex: "attempts" },
                  { title: "HTTP", dataIndex: "responseStatus" },
                  {
                    title: "Created",
                    render: (_: any, row: any) => dateTime(row.createdAt),
                  },
                ]
              : [
                  {
                    title: "Events",
                    render: (_: any, row: any) => row.events?.join(", "),
                  },
                  {
                    title: "Active",
                    render: (_: any, row: any) => (row.isActive ? "Yes" : "No"),
                  },
                ]),
            {
              title: "Actions",
              render: (_, row) => (
                <Space>
                  {tab === "deliveries" ? (
                    <>
                      <Button size="small" onClick={() => setDetail(row)}>
                        Inspect
                      </Button>
                      {row.status === "failed" && (
                        <Popconfirm
                          title="Redeliver this failed event?"
                          description="This sends the saved event payload to the active endpoint."
                          onConfirm={() =>
                            run(() =>
                              api.post(
                                `/webhooks/deliveries/${row._id}/redeliver`,
                              ),
                            )
                          }
                        >
                          <Button size="small" loading={busy}>
                            Redeliver
                          </Button>
                        </Popconfirm>
                      )}
                    </>
                  ) : (
                    <Popconfirm
                      title={
                        row.isActive
                          ? "Pause this endpoint?"
                          : "Enable this endpoint?"
                      }
                      onConfirm={() =>
                        run(() =>
                          api.patch(`/webhooks/endpoints/${row._id}`, {
                            isActive: !row.isActive,
                          }),
                        )
                      }
                    >
                      <Button size="small" loading={busy}>
                        {row.isActive ? "Pause" : "Enable"}
                      </Button>
                    </Popconfirm>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </div>
      <Drawer
        title="Delivery details"
        width={760}
        open={!!detail}
        onClose={() => setDetail(undefined)}
      >
        {detail && (
          <>
            <Descriptions
              column={1}
              items={[
                { label: "Event", children: detail.event },
                { label: "Endpoint", children: detail.url },
                { label: "Error", children: detail.error || "—" },
                { label: "Response", children: detail.responseBody || "—" },
                { label: "Next retry", children: dateTime(detail.nextRetryAt) },
              ]}
            />
            <Table<any>
              className="mt-5"
              size="small"
              rowKey="attempt"
              pagination={false}
              dataSource={detail.attemptHistory || []}
              columns={[
                { title: "Attempt", dataIndex: "attempt" },
                { title: "Time", render: (_, row) => dateTime(row.at) },
                { title: "Duration (ms)", dataIndex: "durationMs" },
                { title: "HTTP", dataIndex: "status" },
                { title: "Issue", dataIndex: "error" },
              ]}
            />
            <details className="mt-6">
              <summary>Event payload</summary>
              <pre className="mt-3 overflow-auto rounded bg-slate-50 p-4 text-xs">
                {JSON.stringify(detail.payload, null, 2)}
              </pre>
            </details>
          </>
        )}
      </Drawer>
    </div>
  );
}
export function ApiIntegrationPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        icon={WebhookIcon}
        title="API integration"
        subtitle="Connect seller operations to the SearchCraft API."
      />
      <div className="rounded-xl border bg-white p-6">
        <p className="mb-4">
          API base: <code>{window.location.origin}/api</code>
        </p>
        <Alert
          className="mb-5"
          type="info"
          message="Authenticate with a seller account. Access tokens go in the Authorization: Bearer header. Admin credentials must never be embedded in storefront code."
        />
        <Table<any>
          rowKey="path"
          pagination={false}
          dataSource={[
            {
              method: "POST",
              path: "/auth/login",
              purpose: "Sign in and receive an access token",
            },
            {
              method: "GET",
              path: "/orders",
              purpose: "List the authenticated seller's shipments",
            },
            {
              method: "POST",
              path: "/rates/available",
              purpose:
                "Quote B2C couriers using origin, destination, weight and paymentType",
            },
            {
              method: "POST",
              path: "/orders",
              purpose: "Book a validated shipment after KYC approval",
            },
            {
              method: "GET",
              path: "/pickup-addresses",
              purpose: "List seller pickup warehouses",
            },
            {
              method: "GET",
              path: "/wallet/balance",
              purpose: "Read seller wallet balance",
            },
            {
              method: "POST",
              path: "/webhooks",
              purpose: "Register an HTTPS endpoint and subscribed events",
            },
          ]}
          columns={[
            { title: "Method", dataIndex: "method" },
            { title: "Path", dataIndex: "path" },
            { title: "Purpose", dataIndex: "purpose" },
          ]}
        />
        <p className="mt-6 text-sm text-slate-500">
          Webhook payloads use HMAC-SHA256 signatures in X-Webhook-Signature.
          Verify the raw JSON body with the endpoint secret. Use X-Webhook-Id to
          deduplicate deliveries; events may be retried after timeouts.
        </p>
        <Link className="mt-4 inline-block" to="/webhooks">
          Open webhook delivery monitor
        </Link>
      </div>
    </div>
  );
}
