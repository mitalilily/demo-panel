import { useState } from "react";
import { Form, Input, Modal, message } from "antd";
import { useQueryClient } from "@tanstack/react-query";
import { useUpdateNotes, COD_REMITTANCE_KEY } from "../queries";
import { codRemittanceApi } from "../api";
import type { CodRemittanceItem } from "../types";

interface Props {
  open: boolean;
  onClose: () => void;
  remittance: (CodRemittanceItem & { remittanceIds?: string[] }) | null;
}

export default function NotesModal({ open, onClose, remittance }: Props) {
  const [form] = Form.useForm();
  const updateNotes = useUpdateNotes();
  const queryClient = useQueryClient();
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit() {
    if (!remittance) return;
    try {
      const values = await form.validateFields();
      setIsSubmitting(true);
      if (remittance.remittanceIds && remittance.remittanceIds.length > 1) {
        await Promise.all(
          remittance.remittanceIds.map((id) =>
            codRemittanceApi.updateNotes(id, values.notes || "")
          )
        );
        message.success("Notes updated");
        queryClient.invalidateQueries({ queryKey: COD_REMITTANCE_KEY });
        form.resetFields();
        onClose();
      } else {
        await updateNotes.mutateAsync({
          id: remittance._id,
          notes: values.notes || "",
        });
        message.success("Notes updated");
        form.resetFields();
        onClose();
      }
    } catch (err: any) {
      if (err?.errorFields) return;
      message.error(err?.message || "Failed to update notes");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      title="Edit Notes"
      open={open}
      onCancel={onClose}
      onOk={handleSubmit}
      confirmLoading={isSubmitting || updateNotes.isPending}
      okText="Save Notes"
      destroyOnClose
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{ notes: remittance?.notes || "" }}
      >
        <Form.Item
          name="notes"
          label="Notes"
          rules={[{ max: 1024, message: "Max 1024 characters" }]}
        >
          <Input.TextArea rows={4} placeholder="Add notes about this remittance..." />
        </Form.Item>
      </Form>
    </Modal>
  );
}
