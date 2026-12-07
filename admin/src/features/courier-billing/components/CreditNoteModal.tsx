import { Button, DatePicker, Form, Input, InputNumber, Modal } from "antd";
import type { Dayjs } from "dayjs";
import { toast } from "sonner";
import { useAddCreditNote } from "../queries";

interface Props {
  open: boolean;
  onClose: () => void;
  invoiceId: string;
}

interface FormValues {
  amount: number;
  reason: string;
  date: Dayjs;
  reference?: string;
}

export default function CreditNoteModal({ open, onClose, invoiceId }: Props) {
  const [form] = Form.useForm<FormValues>();
  const mutation = useAddCreditNote(invoiceId);

  const handleClose = () => {
    form.resetFields();
    onClose();
  };

  const handleSubmit = async (v: FormValues) => {
    try {
      await mutation.mutateAsync({
        amount: v.amount,
        reason: v.reason.trim(),
        date: v.date.format("YYYY-MM-DD"),
        reference: v.reference?.trim(),
      });
      toast.success("Credit note recorded");
      handleClose();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Failed to record credit note";
      toast.error(msg);
    }
  };

  return (
    <Modal open={open} title="Record Credit Note" onCancel={handleClose} footer={null} destroyOnClose>
      <p className="text-sm text-muted mb-4">
        For an amount the courier has agreed to credit back (e.g. a resolved overbilling dispute). It reduces what's still owed on this invoice.
      </p>
      <Form form={form} layout="vertical" onFinish={handleSubmit}>
        <Form.Item label="Credit Amount (₹)" name="amount" rules={[{ required: true, message: "Required" }]}>
          <InputNumber min={0.01} step={0.01} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item label="Reason" name="reason" rules={[{ required: true, message: "Required" }]}>
          <Input.TextArea rows={2} placeholder="Why the courier credited this back" />
        </Form.Item>
        <Form.Item label="Credit Note Date" name="date" rules={[{ required: true, message: "Required" }]}>
          <DatePicker style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item label="Reference Number" name="reference">
          <Input placeholder="Courier's credit note number" />
        </Form.Item>
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={handleClose}>Cancel</Button>
          <Button type="primary" htmlType="submit" loading={mutation.isPending}>
            Record Credit Note
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
