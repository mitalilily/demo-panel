import { Button, Form, Input, Modal } from "antd";
import { toast } from "sonner";
import { useSetInvoiceStatus } from "../queries";

interface Props {
  open: boolean;
  onClose: () => void;
  invoiceId: string;
}

export default function DisputeModal({ open, onClose, invoiceId }: Props) {
  const [form] = Form.useForm<{ reason: string }>();
  const mutation = useSetInvoiceStatus(invoiceId);

  const handleClose = () => {
    form.resetFields();
    onClose();
  };

  const handleSubmit = async (v: { reason: string }) => {
    try {
      await mutation.mutateAsync({ status: "disputed", disputeReason: v.reason.trim() });
      toast.success("Invoice marked disputed");
      handleClose();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Failed to mark disputed";
      toast.error(msg);
    }
  };

  return (
    <Modal open={open} title="Dispute Invoice" onCancel={handleClose} footer={null} destroyOnClose>
      <p className="text-sm text-muted mb-4">
        Explain the discrepancy (e.g. duplicate AWB, incorrect weight slab, wrong zone). This is shown to whoever resolves it.
      </p>
      <Form form={form} layout="vertical" onFinish={handleSubmit}>
        <Form.Item label="Dispute Reason" name="reason" rules={[{ required: true, message: "Required" }]}>
          <Input.TextArea rows={3} placeholder="What's wrong with this invoice?" />
        </Form.Item>
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={handleClose}>Cancel</Button>
          <Button danger htmlType="submit" loading={mutation.isPending}>
            Mark Disputed
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
