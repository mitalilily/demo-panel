import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  message,
} from "antd";
import { Globe } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { api } from "@/lib/api";
import { SellerSelect, Status, QueryError, money } from "./shared";
import { Evidence } from "./ReviewPages";

const required = [{ required: true, message: "Required" }];
export default function InternationalPage() {
  const [userId, setUserId] = useState<string>(),
    [carriers, setCarriers] = useState<string[]>([]),
    [edit, setEdit] = useState<string>(),
    [review, setReview] = useState<string>(),
    [rateOpen, setRateOpen] = useState(false),
    [form] = Form.useForm(),
    [reviewForm] = Form.useForm(),
    [rateForm] = Form.useForm(),
    [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ["international-account", userId],
    enabled: !!userId,
    queryFn: async () => {
      const data = (await api.get(`/international/sellers/${userId}`)).data;
      setCarriers(data.account?.carriers || []);
      return data;
    },
  });
  const account = query.data?.account;
  async function run(work: () => Promise<any>) {
    setBusy(true);
    try {
      await work();
      message.success("Saved");
      setEdit(undefined);
      setReview(undefined);
      setRateOpen(false);
      await query.refetch();
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function open(section: string) {
    form.resetFields();
    form.setFieldsValue(account?.[section]?.data || {});
    setEdit(section);
  }
  const fields =
    edit === "kyc"
      ? ["legalName", "iec", "gstin", "pan", "address", "countryISO"]
      : [
          "accountName",
          "bankName",
          "accountNumber",
          "ifsc",
          "swift",
          "currency",
        ];
  return (
    <div className="space-y-5">
      <PageHeader
        icon={Globe}
        title="International shipping"
        subtitle="Manage seller export profiles, approved carriers and negotiated rate cards."
      />
      <Alert
        type="info"
        message="Live international booking requires an active carrier agreement and integration credentials. These controls manage account approval, documents and rates."
      />
      <div className="max-w-xl">
        <SellerSelect value={userId} onChange={setUserId} />
      </div>
      <QueryError error={query.error} />
      {userId && query.data && (
        <>
          <div className="rounded-xl border bg-white p-6">
            <h2 className="mb-4 font-semibold">Assigned carriers</h2>
            <Space wrap className="w-full">
              <Select
                mode="tags"
                value={carriers}
                onChange={setCarriers}
                style={{ minWidth: 350 }}
                placeholder="Select or enter carrier names"
                options={["DHL", "FedEx", "UPS", "Aramex", "India Post"].map(
                  (value) => ({ value, label: value }),
                )}
              />
              <Button
                type="primary"
                loading={busy}
                onClick={() =>
                  run(() =>
                    api.put(`/international/sellers/${userId}/carriers`, {
                      carriers,
                    }),
                  )
                }
              >
                Save carriers
              </Button>
            </Space>
          </div>
          {account && (
            <>
              <div className="grid gap-5 lg:grid-cols-2">
                {["kyc", "bank"].map((section) => (
                  <div key={section} className="rounded-xl border bg-white p-6">
                    <div className="mb-4 flex items-center justify-between">
                      <h2 className="font-semibold">
                        {section === "kyc" ? "Export KYC" : "Bank profile"}
                      </h2>
                      <Status
                        value={account[section]?.status || "not_submitted"}
                      />
                    </div>
                    <Descriptions
                      size="small"
                      column={1}
                      items={Object.entries(account[section]?.data || {}).map(
                        ([key, value]) => ({
                          key,
                          label: key.replace(/([A-Z])/g, " $1"),
                          children: String(value || "—"),
                        }),
                      )}
                    />
                    {account[section]?.note && (
                      <p className="my-4 text-sm text-slate-500">
                        Review: {account[section].note}
                      </p>
                    )}
                    <Space className="mt-4">
                      <Button onClick={() => open(section)}>
                        Submit updated profile
                      </Button>
                      {account[section]?.status === "pending" && (
                        <Button
                          onClick={() => {
                            reviewForm.resetFields();
                            setReview(section);
                          }}
                        >
                          Review profile
                        </Button>
                      )}
                    </Space>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border bg-white p-6">
                <div className="mb-4 flex justify-between">
                  <h2 className="font-semibold">International rates</h2>
                  <Button
                    type="primary"
                    onClick={() => {
                      rateForm.resetFields();
                      setRateOpen(true);
                    }}
                  >
                    Add rate
                  </Button>
                </div>
                <Table<any>
                  rowKey="_id"
                  scroll={{ x: 900 }}
                  dataSource={account.rates || []}
                  columns={[
                    { title: "Carrier", dataIndex: "carrier" },
                    { title: "Country", dataIndex: "countryISO" },
                    { title: "Service", dataIndex: "service" },
                    { title: "Base kg", dataIndex: "baseWeight" },
                    {
                      title: "Base price",
                      render: (_, row) => money(row.basePrice),
                    },
                    { title: "Step kg", dataIndex: "stepWeight" },
                    {
                      title: "Step price",
                      render: (_, row) => money(row.stepPrice),
                    },
                    { title: "Max kg", dataIndex: "maxWeight" },
                    { title: "Transit", dataIndex: "transitDays" },
                    {
                      title: "Action",
                      render: (_, row) => (
                        <Popconfirm
                          title="Delete this rate?"
                          onConfirm={() =>
                            run(() =>
                              api.delete(
                                `/international/sellers/${userId}/rates/${row._id}`,
                              ),
                            )
                          }
                        >
                          <Button size="small" danger>
                            Delete
                          </Button>
                        </Popconfirm>
                      ),
                    },
                  ]}
                />
              </div>
              <div className="rounded-xl border bg-white p-6">
                <Evidence kind="international" id={account._id} />
              </div>
            </>
          )}
          <div className="rounded-xl border bg-white p-6">
            <h2 className="mb-4 font-semibold">International shipments</h2>
            <Table<any>
              rowKey="_id"
              dataSource={query.data.orders || []}
              columns={[
                { title: "Order", dataIndex: "orderId" },
                { title: "AWB", dataIndex: "awb" },
                {
                  title: "Status",
                  render: (_, row) => <Status value={row.status} />,
                },
              ]}
            />
          </div>
        </>
      )}
      <Modal
        title={
          edit === "kyc" ? "Export KYC profile" : "International bank profile"
        }
        open={!!edit}
        onCancel={() => setEdit(undefined)}
        onOk={() => form.submit()}
        confirmLoading={busy}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(data) =>
            run(() =>
              api.put(`/international/sellers/${userId}/profile/${edit}`, {
                data,
                revision: account.revision,
              }),
            )
          }
        >
          {fields.map((key) => (
            <Form.Item
              key={key}
              name={key}
              label={key.replace(/([A-Z])/g, " $1")}
              rules={["legalName", "accountName"].includes(key) ? required : []}
            >
              <Input maxLength={key === "address" ? 2000 : 200} />
            </Form.Item>
          ))}
        </Form>
      </Modal>
      <Modal
        title="Review international profile"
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
              api.put(`/international/sellers/${userId}/review/${review}`, {
                ...values,
                revision: account[review!].revision,
              }),
            )
          }
        >
          <Form.Item name="status" label="Decision" rules={required}>
            <Select
              options={[
                { value: "approved", label: "Approve" },
                { value: "rejected", label: "Reject" },
              ]}
            />
          </Form.Item>
          <Form.Item name="note" label="Review note">
            <Input.TextArea rows={3} maxLength={2000} />
          </Form.Item>
        </Form>
      </Modal>
      <Modal
        title="International rate"
        open={rateOpen}
        onCancel={() => setRateOpen(false)}
        onOk={() => rateForm.submit()}
        confirmLoading={busy}
      >
        <Form
          form={rateForm}
          layout="vertical"
          onFinish={(values) =>
            run(() =>
              api.post(`/international/sellers/${userId}/rates`, {
                ...values,
                revision: account.revision,
              }),
            )
          }
        >
          <Form.Item name="carrier" label="Assigned carrier" rules={required}>
            <Select
              options={(account?.carriers || []).map((value: string) => ({
                value,
                label: value,
              }))}
            />
          </Form.Item>
          <div className="grid grid-cols-2 gap-x-4">
            <Form.Item
              name="countryISO"
              label="Country ISO code"
              rules={required}
            >
              <Input maxLength={2} placeholder="US" />
            </Form.Item>
            <Form.Item name="service" label="Service" rules={required}>
              <Input />
            </Form.Item>
            {[
              "baseWeight",
              "basePrice",
              "stepWeight",
              "stepPrice",
              "maxWeight",
            ].map((key) => (
              <Form.Item
                key={key}
                name={key}
                label={key.replace(/([A-Z])/g, " $1")}
                rules={required}
              >
                <InputNumber min={0} style={{ width: "100%" }} />
              </Form.Item>
            ))}
            <Form.Item name="transitDays" label="Transit time">
              <Input placeholder="3–5 business days" />
            </Form.Item>
          </div>
        </Form>
      </Modal>
    </div>
  );
}
