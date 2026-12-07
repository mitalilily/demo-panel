import { Button, DatePicker, Form, Input, InputNumber, Modal } from "antd";
import type { Dayjs } from "dayjs";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/utils";
import { useAddInvoicePayment } from "../queries";

interface Props {
  open: boolean;
  onClose: () => void;
  invoiceId: string;
  outstanding: number;
}

interface FormValues {
  amount: number;
  date: Dayjs;
  reference?: string;
  bankName?: string;
}

export default function RecordPaymentModal({ open, onClose, invoiceId, outstanding }: Props) {
  const [form] = Form.useForm<FormValues>();
  const mutation = useAddInvoicePayment(invoiceId);

  const handleClose = () => {
    form.resetFields();
    onClose();
  };

  const handleSubmit = async (v: FormValues) => {
    try {
      await mutation.mutateAsync({
        amount: v.amount,
        date: v.date.format("YYYY-MM-DD"),
        reference: v.reference?.trim(),
        bankName: v.bankName?.trim(),
      });
      toast.success("Payment recorded");
      handleClose();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Failed to record payment";
      toast.error(msg);
    }
  };

  return (
    <Modal open={open} title="Record Payment" onCancel={handleClose} footer={null} destroyOnClose>
      <p className="text-sm text-muted mb-4">
        Outstanding balance: <strong className="text-foreground">{formatCurrency(outstanding)}</strong>
      </p>
      <Form form={form} layout="vertical" onFinish={handleSubmit} initialValues={{ amount: outstanding }}>
        <Form.Item
          label="Amount Paid (₹)"
          name="amount"
          rules={[
            { required: true, message: "Required" },
            {
              validator: async (_, v) => {
                if (v > outstanding + 0.01) return Promise.reject(`Cannot exceed outstanding ${formatCurrency(outstanding)}`);
                if (v <= 0) return Promise.reject("Must be greater than 0");
              },
            },
          ]}
        >
          <InputNumber min={0.01} step={0.01} max={outstanding} style={{ width: "100%" }} />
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
            Record Payment
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
