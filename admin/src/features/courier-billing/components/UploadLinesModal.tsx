import { useState } from "react";
import { Alert, Button, Modal, Upload } from "antd";
import type { UploadFile, UploadProps } from "antd";
import { FileUp, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { useUploadInvoiceLines } from "../queries";

interface Props {
  open: boolean;
  onClose: () => void;
  invoiceId: string;
}

export default function UploadLinesModal({ open, onClose, invoiceId }: Props) {
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const mutation = useUploadInvoiceLines(invoiceId);

  const handleClose = () => {
    setFileList([]);
    onClose();
  };

  const beforeUpload: UploadProps["beforeUpload"] = (file) => {
    setFileList([file as unknown as UploadFile]);
    return false; // stop antd from auto-uploading — we send it ourselves
  };

  const handleSubmit = async () => {
    const file = fileList[0]?.originFileObj ?? (fileList[0] as unknown as File);
    if (!file) {
      toast.error("Choose a file first");
      return;
    }
    try {
      const { summary } = await mutation.mutateAsync(file as File);
      toast.success(
        `Processed ${summary.total} shipments: ${summary.matched} matched, ${summary.unmatched} unmatched, ${summary.rateMismatch + summary.weightMismatch} mismatched, ${summary.duplicate} duplicate`,
      );
      handleClose();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Failed to process file";
      toast.error(msg);
    }
  };

  return (
    <Modal open={open} title="Upload Courier's Shipment File" onCancel={handleClose} footer={null} destroyOnClose>
      <p className="text-sm text-muted mb-3">
        Upload the courier's shipment-level export (CSV or Excel) — one row per AWB. Every AWB is matched against our order
        records and compared to what we'd expect to pay for it, so duplicates, unmatched AWBs, and rate or weight
        differences are flagged automatically.
      </p>
      <Alert
        type="info"
        showIcon
        className="mb-3"
        message="Expected columns"
        description="An AWB column (AWB / AWB Number / Waybill) and an amount column (Amount / Billed Amount / Charge) are required. Weight and Zone columns are optional but improve matching."
      />
      <Upload.Dragger
        accept=".csv,.xlsx,.xls"
        fileList={fileList}
        beforeUpload={beforeUpload}
        onRemove={() => setFileList([])}
        maxCount={1}
      >
        <p className="flex justify-center mb-2"><UploadCloud size={28} className="text-muted" /></p>
        <p className="text-sm text-foreground">Click or drag a CSV / Excel file here</p>
        <p className="text-xs text-muted mt-1">Re-uploading replaces the previous reconciliation for this invoice</p>
      </Upload.Dragger>
      <div className="flex justify-end gap-2 pt-4">
        <Button onClick={handleClose}>Cancel</Button>
        <Button type="primary" icon={<FileUp size={14} />} loading={mutation.isPending} onClick={handleSubmit} disabled={fileList.length === 0}>
          Upload & Match
        </Button>
      </div>
    </Modal>
  );
}
