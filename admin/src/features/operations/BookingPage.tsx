import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Upload,
  message,
} from "antd";
import { PackagePlus } from "lucide-react";
import Papa from "papaparse";
import { api } from "@/lib/api";
import PageHeader from "@/components/common/PageHeader";
import {
  SellerSelect,
  rowId,
  sellerName,
  money,
  Status,
  QueryError,
  exportRows,
} from "./shared";

const required = [{ required: true, message: "Required" }];
const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const defaults = () => ({
  orderType: "B2C",
  shipmentFlow: "forward",
  paymentType: "prepaid",
  orderDate: today(),
  preferredPickupDate: today(),
  preferredPickupTime: "10:00",
  weight: 500,
  length: 10,
  breadth: 10,
  height: 10,
  codAmount: 0,
  products: [{ name: "", unitPrice: 0, quantity: 1 }],
  packages: [
    {
      boxId: "BOX-1",
      quantity: 1,
      weight: 0.5,
      length: 10,
      breadth: 10,
      height: 10,
    },
  ],
  invoices: [{ invoiceNumber: "", invoiceDate: today(), invoiceValue: 0 }],
});
export default function BookingPage({ bulk = false }: { bulk?: boolean }) {
  const [params, setParams] = useSearchParams(),
    draftId = params.get("draft"),
    [form] = Form.useForm();
  const userId = Form.useWatch("userId", form),
    orderType = Form.useWatch("orderType", form),
    products = Form.useWatch("products", form),
    paymentType = Form.useWatch("paymentType", form);
  const [busy, setBusy] = useState(false),
    [rateDraft, setRateDraft] = useState<any>(),
    [quotes, setQuotes] = useState<any[]>([]),
    [quote, setQuote] = useState<any>(),
    [importResults, setImportResults] = useState<any[]>([]),
    [page, setPage] = useState(1);
  const [selectedDrafts, setSelectedDrafts] = useState<any[]>([]),
    [bulkQuotes, setBulkQuotes] = useState<any[]>([]);
  const options = useQuery({
    queryKey: ["booking-options", userId],
    enabled: !!userId,
    queryFn: async () =>
      (await api.get("/portal/booking-options", { params: { userId } })).data,
  });
  const presets = useQuery({
    queryKey: ["booking-presets"],
    queryFn: async () => (await api.get("/booking/presets")).data,
  });
  const drafts = useQuery({
    queryKey: ["shipment-drafts", page],
    queryFn: async () =>
      (await api.get("/orders/drafts", { params: { page, limit: 25 } })).data,
  });
  const draft = useQuery({
    queryKey: ["shipment-draft", draftId],
    enabled: !!draftId,
    queryFn: async () => (await api.get(`/orders/drafts/${draftId}`)).data.row,
  });
  useEffect(() => {
    if (draft.data) {
      form.resetFields();
      form.setFieldsValue({
        ...draft.data.payload,
        userId: rowId(draft.data.userId),
      });
    }
  }, [draft.data, form]);
  useEffect(() => {
    form.setFieldValue(
      "orderAmount",
      (products || []).reduce(
        (sum: number, product: any) =>
          sum + Number(product.unitPrice || 0) * Number(product.quantity || 0),
        0,
      ),
    );
  }, [products, form]);
  async function checkRates(row: any) {
    setBusy(true);
    try {
      const response = await api.post("/orders/draft-rates", {
        draftId: row._id,
      });
      setRateDraft(row);
      setQuotes(response.data.quotes);
      setQuote(undefined);
      if (!response.data.quotes.length)
        message.info(
          "No configured courier can quote this shipment. Check seller pricing and provider credentials.",
        );
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function checkBulkRates() {
    setBusy(true);
    const rows = [];
    for (const row of selectedDrafts) {
      try {
        const response = await api.post("/orders/draft-rates", {
          draftId: row._id,
        });
        rows.push({
          draftId: row._id,
          reference: row.payload.orderId || row.payload.buyerName,
          quotes: response.data.quotes,
          courierId: undefined,
        });
      } catch (error) {
        rows.push({
          draftId: row._id,
          reference: row.payload.orderId,
          quotes: [],
          error: (error as Error).message,
        });
      }
    }
    setBulkQuotes(rows);
    setBusy(false);
  }
  async function bookBulk() {
    setBusy(true);
    try {
      const selections = bulkQuotes
        .filter((row) => row.courierId)
        .map((row) => ({
          draftId: row.draftId,
          courierId: row.courierId,
          totalCharge: row.quotes.find(
            (quote: any) => quote.courierId === row.courierId,
          ).rate.totalCharge,
        }));
      const response = await api.post("/orders/ship-drafts", { selections });
      setImportResults(
        response.data.results.map((row: any, index: number) => ({
          row: index + 1,
          reference: row.draftId,
          status: row.success ? "booked" : "failed",
          error: row.error,
        })),
      );
      setBulkQuotes([]);
      setSelectedDrafts([]);
      await drafts.refetch();
      message.info(
        "Bulk booking finished. Review the result of each shipment.",
      );
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(check = false) {
    try {
      const values = await form.validateFields();
      setBusy(true);
      const response = draftId
        ? await api.put(`/orders/drafts/${draftId}`, values)
        : await api.post("/orders/drafts", values);
      setParams({ draft: response.data.row._id });
      message.success("Draft saved");
      await drafts.refetch();
      if (check) await checkRates(response.data.row);
    } catch (error: any) {
      if (!error.errorFields) message.error(error.message);
    } finally {
      setBusy(false);
    }
  }
  async function book() {
    if (!rateDraft || !quote) return;
    setBusy(true);
    try {
      const response = await api.post("/orders/ship-drafts", {
        selections: [
          {
            draftId: rateDraft._id,
            courierId: quote.courierId,
            totalCharge: quote.rate.totalCharge,
          },
        ],
      });
      const result = response.data.results[0];
      if (!result.success) throw new Error(result.error);
      message.success(`Shipment booked${result.awb ? ` · ${result.awb}` : ""}`);
      setRateDraft(undefined);
      await drafts.refetch();
      await draft.refetch();
    } catch (error) {
      message.error((error as Error).message);
      await drafts.refetch();
    } finally {
      setBusy(false);
    }
  }
  async function importCsv(file: File) {
    if (!userId) {
      message.error("Select a seller first");
      return false;
    }
    if (file.size > 2 * 1024 * 1024) {
      message.error("CSV files must be under 2 MB");
      return false;
    }
    const parsed = Papa.parse<any>(await file.text(), {
      header: true,
      skipEmptyLines: true,
    });
    if (
      parsed.errors.length ||
      !parsed.data.length ||
      parsed.data.length > 100
    ) {
      message.error("Upload a valid CSV containing 1–100 shipments");
      return false;
    }
    setBusy(true);
    const results = [];
    for (let index = 0; index < parsed.data.length; index++) {
      const row = parsed.data[index];
      try {
        const payload: any = {
          ...defaults(),
          ...row,
          userId,
          orderType: "B2C",
          products: [
            {
              name: row.productName,
              unitPrice: Number(row.unitPrice),
              quantity: Number(row.quantity),
            },
          ],
        };
        for (const key of [
          "weight",
          "length",
          "breadth",
          "height",
          "codAmount",
        ])
          payload[key] = Number(payload[key]);
        payload.orderAmount = Number(row.unitPrice) * Number(row.quantity);
        const response = await api.post("/orders/drafts", payload);
        results.push({
          row: index + 2,
          reference: row.orderId,
          status: "draft",
          id: response.data.row._id,
        });
      } catch (error) {
        results.push({
          row: index + 2,
          reference: row.orderId,
          status: "failed",
          error: (error as Error).message,
        });
      }
    }
    setImportResults(results);
    setBusy(false);
    await drafts.refetch();
    return false;
  }
  function template() {
    const keys = [
      "orderId",
      "pickupAddressId",
      "buyerName",
      "buyerPhone",
      "buyerEmail",
      "address",
      "address2",
      "city",
      "state",
      "pincode",
      "weight",
      "length",
      "breadth",
      "height",
      "paymentType",
      "codAmount",
      "productName",
      "unitPrice",
      "quantity",
      "orderDate",
      "preferredPickupDate",
      "preferredPickupTime",
    ];
    exportRows(
      [
        {
          orderId: "MY-ORDER-1",
          pickupAddressId:
            options.data?.warehouses?.[0]?._id || "YOUR-WAREHOUSE-ID",
          buyerName: "Customer Name",
          buyerPhone: "9876543210",
          address: "Customer street address",
          city: "Mumbai",
          state: "Maharashtra",
          pincode: "400001",
          weight: 500,
          length: 10,
          breadth: 10,
          height: 10,
          paymentType: "prepaid",
          codAmount: 0,
          productName: "Product",
          unitPrice: 100,
          quantity: 1,
          orderDate: today(),
          preferredPickupDate: today(),
          preferredPickupTime: "10:00",
        },
      ],
      keys.map((key) => ({ title: key, value: (row) => row[key] })),
      "demo-panel-bulk-template.csv",
    );
  }
  return (
    <div className="space-y-5">
      <PageHeader
        icon={PackagePlus}
        title={bulk ? "Bulk shipment booking" : "Create shipment"}
        subtitle="Save shipments as drafts, compare seller rates and confirm bookings."
        titleExtra={
          <Link to={bulk ? "/orders/create" : "/orders/bulk-create"}>
            {bulk ? "Single shipment" : "Bulk booking"}
          </Link>
        }
      />
      <QueryError error={draft.error || options.error} />
      <div className="rounded-xl border bg-white p-6">
        <Form form={form} layout="vertical" initialValues={defaults()}>
          <div className="grid gap-x-6 md:grid-cols-2">
            <Form.Item name="userId" label="Seller" rules={required}>
              <SellerSelect
                onChange={() =>
                  form.setFieldValue("pickupAddressId", undefined)
                }
              />
            </Form.Item>
            <Form.Item
              name="pickupAddressId"
              label="Pickup warehouse"
              rules={required}
            >
              <Select
                options={(options.data?.warehouses || []).map((row: any) => ({
                  label: `${row.nickname} · ${row.pincode}`,
                  value: row._id,
                }))}
              />
            </Form.Item>
          </div>
          {bulk ? (
            <>
              <Alert
                className="mb-5"
                type="info"
                message="Import creates drafts only. Review each shipment's courier quote before booking. CSV supports B2C; use single booking for multi-box B2B."
              />
              <Space wrap>
                <Button onClick={template}>Download CSV template</Button>
                <Upload
                  beforeUpload={importCsv}
                  showUploadList={false}
                  accept=".csv"
                  disabled={busy}
                >
                  <Button loading={busy}>Import CSV</Button>
                </Upload>
              </Space>
              {importResults.length > 0 && (
                <Table<any>
                  className="mt-5"
                  size="small"
                  rowKey="row"
                  dataSource={importResults}
                  columns={[
                    { title: "CSV row", dataIndex: "row" },
                    { title: "Reference", dataIndex: "reference" },
                    {
                      title: "Status",
                      render: (_, row) => <Status value={row.status} />,
                    },
                    { title: "Issue", dataIndex: "error" },
                  ]}
                />
              )}
            </>
          ) : (
            <>
              <div className="mb-6 border-b pb-4">
                <h2 className="mb-4 font-semibold">Recipient</h2>
                <Select
                  allowClear
                  placeholder="Use a saved recipient"
                  style={{ width: "100%" }}
                  options={(options.data?.recipients || []).map((row: any) => ({
                    value: row._id,
                    label: `${row.firstName} ${row.lastName || ""} · ${row.phone}`,
                  }))}
                  onChange={(id) => {
                    const recipient = options.data?.recipients.find(
                      (row: any) => row._id === id,
                    );
                    if (recipient) {
                      const address = recipient.addresses[0];
                      form.setFieldsValue({
                        buyerName:
                          `${recipient.firstName} ${recipient.lastName || ""}`.trim(),
                        buyerPhone: recipient.phone,
                        buyerEmail: recipient.email,
                        address: address.addressLine1,
                        address2: address.addressLine2,
                        city: address.city,
                        state: address.state,
                        pincode: address.pincode,
                      });
                    }
                  }}
                />
                <div className="mt-4 grid gap-x-6 md:grid-cols-3">
                  {[
                    "buyerName",
                    "buyerPhone",
                    "buyerEmail",
                    "address",
                    "address2",
                    "city",
                    "state",
                    "pincode",
                  ].map((key) => (
                    <Form.Item
                      key={key}
                      name={key}
                      label={key.replace(/([A-Z])/g, " $1")}
                      rules={
                        ["buyerEmail", "address2"].includes(key) ? [] : required
                      }
                    >
                      <Input maxLength={250} />
                    </Form.Item>
                  ))}
                </div>
              </div>
              <h2 className="mb-4 font-semibold">Shipment and package</h2>
              <div className="grid gap-x-6 md:grid-cols-3">
                <Form.Item name="orderType" label="Shipment type">
                  <Select
                    options={["B2C", "B2B"].map((value) => ({
                      value,
                      label: value,
                    }))}
                  />
                </Form.Item>
                <Form.Item name="shipmentFlow" label="Direction">
                  <Select
                    options={(orderType === "B2B"
                      ? ["forward"]
                      : ["forward", "reverse"]
                    ).map((value) => ({ value, label: value }))}
                  />
                </Form.Item>
                <Form.Item name="orderId" label="Your reference">
                  <Input maxLength={100} />
                </Form.Item>
                <Form.Item name="orderDate" label="Order date" rules={required}>
                  <Input type="date" />
                </Form.Item>
                <Form.Item
                  name="preferredPickupDate"
                  label="Pickup date"
                  rules={required}
                >
                  <Input type="date" />
                </Form.Item>
                <Form.Item
                  name="preferredPickupTime"
                  label="Pickup time"
                  rules={required}
                >
                  <Input type="time" />
                </Form.Item>
              </div>
              {orderType === "B2C" ? (
                <>
                  <Select
                    className="mb-4"
                    allowClear
                    placeholder="Use a package preset"
                    style={{ minWidth: 250 }}
                    options={(presets.data?.rows || []).map(
                      (row: any, index: number) => ({
                        label: row.name,
                        value: index,
                      }),
                    )}
                    onChange={(index) => {
                      if (index !== undefined)
                        form.setFieldsValue(presets.data.rows[index]);
                    }}
                  />
                  <div className="grid gap-x-6 md:grid-cols-4">
                    {["weight", "length", "breadth", "height"].map((key) => (
                      <Form.Item
                        key={key}
                        name={key}
                        label={
                          key === "weight" ? "Weight (grams)" : `${key} (cm)`
                        }
                        rules={required}
                      >
                        <InputNumber
                          min={key === "weight" ? 1 : 0.1}
                          style={{ width: "100%" }}
                        />
                      </Form.Item>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div className="grid gap-x-6 md:grid-cols-2">
                    <Form.Item
                      name="companyName"
                      label="Consignee company"
                      rules={required}
                    >
                      <Input />
                    </Form.Item>
                    <Form.Item name="companyGst" label="Consignee GSTIN">
                      <Input />
                    </Form.Item>
                  </div>
                  <Form.List name="packages">
                    {(fields, { add, remove }) => (
                      <>
                        {fields.map((field) => (
                          <div
                            key={field.key}
                            className="grid gap-x-3 md:grid-cols-7"
                          >
                            <Form.Item
                              name={[field.name, "boxId"]}
                              label="Box ID"
                              rules={required}
                            >
                              <Input />
                            </Form.Item>
                            {[
                              "quantity",
                              "weight",
                              "length",
                              "breadth",
                              "height",
                            ].map((key) => (
                              <Form.Item
                                key={key}
                                name={[field.name, key]}
                                label={key === "weight" ? "Weight (kg)" : key}
                                rules={required}
                              >
                                <InputNumber
                                  min={key === "quantity" ? 1 : 0.01}
                                  style={{ width: "100%" }}
                                />
                              </Form.Item>
                            ))}
                            <Button
                              className="mt-7"
                              disabled={fields.length === 1}
                              onClick={() => remove(field.name)}
                            >
                              Remove
                            </Button>
                          </div>
                        ))}
                        <Button
                          className="mb-5"
                          onClick={() =>
                            add({
                              boxId: `BOX-${fields.length + 1}`,
                              quantity: 1,
                              weight: 0.5,
                              length: 10,
                              breadth: 10,
                              height: 10,
                            })
                          }
                        >
                          Add box
                        </Button>
                      </>
                    )}
                  </Form.List>
                  <Form.List name="invoices">
                    {(fields, { add, remove }) => (
                      <>
                        {fields.map((field) => (
                          <div
                            key={field.key}
                            className="grid gap-x-3 md:grid-cols-4"
                          >
                            <Form.Item
                              name={[field.name, "invoiceNumber"]}
                              label="Invoice number"
                              rules={required}
                            >
                              <Input />
                            </Form.Item>
                            <Form.Item
                              name={[field.name, "invoiceDate"]}
                              label="Invoice date"
                              rules={required}
                            >
                              <Input type="date" />
                            </Form.Item>
                            <Form.Item
                              name={[field.name, "invoiceValue"]}
                              label="Invoice value"
                              rules={required}
                            >
                              <InputNumber min={0} />
                            </Form.Item>
                            <Button
                              className="mt-7"
                              disabled={fields.length === 1}
                              onClick={() => remove(field.name)}
                            >
                              Remove
                            </Button>
                          </div>
                        ))}
                        <Button
                          className="mb-5"
                          onClick={() =>
                            add({ invoiceDate: today(), invoiceValue: 0 })
                          }
                        >
                          Add invoice
                        </Button>
                      </>
                    )}
                  </Form.List>
                </>
              )}
              <h2 className="mb-4 border-t pt-5 font-semibold">
                Products and payment
              </h2>
              <Form.List name="products">
                {(fields, { add, remove }) => (
                  <>
                    {fields.map((field) => (
                      <div
                        key={field.key}
                        className="grid gap-x-3 md:grid-cols-6"
                      >
                        <Form.Item
                          name={[field.name, "name"]}
                          label="Product"
                          rules={required}
                        >
                          <Input />
                        </Form.Item>
                        <Form.Item name={[field.name, "sku"]} label="SKU">
                          <Input />
                        </Form.Item>
                        <Form.Item name={[field.name, "hsn"]} label="HSN">
                          <Input />
                        </Form.Item>
                        <Form.Item
                          name={[field.name, "unitPrice"]}
                          label="Unit price (INR)"
                          rules={required}
                        >
                          <InputNumber min={0} style={{ width: "100%" }} />
                        </Form.Item>
                        <Form.Item
                          name={[field.name, "quantity"]}
                          label="Quantity"
                          rules={required}
                        >
                          <InputNumber
                            min={1}
                            precision={0}
                            style={{ width: "100%" }}
                          />
                        </Form.Item>
                        <Button
                          className="mt-7"
                          disabled={fields.length === 1}
                          onClick={() => remove(field.name)}
                        >
                          Remove
                        </Button>
                      </div>
                    ))}
                    <Button
                      className="mb-5"
                      onClick={() =>
                        add({ name: "", unitPrice: 0, quantity: 1 })
                      }
                    >
                      Add product
                    </Button>
                  </>
                )}
              </Form.List>
              <div className="grid gap-x-6 md:grid-cols-3">
                <Form.Item name="paymentType" label="Payment">
                  <Select
                    options={[
                      { value: "prepaid", label: "Prepaid" },
                      { value: "cod", label: "Cash on delivery" },
                    ]}
                  />
                </Form.Item>
                <Form.Item name="orderAmount" label="Declared value (INR)">
                  <InputNumber disabled style={{ width: "100%" }} />
                </Form.Item>
                {paymentType === "cod" && (
                  <Form.Item
                    name="codAmount"
                    label="COD amount (INR)"
                    rules={required}
                  >
                    <InputNumber min={0} style={{ width: "100%" }} />
                  </Form.Item>
                )}
              </div>
              <Space wrap>
                <Button loading={busy} onClick={() => save()}>
                  Save draft
                </Button>
                <Button
                  type="primary"
                  loading={busy}
                  onClick={() => save(true)}
                >
                  Save and check rates
                </Button>
                <Button
                  onClick={() => {
                    form.resetFields();
                    setParams({});
                  }}
                >
                  New shipment
                </Button>
              </Space>
            </>
          )}
        </Form>
      </div>
      <div className="rounded-xl border bg-white p-5">
        <h2 className="mb-4 font-semibold">Saved shipment drafts</h2>
        <Button
          className="mb-4"
          disabled={!selectedDrafts.length || selectedDrafts.length > 50}
          loading={busy}
          onClick={checkBulkRates}
        >
          Check rates for {selectedDrafts.length || "selected"} drafts
        </Button>
        <QueryError error={drafts.error} />
        <Table<any>
          rowKey="_id"
          loading={drafts.isLoading}
          scroll={{ x: 850 }}
          dataSource={drafts.data?.rows || []}
          rowSelection={{
            selectedRowKeys: selectedDrafts.map((row) => row._id),
            onChange: (_, rows) => setSelectedDrafts(rows),
            getCheckboxProps: (row) => ({ disabled: row.status !== "draft" }),
          }}
          pagination={{
            current: page,
            pageSize: 25,
            total: drafts.data?.pagination.total,
            onChange: setPage,
          }}
          columns={[
            { title: "Seller", render: (_, row) => sellerName(row.userId) },
            {
              title: "Reference",
              render: (_, row) => row.payload.orderId || "—",
            },
            { title: "Recipient", render: (_, row) => row.payload.buyerName },
            { title: "Type", render: (_, row) => row.payload.orderType },
            {
              title: "Value",
              render: (_, row) => money(row.payload.orderAmount),
            },
            {
              title: "Status",
              render: (_, row) => <Status value={row.status} />,
            },
            { title: "Issue", dataIndex: "error" },
            {
              title: "Actions",
              render: (_, row) => (
                <Space>
                  {["draft", "failed"].includes(row.status) && (
                    <Link to={`/orders/create?draft=${row._id}`}>Edit</Link>
                  )}
                  {row.status === "draft" && (
                    <Button
                      size="small"
                      loading={busy}
                      onClick={() => checkRates(row)}
                    >
                      Check rates
                    </Button>
                  )}
                  {row.orderId && (
                    <Link to={`/orders/${row.orderId}`}>Shipment</Link>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </div>
      <Modal
        width={900}
        title="Review bulk courier selections"
        open={bulkQuotes.length > 0}
        onCancel={() => setBulkQuotes([])}
        footer={
          <Button
            type="primary"
            loading={busy}
            disabled={!bulkQuotes.some((row) => row.courierId)}
            onClick={() =>
              Modal.confirm({
                title: "Book selected shipments?",
                content:
                  "The seller wallets will be charged the selected courier totals. Prices are checked again before each booking.",
                onOk: bookBulk,
              })
            }
          >
            Confirm bulk booking
          </Button>
        }
      >
        <Table<any>
          rowKey="draftId"
          pagination={false}
          dataSource={bulkQuotes}
          columns={[
            { title: "Draft", dataIndex: "reference" },
            {
              title: "Courier",
              render: (_, row) => (
                <Select
                  style={{ width: 330 }}
                  placeholder={
                    row.quotes.length
                      ? "Select courier"
                      : "No serviceable quotes"
                  }
                  value={row.courierId}
                  options={row.quotes.map((quote: any) => ({
                    value: quote.courierId,
                    label: `${quote.name} - ${money(quote.rate.totalCharge)}`,
                  }))}
                  onChange={(courierId) =>
                    setBulkQuotes((current) =>
                      current.map((item) =>
                        item.draftId === row.draftId
                          ? { ...item, courierId }
                          : item,
                      ),
                    )
                  }
                />
              ),
            },
            { title: "Issue", dataIndex: "error" },
          ]}
        />
      </Modal>
      <Modal
        width={760}
        title="Select a courier"
        open={!!rateDraft}
        onCancel={() => setRateDraft(undefined)}
        footer={
          <Button
            type="primary"
            disabled={!quote}
            loading={busy}
            onClick={() =>
              Modal.confirm({
                title: "Book this shipment?",
                content: `The seller wallet will be charged ${money(quote.rate.totalCharge)}.`,
                onOk: book,
              })
            }
          >
            Book shipment
          </Button>
        }
      >
        <Alert
          className="mb-4"
          type="info"
          message="Quotes use this seller's plan, custom pricing and courier preferences. The server checks the price again at booking."
        />
        <Table<any>
          rowKey="courierId"
          pagination={false}
          dataSource={quotes}
          rowSelection={{
            type: "radio",
            selectedRowKeys: quote ? [quote.courierId] : [],
            onChange: (_, rows) => setQuote(rows[0]),
          }}
          columns={[
            { title: "Courier", dataIndex: "name" },
            {
              title: "Chargeable weight",
              render: (_, row) => `${row.chargeableWeight / 1000} kg`,
            },
            { title: "Total", render: (_, row) => money(row.rate.totalCharge) },
          ]}
        />
      </Modal>
    </div>
  );
}
