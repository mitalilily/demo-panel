import { Alert, DatePicker, Form, Input, InputNumber, Modal, message } from "antd";
import { useSettleRemittanceWithBank } from "../queries";
import type { CodRemittanceItem } from "../types";
import { formatCurrency } from "@/lib/utils";
import SellerBankDetails from "./SellerBankDetails";

interface Props {
  open: boolean;
  onClose: () => void;
  remittance: CodRemittanceItem | null;
}

interface FormValues {
  utrNumber?: string;
  settledDate?: { toISOString: () => string } | null;
  amount?: number;
  notes?: string;
}

/**
 * Marks a single COD remittance as paid to the seller by direct bank transfer.
 * This is final and does NOT credit the seller's wallet.
 */
export default function SettleBankModal({ open, onClose, remittance }: Props) {
  const [form] = Form.useForm<FormValues>();
  const settleWithBank = useSettleRemittanceWithBank();

  async function handleSubmit() {
    if (!remittance) return;
    try {
      const values = await form.validateFields();
      await settleWithBank.mutateAsync({
        id: remittance._id,
        utrNumber: values.utrNumber?.trim() || undefined,
        settledDate: values.settledDate ? values.settledDate.toISOString() : undefined,
        amount: values.amount ?? undefined,
        notes: values.notes?.trim() || undefined,
      });
      message.success("Remittance marked as settled with bank");
      form.resetFields();
      onClose();
    } catch (err: any) {
      if (err?.errorFields) return;
      message.error(err?.message || "Failed to mark remittance as settled with bank");
    }
  }

  return (
    <Modal
      title="Mark as Settled with Bank"
      open={open}
      onCancel={() => {
        form.resetFields();
        onClose();
      }}
      onOk={handleSubmit}
      confirmLoading={settleWithBank.isPending}
      okText="Mark Settled with Bank"
      destroyOnClose
    >
      {remittance && (
        <div className="space-y-3">
          <div className="rounded-lg border border-border-light bg-background-elevated p-3 text-xs space-y-1.5">
            <div>
              <span className="text-muted">Order:</span>{" "}
              <span className="font-semibold text-foreground">{remittance.orderNumber}</span>
              <span className="ml-2 font-mono text-xs text-muted">AWB {remittance.awbNumber}</span>
            </div>
            <div>
              <span className="text-muted">Remittable Amount:</span>{" "}
              <span className="font-bold text-foreground">{formatCurrency(remittance.remittableAmount)}</span>
            </div>
          </div>

          <Alert
            type="warning"
            showIcon
            message="The seller's wallet will NOT be credited."
            description="Use this only when the COD amount has already been paid to the seller's bank account. This cannot be undone, and the entry can no longer be credited to the wallet."
          />

          {remittance.userId && <SellerBankDetails userId={remittance.userId} />}

          <Form
            form={form}
            layout="vertical"
            initialValues={{ amount: remittance.remittableAmount }}
          >
            <Form.Item name="utrNumber" label="UTR / bank reference" rules={[{ max: 64 }]}>
              <Input placeholder="Optional — e.g. NEFT/IMPS UTR number" />
            </Form.Item>
            <Form.Item name="settledDate" label="Bank transfer date">
              <DatePicker className="w-full" placeholder="Defaults to today" />
            </Form.Item>
            <Form.Item name="amount" label="Amount paid to bank">
              <InputNumber className="w-full" min={0.01} precision={2} prefix="₹" />
            </Form.Item>
            <Form.Item name="notes" label="Notes" rules={[{ max: 1024 }]}>
              <Input.TextArea rows={3} placeholder="Optional internal note" />
            </Form.Item>
          </Form>
        </div>
      )}
    </Modal>
  );
}
