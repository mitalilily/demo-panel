import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams, Link } from "react-router-dom";
import {
  Alert,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  message,
} from "antd";
import { Settings, Shield, Truck } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import PermissionPicker from "@/features/admin-staff/components/PermissionPicker";
import { api } from "@/lib/api";
import { QueryError } from "./shared";

function RolePermissionField({
  value = [],
  onChange = () => {},
}: {
  value?: string[];
  onChange?: (value: string[]) => void;
}) {
  return <PermissionPicker value={value} onChange={onChange} />;
}
const required = [{ required: true, message: "Required" }];
const labels = [
  "showLogo",
  "hideCustomerMobile",
  "hideCustomerOrderBarcode",
  "hideGstNumber",
  "hidePickupAddress",
  "hideRtoAddress",
  "hideRtoName",
  "hidePickupMobile",
  "hideRtoMobile",
  "hidePickupName",
  "hideHsn",
  "hideSku",
  "hideQty",
  "hideTotalAmount",
  "hideOrderAmount",
  "hideProduct",
];
const title = (key: string) =>
  key
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (character) => character.toUpperCase());
export function OperationalSettingsPage() {
  const [params, setParams] = useSearchParams(),
    section = params.get("section") || "general",
    [form] = Form.useForm(),
    [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ["operational-settings", section],
    queryFn: async () =>
      (await api.get(`/operational-settings/${section}`)).data,
  });
  useEffect(() => {
    if (query.data) {
      form.resetFields();
      const value = { ...query.data.value };
      if (section === "status_mapping")
        value.rows = Object.entries(value.providers || {}).flatMap(
          ([provider, statuses]: [string, any]) =>
            Object.entries(statuses).map(([external, status]) => ({
              provider,
              external,
              status,
            })),
        );
      form.setFieldsValue(value);
    }
  }, [query.data, section, form]);
  async function save(value: any) {
    setBusy(true);
    try {
      if (section === "status_mapping") {
        const providers: any = {};
        for (const row of value.rows || []) {
          providers[row.provider] ||= {};
          if (
            Object.prototype.hasOwnProperty.call(
              providers[row.provider],
              row.external,
            )
          )
            throw new Error("Remove duplicate provider statuses");
          providers[row.provider][row.external] = row.status;
        }
        value = { providers };
      }
      await api.put(`/operational-settings/${section}`, {
        value,
        revision: query.data.revision,
      });
      message.success("Settings saved");
      await query.refetch();
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const basic =
    section === "general"
      ? ["companyName", "email", "phone", "address", "website", "gstin"]
      : [
          "bankName",
          "accountName",
          "accountNumber",
          "ifsc",
          "upiId",
          "instructions",
        ];
  return (
    <div className="space-y-5">
      <PageHeader
        icon={Settings}
        title="Operational settings"
        subtitle="Company details, shipping defaults and notification configuration."
      />
      <Tabs
        activeKey={section}
        onChange={(key) => setParams({ section: key })}
        items={[
          "general",
          "labels",
          "dimensions",
          "status_mapping",
          "whatsapp",
          "recharge",
        ].map((key) => ({ key, label: title(key.replace("_", " ")) }))}
      />
      <QueryError error={query.error} />
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <Form
          key={section}
          form={form}
          layout="vertical"
          onFinish={save}
          disabled={query.isLoading || !!query.error}
        >
          {["general", "recharge"].includes(section) && (
            <div className="grid max-w-4xl gap-x-6 md:grid-cols-2">
              {basic.map((key) => (
                <Form.Item
                  key={key}
                  name={key}
                  label={title(key)}
                  rules={key === "companyName" ? required : []}
                >
                  {["address", "instructions"].includes(key) ? (
                    <Input.TextArea rows={3} maxLength={2000} />
                  ) : (
                    <Input maxLength={250} />
                  )}
                </Form.Item>
              ))}
            </div>
          )}
          {section === "labels" && (
            <>
              <Alert
                className="mb-5"
                type="info"
                message="Defaults apply to sellers who have not saved their own label preferences."
              />
              <div className="grid gap-x-6 md:grid-cols-3">
                {labels.map((key) => (
                  <Form.Item
                    key={key}
                    name={key}
                    label={title(key)}
                    valuePropName="checked"
                  >
                    <Switch />
                  </Form.Item>
                ))}
              </div>
            </>
          )}
          {section === "dimensions" && (
            <Form.List name="rows">
              {(fields, { add, remove }) => (
                <>
                  <p className="mb-5 text-slate-500">
                    Reusable package sizes for booking. Dimensions are in cm and
                    weight is in grams.
                  </p>
                  {fields.map((field) => (
                    <div
                      key={field.key}
                      className="mb-4 grid gap-3 rounded-lg border p-4 md:grid-cols-6"
                    >
                      <Form.Item
                        name={[field.name, "name"]}
                        label="Preset"
                        rules={required}
                      >
                        <Input />
                      </Form.Item>
                      {["length", "breadth", "height", "weight"].map((key) => (
                        <Form.Item
                          key={key}
                          name={[field.name, key]}
                          label={title(key)}
                          rules={required}
                        >
                          <InputNumber
                            min={key === "weight" ? 1 : 0.1}
                            style={{ width: "100%" }}
                          />
                        </Form.Item>
                      ))}
                      <Button
                        danger
                        className="mt-7"
                        onClick={() => remove(field.name)}
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                  <Button
                    className="mb-6"
                    onClick={() =>
                      add({ weight: 500, length: 10, breadth: 10, height: 10 })
                    }
                  >
                    Add package preset
                  </Button>
                </>
              )}
            </Form.List>
          )}
          {section === "status_mapping" && (
            <>
              <Alert
                className="mb-5"
                type="info"
                message="Overrides take effect in courier webhook and tracking processing. Leave a provider empty to use its built-in mapping."
              />
              <Form.List name="rows">
                {(fields, { add, remove }) => (
                  <>
                    {fields.map((field) => (
                      <div
                        key={field.key}
                        className="grid gap-3 md:grid-cols-4"
                      >
                        <Form.Item
                          name={[field.name, "provider"]}
                          label="Provider slug"
                          rules={required}
                        >
                          <Input placeholder="delhivery" />
                        </Form.Item>
                        <Form.Item
                          name={[field.name, "external"]}
                          label="Courier status"
                          rules={required}
                        >
                          <Input />
                        </Form.Item>
                        <Form.Item
                          name={[field.name, "status"]}
                          label="Panel status"
                          rules={required}
                        >
                          <Select
                            options={(query.data?.statuses || []).map(
                              (value: string) => ({
                                value,
                                label: title(value.replace(/_/g, " ")),
                              }),
                            )}
                          />
                        </Form.Item>
                        <Button
                          className="mt-7"
                          danger
                          onClick={() => remove(field.name)}
                        >
                          Remove
                        </Button>
                      </div>
                    ))}
                    <Button
                      className="mb-6"
                      onClick={() => add({ provider: "delhivery" })}
                    >
                      Add override
                    </Button>
                  </>
                )}
              </Form.List>
              <details className="mb-6">
                <summary className="cursor-pointer text-sm text-slate-500">
                  View effective provider mappings
                </summary>
                {Object.entries(query.data?.effective || {}).map(
                  ([provider, mappings]: [string, any]) => (
                    <div className="mt-4" key={provider}>
                      <b>{provider}</b>
                      <Table<any>
                        size="small"
                        pagination={false}
                        rowKey="external"
                        dataSource={Object.entries(mappings).map(
                          ([external, status]) => ({ external, status }),
                        )}
                        columns={[
                          { title: "Courier status", dataIndex: "external" },
                          { title: "Panel status", dataIndex: "status" },
                        ]}
                      />
                    </div>
                  ),
                )}
              </details>
            </>
          )}
          {section === "whatsapp" && (
            <>
              <Alert
                className="mb-5"
                type="info"
                message="Use your own Meta Cloud API credentials and approved templates. Stored access tokens are encrypted and never displayed."
              />
              <Form.Item
                name="enabled"
                label="Enable WhatsApp"
                valuePropName="checked"
              >
                <Switch />
              </Form.Item>
              <div className="grid max-w-4xl gap-x-6 md:grid-cols-2">
                <Form.Item name="phoneNumberId" label="Meta phone number ID">
                  <Input />
                </Form.Item>
                <Form.Item
                  name="apiVersion"
                  label="API version"
                  rules={required}
                >
                  <Input placeholder="v22.0" />
                </Form.Item>
                <Form.Item
                  name="token"
                  label={
                    query.data?.value.hasToken
                      ? "Replace stored access token"
                      : "Access token"
                  }
                >
                  <Input.Password autoComplete="new-password" />
                </Form.Item>
                <Form.Item
                  name="clearToken"
                  label="Remove stored token"
                  valuePropName="checked"
                >
                  <Switch />
                </Form.Item>
              </div>
              <Form.List name="templates">
                {(fields, { add, remove }) => (
                  <>
                    {fields.map((field) => (
                      <div
                        key={field.key}
                        className="grid gap-3 md:grid-cols-4"
                      >
                        {["event", "name", "language"].map((key) => (
                          <Form.Item
                            key={key}
                            name={[field.name, key]}
                            label={title(key)}
                            rules={required}
                          >
                            <Input />
                          </Form.Item>
                        ))}
                        <Button
                          danger
                          className="mt-7"
                          onClick={() => remove(field.name)}
                        >
                          Remove
                        </Button>
                      </div>
                    ))}
                    <Button
                      className="mb-6"
                      onClick={() => add({ language: "en" })}
                    >
                      Add template mapping
                    </Button>
                  </>
                )}
              </Form.List>
            </>
          )}
          <Space>
            <Button
              htmlType="submit"
              type="primary"
              loading={busy}
              disabled={!query.data}
            >
              Save settings
            </Button>
            <Button onClick={() => query.refetch()}>Reload</Button>
            <Link to="/plans">Manage plans</Link>
          </Space>
        </Form>
      </div>
    </div>
  );
}

export function CourierBrandsPage() {
  const [edit, setEdit] = useState<any>(),
    [form] = Form.useForm(),
    [assignment] = Form.useForm(),
    [busy, setBusy] = useState(false),
    cache = useQueryClient();
  const query = useQuery({
    queryKey: ["courier-brands"],
    queryFn: async () => (await api.get("/couriers/brands")).data,
  });
  const couriers = useQuery({
    queryKey: ["operations-options"],
    queryFn: async () => (await api.get("/operations/options")).data,
  });
  async function run(work: () => Promise<any>) {
    setBusy(true);
    try {
      await work();
      message.success("Saved");
      setEdit(undefined);
      await cache.invalidateQueries({ queryKey: ["courier-brands"] });
      await cache.invalidateQueries({ queryKey: ["operations-options"] });
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function open(row: any) {
    form.resetFields();
    form.setFieldsValue(row || { isActive: true });
    setEdit(row);
  }
  return (
    <div className="space-y-5">
      <PageHeader
        icon={Truck}
        title="Courier brands"
        subtitle="Organize courier services under their operating brands."
        titleExtra={
          <Button type="primary" onClick={() => open(null)}>
            Add brand
          </Button>
        }
      />
      <QueryError error={query.error} />
      <Table<any>
        className="rounded-xl border bg-white"
        rowKey="_id"
        loading={query.isLoading}
        dataSource={query.data?.rows || []}
        columns={[
          { title: "Brand", dataIndex: "name" },
          { title: "Slug", dataIndex: "slug" },
          { title: "Services", dataIndex: "courierCount" },
          {
            title: "Active",
            render: (_, row) => (row.isActive ? "Yes" : "No"),
          },
          {
            title: "Actions",
            render: (_, row) => (
              <Space>
                <Button size="small" onClick={() => open(row)}>
                  Edit
                </Button>
                <Popconfirm
                  title="Delete this brand?"
                  onConfirm={() =>
                    run(() => api.delete(`/couriers/brands/${row._id}`))
                  }
                >
                  <Button size="small" danger>
                    Delete
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      <div className="rounded-xl border bg-white p-6">
        <h2 className="mb-4 font-semibold">Assign a courier service</h2>
        <Form
          form={assignment}
          layout="inline"
          onFinish={(values) =>
            run(() =>
              api.patch(`/couriers/${values.courierId}/brand`, {
                brandId: values.brandId || null,
              }),
            )
          }
        >
          <Form.Item name="courierId" rules={required}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="Select courier"
              style={{ width: 260 }}
              options={(couriers.data?.couriers || []).map((row: any) => ({
                value: row._id,
                label: row.name,
              }))}
            />
          </Form.Item>
          <Form.Item name="brandId">
            <Select
              allowClear
              placeholder="Select brand"
              style={{ width: 220 }}
              options={(query.data?.rows || [])
                .filter((row: any) => row.isActive)
                .map((row: any) => ({ value: row._id, label: row.name }))}
            />
          </Form.Item>
          <Button htmlType="submit" loading={busy}>
            Assign
          </Button>
        </Form>
      </div>
      <Modal
        open={edit !== undefined}
        title={edit ? "Edit brand" : "Add brand"}
        onCancel={() => setEdit(undefined)}
        onOk={() => form.submit()}
        confirmLoading={busy}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) =>
            run(() =>
              edit
                ? api.patch(`/couriers/brands/${edit._id}`, values)
                : api.post("/couriers/brands", values),
            )
          }
        >
          <Form.Item name="name" label="Name" rules={required}>
            <Input />
          </Form.Item>
          <Form.Item name="slug" label="Slug">
            <Input placeholder="Generated from name when empty" />
          </Form.Item>
          <Form.Item name="logoUrl" label="Logo URL">
            <Input placeholder="https://..." />
          </Form.Item>
          <Form.Item name="isActive" label="Active" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

export function StaffRolesPage() {
  const [edit, setEdit] = useState<any>(),
    [form] = Form.useForm(),
    [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ["role-presets"],
    queryFn: async () => (await api.get("/role-presets")).data,
  });
  function open(row: any) {
    form.resetFields();
    form.setFieldsValue(row || { permissions: [] });
    setEdit(row);
  }
  async function run(work: () => Promise<any>) {
    setBusy(true);
    try {
      await work();
      message.success("Role saved");
      setEdit(undefined);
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
        icon={Shield}
        title="Staff roles"
        subtitle="Reusable permission sets for your admin team. Assign roles from Team Members."
        titleExtra={
          <Button type="primary" onClick={() => open(null)}>
            Create role
          </Button>
        }
      />
      <QueryError error={query.error} />
      <Table<any>
        rowKey="id"
        className="rounded-xl border bg-white"
        loading={query.isLoading}
        dataSource={query.data?.items || []}
        columns={[
          { title: "Role", dataIndex: "name" },
          { title: "Description", dataIndex: "description" },
          { title: "Permissions", render: (_, row) => row.permissions.length },
          {
            title: "Type",
            render: (_, row) => (row.isBuiltIn ? "Built-in" : "Custom"),
          },
          {
            title: "Actions",
            render: (_, row) => (
              <Space>
                <Button size="small" onClick={() => open(row)}>
                  {row.isBuiltIn ? "View" : "Edit"}
                </Button>
                {!row.isBuiltIn && (
                  <Popconfirm
                    title="Delete this role preset?"
                    onConfirm={() =>
                      run(() => api.delete(`/role-presets/${row.id}`))
                    }
                  >
                    <Button size="small" danger>
                      Delete
                    </Button>
                  </Popconfirm>
                )}
              </Space>
            ),
          },
        ]}
      />
      <Modal
        width={860}
        title={
          edit?.isBuiltIn
            ? "Built-in role permissions"
            : edit
              ? "Edit role"
              : "Create role"
        }
        open={edit !== undefined}
        onCancel={() => setEdit(undefined)}
        onOk={() => form.submit()}
        okButtonProps={{ disabled: edit?.isBuiltIn }}
        confirmLoading={busy}
      >
        <Form
          form={form}
          layout="vertical"
          disabled={edit?.isBuiltIn}
          onFinish={(values) =>
            run(() =>
              edit
                ? api.patch(`/role-presets/${edit.id}`, values)
                : api.post("/role-presets", values),
            )
          }
        >
          <Form.Item name="name" label="Role name" rules={required}>
            <Input maxLength={80} />
          </Form.Item>
          <Form.Item name="description" label="Description">
            <Input.TextArea maxLength={500} />
          </Form.Item>
          <Form.Item name="permissions" label="Permissions">
            <RolePermissionField />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
