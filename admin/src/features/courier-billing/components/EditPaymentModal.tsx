import { useEffect } from "react";
import { Button, DatePicker, Form, Input, InputNumber, Modal } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/utils";
import { useUpdateInvoicePayment } from "../queries";
import type { AddPaymentPayload, InvoicePayment } from "../types";

interface Props {
  open: boolean;
  onClose: () => void;
  invoiceId: string;
  paymentIndex: number;
  existing: InvoicePayment;
  maxAmount: number;
}

interface FormValues {
  amount: number;
  date: Dayjs;
  reference?: string;
  bankName?: string;
}

export default function EditPaymentModal({ open, onClose, invoiceId, paymentIndex, existing, maxAmount }: Props) {
  const [form] = Form.useForm<FormValues>();
  const mutation = useUpdateInvoicePayment(invoiceId);

  useEffect(() => {
    if (open) {
      form.setFieldsValue({
        amount: existing.amount,
        date: dayjs(existing.date),
        reference: existing.reference || "",
        bankName: existing.bankName || "",
      });
    }
  }, [open, existing, form]);

  const handleClose = () => {
    form.resetFields();
    onClose();
  };

  const handleSubmit = async (v: FormValues) => {
    try {
      const payload: AddPaymentPayload = {
        amount: v.amount,
        date: v.date.format("YYYY-MM-DD"),
        reference: v.reference?.trim(),
        bankName: v.bankName?.trim(),
      };
      await mutation.mutateAsync({ index: paymentIndex, payload });
      toast.success("Payment updated");
      handleClose();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Failed to update payment";
      toast.error(msg);
    }
  };

  return (
    <Modal open={open} title="Edit Payment" onCancel={handleClose} footer={null} destroyOnClose>
      <p className="text-sm text-muted mb-4">
        Maximum amount: <strong className="text-foreground">{formatCurrency(maxAmount)}</strong>
      </p>
      <Form form={form} layout="vertical" onFinish={handleSubmit}>
        <Form.Item
          label="Amount Paid (₹)"
          name="amount"
          rules={[
            { required: true, message: "Required" },
            {
              validator: async (_, v) => {
                if (v > maxAmount + 0.01) return Promise.reject(`Cannot exceed ${formatCurrency(maxAmount)}`);
                if (v <= 0) return Promise.reject("Must be greater than 0");
              },
            },
          ]}
        >
          <InputNumber min={0.01} step={0.01} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item label="Payment Date" name="date" rules={[{ required: true, message: "Required" }]}>
          <DatePicker style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item label="Bank" name="bankName">
          <Input placeholder="e.g. HDFC Bank" />
        </Form.Item>
        <Form.Item label="Reference / UTR Number" name="reference">
          <Input placeholder="Transaction reference" />
        </Form.Item>
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={handleClose}>Cancel</Button>
          <Button type="primary" htmlType="submit" loading={mutation.isPending}>
            Save Changes
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
