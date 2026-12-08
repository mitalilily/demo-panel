import { useEffect, useState } from "react";
import { DatePicker, Input, InputNumber, Modal, Select, Upload, message } from "antd";
import dayjs from "dayjs";
import { FileUp } from "lucide-react";
import { PendingFileChip } from "../../../components/common/PendingFileChip";
import { useCourierBillOptions, useCourierTaxProfiles, useCreateCourierNote } from "../queries";
import type { CourierNoteKind } from "../types";

/** Mirrors NOTE_MIMES in server/src/routes/salesPurchase.ts */
const NOTE_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
];
const NOTE_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls,.csv";
const MAX_MB = 5;

interface Draft {
  courierSlug?: string;
  courierInvoiceId?: string;
  noteNumber: string;
  noteDate: string;
  amount: number | null;
  remarks: string;
}

const EMPTY: Draft = { noteNumber: "", noteDate: dayjs().format("YYYY-MM-DD"), amount: null, remarks: "" };

function Label({ text, required }: { text: string; required?: boolean }) {
  return (
    <label className="text-xs font-medium text-muted block mb-1.5">
      {text} {required && <span className="text-error">*</span>}
    </label>
  );
}

export default function AddNoteModal({ kind, open, onClose }: { kind: CourierNoteKind; open: boolean; onClose: () => void }) {
  const create = useCreateCourierNote();
  const { data: profileData, isLoading: couriersLoading } = useCourierTaxProfiles(open);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const [tried, setTried] = useState(false);
  const { data: billData, isLoading: billsLoading } = useCourierBillOptions(draft.courierSlug);

  useEffect(() => {
    if (open) {
      setDraft(EMPTY);
      setFile(null);
      setTried(false);
    }
  }, [open]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const label = kind === "credit" ? "credit note" : "debit note";

  const errors = {
    courier: !draft.courierSlug && "Select a courier",
    number: !draft.noteNumber.trim() && "Note number is required",
    date: !draft.noteDate && "Select the note date",
    amount: !(draft.amount && draft.amount > 0) && "Amount must be greater than 0",
    file: !file && "Upload the courier's file",
  };
  const valid = !Object.values(errors).some(Boolean);

  const pick = (f: File) => {
    if (!NOTE_TYPES.includes(f.type) && !/\.(pdf|jpe?g|png|webp|xlsx|xls|csv)$/i.test(f.name)) {
      message.error(`${f.name}: only PDF, image or Excel/CSV files are allowed`);
    } else if (f.size > MAX_MB * 1024 * 1024) {
      message.error(`${f.name} is larger than ${MAX_MB} MB`);
    } else {
      setFile(f);
    }
    return Upload.LIST_IGNORE;
  };

  const submit = () => {
    setTried(true);
    if (!valid) return;
    create.mutate(
      {
        kind,
        courierSlug: draft.courierSlug!,
        courierInvoiceId: draft.courierInvoiceId ?? null,
        noteNumber: draft.noteNumber.trim(),
        noteDate: draft.noteDate,
        amount: draft.amount!,
        remarks: draft.remarks.trim() || undefined,
        file: file!,
      },
      {
        onSuccess: (res) => {
          message.success(res.message);
          onClose();
        },
      },
    );
  };

  const err = (e: string | false) => (tried && e ? <p className="text-xs text-error mt-1">{e}</p> : null);

  return (
    <Modal
      open={open}
      onCancel={onClose}
      onOk={submit}
      okText={`Add ${label}`}
      confirmLoading={create.isPending}
      title={`Add courier ${label}`}
      width={560}
      destroyOnClose
    >
      <p className="text-xs text-muted mb-4">
        {kind === "credit"
          ? "The courier has reduced what SearchCraft owes. Enter the details from their credit note and upload their file."
          : "The courier has added charges. Enter the details from their debit note and upload their file."}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4">
        <div>
          <Label text="Courier" required />
          <Select
            value={draft.courierSlug}
            onChange={(v) => set({ courierSlug: v, courierInvoiceId: undefined })}
            placeholder="Select courier"
            loading={couriersLoading}
            showSearch
            optionFilterProp="label"
            status={tried && errors.courier ? "error" : undefined}
            options={(profileData?.profiles ?? []).map((p) => ({ value: p.courierSlug, label: p.legalName || p.displayName }))}
            className="w-full"
          />
          {err(errors.courier)}
        </div>
        <div>
          <Label text="Against courier bill" />
          <Select
            value={draft.courierInvoiceId}
            onChange={(v) => set({ courierInvoiceId: v })}
            placeholder={draft.courierSlug ? "Optional" : "Pick a courier first"}
            disabled={!draft.courierSlug}
            loading={billsLoading}
            allowClear
            showSearch
            optionFilterProp="label"
            options={(billData?.bills ?? []).map((b) => ({
              value: b._id,
              label: `${b.invoiceNumber} · ${dayjs(b.periodFrom).format("DD MMM")}–${dayjs(b.periodTo).format("DD MMM YY")}`,
            }))}
            notFoundContent={draft.courierSlug ? "No bills for this courier" : null}
            className="w-full"
          />
        </div>
        <div>
          <Label text="Note number" required />
          <Input
            value={draft.noteNumber}
            onChange={(e) => set({ noteNumber: e.target.value })}
            placeholder="As printed on the courier's note"
            maxLength={60}
            status={tried && errors.number ? "error" : undefined}
          />
          {err(errors.number)}
        </div>
        <div>
          <Label text="Note date" required />
          <DatePicker
            value={draft.noteDate ? dayjs(draft.noteDate) : null}
            onChange={(d) => set({ noteDate: d ? d.format("YYYY-MM-DD") : "" })}
            disabledDate={(d) => d.isAfter(dayjs(), "day")}
            format="DD MMM YYYY"
            status={tried && errors.date ? "error" : undefined}
            className="w-full"
          />
          {err(errors.date)}
        </div>
        <div className="sm:col-span-2">
          <Label text="Amount (as on the note, including GST)" required />
          <InputNumber
            value={draft.amount}
            onChange={(v) => set({ amount: v })}
            min={0}
            precision={2}
            prefix="₹"
            placeholder="0.00"
            status={tried && errors.amount ? "error" : undefined}
            className="w-full"
          />
          {err(errors.amount)}
        </div>
        <div className="sm:col-span-2">
          <Label text="Courier's file" required />
          {file ? (
            <PendingFileChip file={file} onRemove={() => setFile(null)} />
          ) : (
            <Upload.Dragger accept={NOTE_ACCEPT} maxCount={1} showUploadList={false} beforeUpload={pick} className="block">
              <div className="flex flex-col items-center gap-1 py-2 text-sm text-muted">
                <FileUp size={20} />
                <span>Click or drag the courier's {label} here</span>
                <span className="text-xs">PDF, image or Excel/CSV · up to {MAX_MB} MB</span>
              </div>
            </Upload.Dragger>
          )}
          {err(errors.file)}
        </div>
        <div className="sm:col-span-2">
          <Label text="Remarks" />
          <Input.TextArea value={draft.remarks} onChange={(e) => set({ remarks: e.target.value })} rows={2} maxLength={500} placeholder="Optional" />
        </div>
      </div>
    </Modal>
  );
}
