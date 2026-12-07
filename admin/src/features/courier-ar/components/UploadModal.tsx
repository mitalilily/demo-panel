import { useState } from "react";
import { Button, Form, Input, Modal, Select, Upload } from "antd";
import { UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { useUploadCourierAr } from "../queries";

const COURIER_OPTIONS = [
  { value: "delhivery", label: "Delhivery" },
  { value: "ekart", label: "Ekart" },
  { value: "shadowfax", label: "Shadowfax" },
  { value: "xpressbees", label: "Xpressbees" },
  { value: "amazon", label: "Amazon Shipping" },
  { value: "fship", label: "Fship" },
  { value: "shipexindia", label: "ShipEx India" },
];

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function UploadModal({ open, onClose }: Props) {
  const [form] = Form.useForm();
  const [file, setFile] = useState<File | null>(null);
  const upload = useUploadCourierAr();

  function handleClose() {
    form.resetFields();
    setFile(null);
    onClose();
  }

  async function handleSubmit(values: { courierSlug: string; batchLabel: string }) {
    if (!file) {
      toast.error("Please select a file");
      return;
    }
    try {
      await upload.mutateAsync({ ...values, file });
      toast.success("Upload received. Processing in the background — refresh in a few seconds.");
      handleClose();
    } catch {
      toast.error("Upload failed. Please try again.");
    }
  }

  return (
    <Modal
      open={open}
      onCancel={handleClose}
      title="Upload Courier COD Statement"
      footer={null}
      destroyOnClose
    >
      <Form form={form} layout="vertical" onFinish={handleSubmit} className="mt-2">
        <Form.Item
          label="Courier"
          name="courierSlug"
          rules={[{ required: true, message: "Select a courier" }]}
        >
          <Select options={COURIER_OPTIONS} placeholder="Select courier" />
        </Form.Item>

        <Form.Item
          label="Batch label"
          name="batchLabel"
          rules={[{ required: true, message: "Enter a label for this batch" }]}
        >
          <Input placeholder="e.g. Delhivery COD – Nov 2025" />
        </Form.Item>

        <Form.Item label="Statement file" required>
          <Upload
            accept=".csv,.xlsx,.xls"
            beforeUpload={(f) => {
              setFile(f);
              return false;
            }}
            onRemove={() => setFile(null)}
            maxCount={1}
            fileList={file ? [{ uid: "1", name: file.name, status: "done" }] : []}
          >
            <Button icon={<UploadCloud className="w-4 h-4" />}>Choose file (CSV or Excel)</Button>
          </Upload>

        </Form.Item>

        <div className="flex justify-end gap-2">
          <Button onClick={handleClose}>Cancel</Button>
          <Button type="primary" htmlType="submit" loading={upload.isPending}>
            Upload
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
