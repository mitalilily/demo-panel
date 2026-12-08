import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Checkbox,
  Descriptions,
  Drawer,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  message,
} from "antd";
import { ClipboardList } from "lucide-react";
import { api } from "@/lib/api";
import PageHeader from "@/components/common/PageHeader";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import {
  SellerSelect,
  sellerName,
  rowId,
  Status,
  QueryError,
  money,
  dateTime,
  exportRows,
} from "./shared";

type Resource =
  | "recipients"
  | "warehouses"
  | "pickups"
  | "enquiries"
  | "recharges";
const config = {
  recipients: {
    title: "Recipients",
    singular: "recipient",
    description: "Seller address books and delivery contacts.",
    statuses: ["active", "inactive"],
  },
  warehouses: {
    title: "Warehouses",
    singular: "warehouse",
    description: "Pickup locations used by seller shipments.",
    statuses: ["active", "inactive"],
  },
  pickups: {
    title: "Pickup requests",
    singular: "pickup request",
    description:
      "Schedule booked shipments, dispatch requests and review courier responses.",
    statuses: [
      "open",
      "dispatching",
      "requested",
      "partial",
      "failed",
      "completed",
      "cancelled",
    ],
  },
  enquiries: {
    title: "Contact enquiries",
    singular: "enquiry",
    description: "Manage incoming business enquiries and follow-ups.",
    statuses: ["new", "in_progress", "resolved", "closed"],
  },
  recharges: {
    title: "Recharge requests",
    singular: "recharge request",
    description:
      "Review bank transfers and UTR references before crediting seller wallets.",
    statuses: ["pending", "approving", "paid", "rejected"],
  },
};
const required = [{ required: true, message: "This field is required" }];
function TextField({
  name,
  label,
  optional = false,
}: {
  name: any;
  label: string;
  optional?: boolean;
}) {
  return (
    <Form.Item name={name} label={label} rules={optional ? [] : required}>
      <Input maxLength={250} />
    </Form.Item>
  );
}
function AddressFields({ prefix = [] }: { prefix?: (string | number)[] }) {
  return (
    <div className="grid gap-x-4 md:grid-cols-2">
      {[
        "addressLine1",
        "addressLine2",
        "pincode",
        "city",
        "state",
        "country",
      ].map((key) => (
        <TextField
          key={key}
          name={[...prefix, key]}
          label={key.replace(/([A-Z])/g, " $1")}
          optional={key === "addressLine2"}
        />
      ))}
    </div>
  );
}
export default function OperationsPage({ resource }: { resource: Resource }) {
  const info = config[resource],
    cache = useQueryClient(),
    [form] = Form.useForm();
  const [filters, setFilters] = useState<any>({ page: 1, limit: 25 }),
    [edit, setEdit] = useState<any>(),
    [detail, setDetail] = useState<any>(),
    [busy, setBusy] = useState(false),
    [hidden, setHidden] = useState<string[]>([]);
  const canManage = useCan(
    resource === "recharges"
      ? PERMISSIONS.WALLET_ADJUST
      : PERMISSIONS.OPERATION_MANAGE,
  );
  const userId = Form.useWatch("userId", form),
    warehouseId = Form.useWatch("warehouseId", form),
    courierId = Form.useWatch("courierId", form);
  const list = useQuery({
    queryKey: ["operations", resource, filters],
    queryFn: async () =>
      (await api.get(`/operations/${resource}`, { params: filters })).data,
  });
  const pickupOptions = useQuery({
    queryKey: ["pickup-options", userId],
    enabled: resource === "pickups" && !!userId && edit !== undefined,
    queryFn: async () =>
      (await api.get("/operations/pickups/options", { params: { userId } }))
        .data,
  });
  const options = useQuery({
    queryKey: ["operations-options"],
    enabled: resource === "pickups",
    queryFn: async () => (await api.get("/operations/options")).data,
  });
  function change(values: any) {
    setFilters((current: any) => ({
      ...current,
      ...values,
      page: values.page || 1,
    }));
  }
  function open(row: any) {
    form.resetFields();
    setEdit(row);
    form.setFieldsValue(
      row
        ? { ...row, userId: rowId(row.userId) }
        : {
            country: "India",
            isActive: true,
            addresses: [{ country: "India" }],
            pickupTime: "10:00",
            packageCount: 1,
          },
    );
  }
  async function mutate(work: () => Promise<any>) {
    setBusy(true);
    try {
      await work();
      message.success("Saved");
      setEdit(undefined);
      await cache.invalidateQueries({ queryKey: ["operations"] });
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    try {
      const values = await form.validateFields();
      await mutate(() =>
        edit
          ? api.put(`/operations/${resource}/${edit._id}`, values)
          : api.post(`/operations/${resource}`, values),
      );
    } catch (error: any) {
      if (!error.errorFields) message.error(error.message);
    }
  }
  const isReview =
    !!edit && ["pickups", "enquiries", "recharges"].includes(resource);
  const specific: any[] =
    resource === "recipients"
      ? [
          {
            title: "Recipient",
            key: "name",
            render: (_: any, row: any) =>
              `${row.firstName} ${row.lastName || ""}`,
          },
          { title: "Phone", dataIndex: "phone", key: "phone" },
          { title: "Email", dataIndex: "email", key: "email" },
          {
            title: "Addresses",
            key: "addresses",
            render: (_: any, row: any) =>
              row.addresses
                ?.map((address: any) => `${address.city} ${address.pincode}`)
                .join(" · "),
          },
        ]
      : resource === "warehouses"
        ? [
            { title: "Warehouse", dataIndex: "nickname", key: "nickname" },
            { title: "Contact", dataIndex: "contactName", key: "contact" },
            {
              title: "Location",
              key: "location",
              render: (_: any, row: any) => `${row.city} · ${row.pincode}`,
            },
            { title: "Phone", dataIndex: "phone", key: "phone" },
          ]
        : resource === "recharges"
          ? [
              {
                title: "Amount",
                key: "amount",
                render: (_: any, row: any) => money(row.amount),
              },
              {
                title: "Payment reference",
                dataIndex: "reference",
                key: "reference",
              },
              {
                title: "Review note",
                dataIndex: "reviewNote",
                key: "reviewNote",
              },
            ]
          : resource === "enquiries"
            ? [
                { title: "Contact", dataIndex: "name", key: "name" },
                { title: "Email", dataIndex: "email", key: "email" },
                { title: "Company", dataIndex: "company", key: "company" },
                { title: "Subject", dataIndex: "subject", key: "subject" },
              ]
            : [
                {
                  title: "Pickup date",
                  dataIndex: "pickupDate",
                  key: "pickupDate",
                },
                { title: "Time", dataIndex: "pickupTime", key: "pickupTime" },
                {
                  title: "Packages",
                  dataIndex: "packageCount",
                  key: "packageCount",
                },
                {
                  title: "Shipments",
                  key: "orders",
                  render: (_: any, row: any) => row.orderIds?.length,
                },
              ];
  const columns: any[] = [
    ...(resource === "enquiries"
      ? []
      : [
          {
            title: "Seller",
            key: "seller",
            render: (_: any, row: any) => sellerName(row.userId),
          },
        ]),
    ...specific,
    {
      title: "Status",
      key: "status",
      render: (_: any, row: any) => (
        <Status value={row.status || (row.isActive ? "active" : "inactive")} />
      ),
    },
    {
      title: "Created",
      key: "createdAt",
      render: (_: any, row: any) => dateTime(row.createdAt),
    },
    {
      title: "Actions",
      key: "actions",
      fixed: "right",
      render: (_: any, row: any) => (
        <Space wrap>
          <Button size="small" onClick={() => setDetail(row)}>
            Details
          </Button>
          {canManage &&
            (resource !== "recharges" ||
              ["pending", "approving"].includes(row.status)) &&
            (resource !== "pickups" ||
              [
                "open",
                "requested",
                "partial",
                "failed",
                "dispatching",
              ].includes(row.status)) && (
              <Button size="small" onClick={() => open(row)}>
                {["recharges", "enquiries", "pickups"].includes(resource)
                  ? "Review"
                  : "Edit"}
              </Button>
            )}
          {resource === "pickups" && row.status === "open" && canManage && (
            <Popconfirm
              title="Dispatch this pickup to the courier?"
              description="This sends a live courier request."
              onConfirm={() =>
                mutate(() =>
                  api.post(`/operations/pickups/${row._id}/dispatch`),
                )
              }
            >
              <Button size="small" loading={busy}>
                Dispatch
              </Button>
            </Popconfirm>
          )}
          {resource === "recipients" && row.isActive && canManage && (
            <Popconfirm
              title="Archive this recipient?"
              onConfirm={() =>
                mutate(() => api.delete(`/operations/recipients/${row._id}`))
              }
            >
              <Button danger size="small">
                Archive
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];
  return (
    <div className="space-y-5">
      <PageHeader
        icon={ClipboardList}
        title={info.title}
        subtitle={info.description}
        titleExtra={
          canManage && (
            <Button type="primary" onClick={() => open(null)}>
              Add {info.singular}
            </Button>
          )
        }
      />
      <QueryError error={list.error} />
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-4 flex flex-wrap gap-3">
          <Input.Search
            allowClear
            placeholder="Search records"
            style={{ width: 250 }}
            onSearch={(search) => change({ search })}
          />
          {resource !== "enquiries" && (
            <div style={{ width: 250 }}>
              <SellerSelect
                value={filters.userId}
                allowClear
                onChange={(userId) => change({ userId })}
              />
            </div>
          )}
          <Select
            allowClear
            placeholder="All statuses"
            style={{ width: 170 }}
            value={filters.status}
            onChange={(status) => change({ status })}
            options={info.statuses.map((value) => ({
              label: value.replace(/_/g, " "),
              value,
            }))}
          />
          <Input
            type="date"
            aria-label="From date"
            style={{ width: 150 }}
            onChange={(event) =>
              change({ from: event.target.value || undefined })
            }
          />
          <Input
            type="date"
            aria-label="To date"
            style={{ width: 150 }}
            onChange={(event) =>
              change({ to: event.target.value || undefined })
            }
          />
          <Button onClick={() => list.refetch()}>Refresh</Button>
          <Button
            onClick={() =>
              exportRows(
                list.data?.rows || [],
                [
                  { title: "Seller", value: (row) => sellerName(row.userId) },
                  ...specific.map((column) => ({
                    title: column.title,
                    value: (row: any) => row[column.dataIndex] ?? "",
                  })),
                  {
                    title: "Status",
                    value: (row) =>
                      row.status || (row.isActive ? "active" : "inactive"),
                  },
                ],
                `demo-panel-${resource}-page-${filters.page}.csv`,
              )
            }
          >
            Export page
          </Button>
        </div>
        <details className="mb-4 text-sm text-slate-500">
          <summary className="cursor-pointer">Visible columns</summary>
          <Checkbox.Group
            className="mt-3"
            options={columns
              .filter((column) => column.key !== "actions")
              .map((column) => ({ label: column.title, value: column.key }))}
            value={columns
              .filter(
                (column) =>
                  !hidden.includes(column.key) && column.key !== "actions",
              )
              .map((column) => column.key)}
            onChange={(keys) =>
              setHidden(
                columns
                  .filter(
                    (column) =>
                      !keys.includes(column.key) && column.key !== "actions",
                  )
                  .map((column) => column.key),
              )
            }
          />
        </details>
        <Table<any>
          rowKey="_id"
          loading={list.isLoading}
          dataSource={list.data?.rows || []}
          columns={columns.filter((column) => !hidden.includes(column.key))}
          scroll={{ x: 1000 }}
          pagination={{
            current: filters.page,
            pageSize: filters.limit,
            total: list.data?.pagination.total || 0,
            showSizeChanger: true,
            onChange: (page, limit) => change({ page, limit }),
          }}
        />
      </div>
      <Modal
        title={`${edit ? (isReview ? "Review" : "Edit") : "Add"} ${info.singular}`}
        open={edit !== undefined}
        onCancel={() => setEdit(undefined)}
        onOk={save}
        confirmLoading={busy}
        width={760}
        destroyOnClose
      >
        <Form form={form} layout="vertical" preserve={false}>
          {!isReview && (
            <>
              {resource !== "enquiries" && (
                <Form.Item name="userId" label="Seller" rules={required}>
                  <SellerSelect />
                </Form.Item>
              )}
              {resource === "recipients" && (
                <>
                  <div className="grid gap-x-4 md:grid-cols-2">
                    <TextField name="firstName" label="First name" />
                    <TextField name="lastName" label="Last name" optional />
                    <TextField name="phone" label="Phone" />
                    <TextField
                      name="alternatePhone"
                      label="Alternate phone"
                      optional
                    />
                    <TextField name="email" label="Email" optional />
                    <TextField name="gstNumber" label="GST number" optional />
                  </div>
                  <Form.List name="addresses">
                    {(fields, { add, remove }) => (
                      <>
                        {fields.map((field) => (
                          <div
                            key={field.key}
                            className="my-3 rounded-lg border p-4"
                          >
                            <div className="mb-3 flex justify-between">
                              <b>Address {field.name + 1}</b>
                              {fields.length > 1 && (
                                <Button
                                  danger
                                  size="small"
                                  onClick={() => remove(field.name)}
                                >
                                  Remove
                                </Button>
                              )}
                            </div>
                            <AddressFields prefix={[field.name]} />
                          </div>
                        ))}
                        <Button
                          disabled={fields.length >= 10}
                          onClick={() => add({ country: "India" })}
                        >
                          Add address
                        </Button>
                      </>
                    )}
                  </Form.List>
                </>
              )}
              {resource === "warehouses" && (
                <>
                  <div className="grid gap-x-4 md:grid-cols-2">
                    <TextField name="nickname" label="Warehouse name" />
                    <TextField name="contactName" label="Contact name" />
                    <TextField name="phone" label="Phone" />
                    <TextField name="email" label="Email" />
                    <TextField name="gstNumber" label="GST number" optional />
                  </div>
                  <AddressFields />
                  <Alert
                    type="info"
                    message="Saving registers the address with supported couriers. Configure provider credentials and confirm registration before booking."
                  />
                </>
              )}
              {["recipients", "warehouses"].includes(resource) && (
                <Form.Item
                  name="isActive"
                  label="Active"
                  valuePropName="checked"
                >
                  <Switch />
                </Form.Item>
              )}
              {resource === "recharges" && (
                <>
                  <Form.Item
                    name="amount"
                    label="Amount (INR)"
                    rules={required}
                  >
                    <InputNumber
                      min={1}
                      max={500000}
                      precision={2}
                      style={{ width: "100%" }}
                    />
                  </Form.Item>
                  <TextField name="reference" label="UTR / payment reference" />
                  <Form.Item name="notes" label="Notes">
                    <Input.TextArea maxLength={2000} />
                  </Form.Item>
                </>
              )}
              {resource === "enquiries" && (
                <>
                  <div className="grid gap-x-4 md:grid-cols-2">
                    {[
                      "name",
                      "email",
                      "phone",
                      "company",
                      "monthlyVolume",
                      "businessModel",
                      "subject",
                    ].map((key) => (
                      <TextField
                        key={key}
                        name={key}
                        label={key.replace(/([A-Z])/g, " $1")}
                        optional={!["name", "email"].includes(key)}
                      />
                    ))}
                  </div>
                  <Form.Item name="message" label="Message" rules={required}>
                    <Input.TextArea rows={4} maxLength={10000} />
                  </Form.Item>
                </>
              )}
              {resource === "pickups" && (
                <>
                  <QueryError error={pickupOptions.error} />
                  <Form.Item
                    name="warehouseId"
                    label="Warehouse"
                    rules={required}
                  >
                    <Select
                      onChange={() => form.setFieldValue("orderIds", [])}
                      options={(pickupOptions.data?.warehouses || []).map(
                        (row: any) => ({
                          value: row._id,
                          label: `${row.nickname} · ${row.city}`,
                        }),
                      )}
                    />
                  </Form.Item>
                  <Form.Item name="courierId" label="Courier" rules={required}>
                    <Select
                      onChange={() => form.setFieldValue("orderIds", [])}
                      options={(options.data?.couriers || []).map(
                        (row: any) => ({ value: row._id, label: row.name }),
                      )}
                    />
                  </Form.Item>
                  <Form.Item
                    name="orderIds"
                    label="Booked shipments"
                    rules={required}
                  >
                    <Select
                      mode="multiple"
                      options={(pickupOptions.data?.orders || [])
                        .filter(
                          (row: any) =>
                            row.pickupAddressId === warehouseId &&
                            row.courierId === courierId,
                        )
                        .map((row: any) => ({
                          value: row._id,
                          label: `${row.orderId} · ${row.awb}`,
                        }))}
                    />
                  </Form.Item>
                  <div className="grid gap-x-4 md:grid-cols-3">
                    <Form.Item
                      name="pickupDate"
                      label="Pickup date"
                      rules={required}
                    >
                      <Input type="date" />
                    </Form.Item>
                    <Form.Item
                      name="pickupTime"
                      label="Pickup time"
                      rules={required}
                    >
                      <Input type="time" />
                    </Form.Item>
                    <Form.Item
                      name="packageCount"
                      label="Package count"
                      rules={required}
                    >
                      <InputNumber min={1} max={5000} />
                    </Form.Item>
                  </div>
                </>
              )}
            </>
          )}
          {isReview && (
            <>
              <Descriptions
                size="small"
                column={1}
                className="mb-5"
                items={[
                  {
                    key: "seller",
                    label: "Seller",
                    children: sellerName(edit.userId),
                  },
                  ...(resource === "recharges"
                    ? [
                        {
                          key: "amount",
                          label: "Amount",
                          children: money(edit.amount),
                        },
                        {
                          key: "ref",
                          label: "Reference",
                          children: edit.reference,
                        },
                      ]
                    : []),
                ]}
              />
              {resource === "recharges" && (
                <Alert
                  className="mb-4"
                  type="warning"
                  message="Confirm the transfer in your bank before marking paid. This credits the seller wallet."
                />
              )}
              <Form.Item name="status" label="Decision" rules={required}>
                <Select
                  options={(resource === "recharges"
                    ? edit.status === "approving"
                      ? ["paid"]
                      : ["paid", "rejected"]
                    : resource === "pickups"
                      ? edit.status === "requested"
                        ? ["completed"]
                        : ["partial", "dispatching"].includes(edit.status)
                          ? ["completed", "cancelled"]
                          : ["cancelled"]
                      : info.statuses
                  ).map((value) => ({
                    label: value.replace(/_/g, " "),
                    value,
                  }))}
                />
              </Form.Item>
              <Form.Item name="reviewNote" label="Review note">
                <Input.TextArea rows={3} maxLength={2000} />
              </Form.Item>
            </>
          )}
        </Form>
      </Modal>
      <Drawer
        title={`${info.singular} details`}
        open={!!detail}
        onClose={() => setDetail(undefined)}
        width={640}
      >
        <Descriptions
          column={1}
          bordered
          size="small"
          items={
            detail
              ? Object.entries(detail)
                  .filter(
                    ([key]) =>
                      ![
                        "__v",
                        "_id",
                        "addresses",
                        "providerResult",
                        "orderIds",
                      ].includes(key),
                  )
                  .map(([key, value]) => ({
                    key,
                    label: key.replace(/([A-Z])/g, " $1"),
                    children:
                      key === "userId"
                        ? sellerName(value)
                        : typeof value === "boolean"
                          ? value
                            ? "Yes"
                            : "No"
                          : String(value ?? "—"),
                  }))
              : []
          }
        />
        {detail?.addresses?.map((address: any, index: number) => (
          <p className="mt-4" key={index}>
            {Object.values(address).filter(Boolean).join(", ")}
          </p>
        ))}
        {detail?.providerResult?.map((result: any, index: number) => (
          <Alert
            key={index}
            className="mt-3"
            type={result.success ? "success" : "error"}
            message={`${result.awb}: ${result.success ? "Requested" : result.error}`}
          />
        ))}
      </Drawer>
    </div>
  );
}
