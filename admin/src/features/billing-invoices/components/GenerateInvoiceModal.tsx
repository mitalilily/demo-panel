import { useState } from "react";
import { Form, DatePicker, Modal, Select, message } from "antd";
import { useGenerateInvoice } from "../queries";
import { useUsers } from "../../users/queries";
import { useDebounce } from "@/hooks/useDebounce";

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function GenerateInvoiceModal({ open, onClose }: Props) {
  const [form] = Form.useForm();
  const generate = useGenerateInvoice();
  const [userSearch, setUserSearch] = useState("");
  const debouncedSearch = useDebounce(userSearch, 300);

  const { data: usersData, isLoading: usersLoading } = useUsers({
    search: debouncedSearch || undefined,
    limit: 20,
  });

  const userOptions = (usersData?.users ?? []).map((u) => ({
    label: `${[u.merchantId, u.businessName || u.name || "Unnamed"].filter(Boolean).join(" - ")} - ${u.email || u.phone || "No contact"}`,
    value: u.id,
  }));

  function handleSubmit() {
    form.validateFields().then((values) => {
      generate.mutate(
        {
          userId: values.userId || undefined,
          periodStart: values.period[0].toISOString(),
          periodEnd: values.period[1].toISOString(),
        },
        {
          onSuccess: (data) => {
            const [invoice] = data.invoices;
            if (values.userId && invoice) {
              message.success(`Invoice ${invoice.invoiceNumber} generated`);
            } else {
              message.success(`${data.invoices.length} generated, ${data.skipped} already invoiced`);
            }
            if (data.errors.length > 0) {
              message.warning(`${data.errors.length} seller(s) failed — check the server logs`);
            }
            form.resetFields();
            setUserSearch("");
            onClose();
          },
          onError: (err: any) => {
            message.error(err?.response?.data?.error || "Failed to generate invoice");
          },
        },
      );
    });
  }

  return (
    <Modal
      title="Generate Invoice"
      open={open}
      onCancel={onClose}
      onOk={handleSubmit}
      confirmLoading={generate.isPending}
      okText="Generate"
      destroyOnClose
    >
      <p className="text-sm text-muted mb-4">
        Invoices for the previous month are issued automatically at 11 AM on the 1st of every month. Use this to generate one
        for any other billing period.
      </p>
      <Form form={form} layout="vertical">
        <Form.Item
          name="period"
          label="Billing Period"
          rules={[{ required: true, message: "Select billing period" }]}
        >
          <DatePicker.RangePicker
            className="w-full"
            disabledDate={(d) => d && d.valueOf() > Date.now()}
          />
        </Form.Item>
        <Form.Item
          name="userId"
          label="Seller"
          extra="Leave empty to generate for every seller with billable orders in that period."
        >
          <Select
            showSearch
            allowClear
            placeholder="All sellers — or search by name, email, phone, merchant ID"
            filterOption={false}
            onSearch={setUserSearch}
            loading={usersLoading}
            options={userOptions}
            notFoundContent={usersLoading ? "Searching…" : "No users found"}
          />
        </Form.Item>
      </Form>
      <p className="text-sm text-muted">GST 18% is applied: CGST 9% + SGST 9%.</p>
    </Modal>
  );
}
