import { useEffect, useMemo, useState } from "react";
import { Button, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Radio, Select, Upload } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { Paperclip, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/utils";
import { MessageAttachment } from "@/components/common/MessageAttachment";
import { PendingFileChip } from "@/components/common/PendingFileChip";
import { courierBillingApi } from "../api";
import { useCreateCourierInvoice, useUpdateCourierInvoice, useDeleteInvoiceBill, useDeleteInvoiceDocument, useExpectedCost } from "../queries";
import { TAX_TYPE_LABELS, TAX_TYPES, type CourierInvoiceDetail, type CreateInvoicePayload, type InvoiceAttachment, type TaxType } from "../types";

const { RangePicker } = DatePicker;

const MAX_BILL_MB = 20;

interface Props {
  open: boolean;
  onClose: () => void;
  courierOptions: { value: string; label: string }[];
  onCreated: (id: string) => void;
  /** When set, edits this invoice's billed figures instead of creating a new one. */
  existing?: CourierInvoiceDetail;
}

interface FormValues {
  courierSlug: string;
  invoiceNumber: string;
  period: [Dayjs, Dayjs];
  shipmentsBilled: number;
  baseFreight: number;
  fscAmount: number;
  dphAmount: number;
  otherCharges: number;
  codCharges: number;
  discount: number;
  taxType: TaxType;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  roundOff: number;
  notes?: string;
}

const DEFAULTS: Partial<FormValues> = {
  fscAmount: 0,
  dphAmount: 0,
  otherCharges: 0,
  codCharges: 0,
  discount: 0,
  taxType: "intra",
  cgstPercent: 9,
  sgstPercent: 9,
  igstPercent: 18,
  roundOff: 0,
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Live preview of the standard invoice breakdown — mirrors computeBilledAmounts() on the server exactly. */
function previewAmounts(v: Partial<FormValues>) {
  const rate = v.baseFreight ?? 0;
  const shipments = v.shipmentsBilled ?? 0;
  const taxableFreightAmount = round2(rate * shipments);
  const fscAmount = round2(v.fscAmount ?? 0);
  const dphAmount = round2(v.dphAmount ?? 0);
  const taxableAmount = round2(taxableFreightAmount + fscAmount + dphAmount + (v.otherCharges ?? 0) + (v.codCharges ?? 0));
  const postDiscount = round2(Math.max(taxableAmount - (v.discount ?? 0), 0));

  const isIntra = (v.taxType ?? "intra") === "intra";
  const cgstAmount = isIntra ? round2(postDiscount * ((v.cgstPercent ?? 0) / 100)) : 0;
  const sgstAmount = isIntra ? round2(postDiscount * ((v.sgstPercent ?? 0) / 100)) : 0;
  const igstAmount = isIntra ? 0 : round2(postDiscount * ((v.igstPercent ?? 0) / 100));
  const gstAmount = round2(cgstAmount + sgstAmount + igstAmount);

  const totalInvoiceAmount = round2(postDiscount + gstAmount + (v.roundOff ?? 0));
  return { taxableFreightAmount, fscAmount, dphAmount, taxableAmount, postDiscount, cgstAmount, sgstAmount, igstAmount, gstAmount, totalInvoiceAmount };
}

export default function InvoiceFormModal({ open, onClose, courierOptions, onCreated, existing }: Props) {
  const [form] = Form.useForm<FormValues>();
  const [values, setValues] = useState<Partial<FormValues>>(DEFAULTS);
  const isEdit = !!existing;
  const createMutation = useCreateCourierInvoice();
  const updateMutation = useUpdateCourierInvoice(existing?._id ?? "");
  const deleteBillMutation = useDeleteInvoiceBill(existing?._id ?? "");
  const deleteDocMutation = useDeleteInvoiceDocument(existing?._id ?? "");

  /** Legacy single bill attachment saved on the invoice */
  const [savedBill, setSavedBill] = useState<InvoiceAttachment | null>(null);
  /** New-style attachments already saved */
  const [savedDocs, setSavedDocs] = useState<InvoiceAttachment[]>([]);
  /** Files picked in this session, uploaded after invoice is saved */
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  const pickFile = (picked: File) => {
    if (picked.size > MAX_BILL_MB * 1024 * 1024) {
      toast.error(`${picked.name} is larger than ${MAX_BILL_MB} MB`);
    } else {
      setPendingFiles((prev) => [...prev, picked]);
    }
    return Upload.LIST_IGNORE;
  };

  useEffect(() => {
    if (!open) return;
    setPendingFiles([]);
    setSavedBill(existing?.billAttachment ?? null);
    setSavedDocs(existing?.billAttachments ?? []);
    if (existing) {
      const v: Partial<FormValues> = {
        courierSlug: existing.courierSlug,
        invoiceNumber: existing.invoiceNumber,
        period: [dayjs(existing.periodFrom), dayjs(existing.periodTo)],
        shipmentsBilled: existing.shipmentsBilled,
        baseFreight: existing.baseFreight,
        fscAmount: existing.fscAmount,
        dphAmount: existing.dphAmount,
        otherCharges: existing.otherCharges,
        codCharges: existing.codCharges,
        discount: existing.discount,
        taxType: existing.taxType,
        cgstPercent: existing.cgstPercent || 9,
        sgstPercent: existing.sgstPercent || 9,
        igstPercent: existing.igstPercent || 18,
        roundOff: existing.roundOff,
        notes: existing.notes,
      };
      form.setFieldsValue(v as FormValues);
      setValues(v);
    } else {
      form.resetFields();
      setValues(DEFAULTS);
    }
  }, [open, existing, form]);

  const expectedParams = useMemo(() => {
    if (isEdit || !values.courierSlug || !values.period?.[0] || !values.period?.[1]) return null;
    return { courierSlug: values.courierSlug, from: values.period[0].format("YYYY-MM-DD"), to: values.period[1].format("YYYY-MM-DD") };
  }, [isEdit, values.courierSlug, values.period]);
  const { data: expectedData, isFetching: expectedLoading } = useExpectedCost(expectedParams);
  const expected = expectedData?.expected;

  const preview = previewAmounts(values);
  const isIntra = (values.taxType ?? "intra") === "intra";

  const handleClose = () => {
    form.resetFields();
    setValues(DEFAULTS);
    setPendingFiles([]);
    onClose();
  };

  const handleSubmit = async (v: FormValues) => {
    const common = {
      shipmentsBilled: v.shipmentsBilled ?? 0,
      baseFreight: v.baseFreight,
      fscAmount: v.fscAmount ?? 0,
      dphAmount: v.dphAmount ?? 0,
      otherCharges: v.otherCharges ?? 0,
      codCharges: v.codCharges ?? 0,
      discount: v.discount ?? 0,
      taxType: v.taxType ?? "intra",
      cgstPercent: v.cgstPercent ?? 9,
      sgstPercent: v.sgstPercent ?? 9,
      igstPercent: v.igstPercent ?? 18,
      roundOff: v.roundOff ?? 0,
      notes: v.notes?.trim(),
    };
    try {
      let invoiceId: string;
      if (isEdit) {
        const { invoice } = await updateMutation.mutateAsync({ invoiceNumber: v.invoiceNumber.trim(), ...common });
        invoiceId = invoice._id;
      } else {
        const payload: CreateInvoicePayload = {
          courierSlug: v.courierSlug,
          invoiceNumber: v.invoiceNumber.trim(),
          periodFrom: v.period[0].format("YYYY-MM-DD"),
          periodTo: v.period[1].format("YYYY-MM-DD"),
          ...common,
        };
        const { invoice } = await createMutation.mutateAsync(payload);
        invoiceId = invoice._id;
      }
      if (pendingFiles.length > 0) {
        try {
          await courierBillingApi.uploadDocuments(invoiceId, pendingFiles);
        } catch {
          toast.error("Invoice saved, but some documents couldn't be uploaded — attach them again from the invoice page");
        }
      }
      handleClose();
      onCreated(invoiceId);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? `Failed to ${isEdit ? "update" : "record"} invoice`;
      toast.error(msg);
    }
  };

  return (
    <Modal open={open} title={isEdit ? "Edit Courier Invoice" : "Record Courier Invoice"} onCancel={handleClose} footer={null} width={760} destroyOnClose>
      <p className="text-sm text-muted mb-4">
        Enter the figures exactly as the courier's own GST tax invoice states them. The total below is computed the same
        way the courier computes it — taxable amount, less any discount, plus CGST+SGST (same state) or IGST (different
        state), plus round-off.
      </p>

      <Form
        form={form}
        layout="vertical"
        onFinish={handleSubmit}
        onValuesChange={(_, all) => setValues(all)}
        initialValues={DEFAULTS}
      >
        <div className="grid grid-cols-2 gap-x-4">
          <Form.Item label="Courier" name="courierSlug" rules={[{ required: true, message: "Required" }]}>
            <Select options={courierOptions} placeholder="Select courier" showSearch optionFilterProp="label" disabled={isEdit} />
          </Form.Item>
          <Form.Item label="Invoice Number" name="invoiceNumber" rules={[{ required: true, message: "Required" }]}>
            <Input placeholder="e.g. SFXSI242627-1235" />
          </Form.Item>
          <Form.Item label="Billing Period" name="period" rules={[{ required: true, message: "Required" }]}>
            <RangePicker style={{ width: "100%" }} disabled={isEdit} />
          </Form.Item>
          <Form.Item
            label="Shipments Billed (per courier's invoice)"
            name="shipmentsBilled"
            tooltip="Multiplies Base Freight below into the total base freight — and is cross-checked against our own order count."
            rules={[{ required: true, message: "Required" }, { type: "number", min: 1, message: "Must be at least 1" }]}
          >
            <InputNumber min={1} style={{ width: "100%" }} placeholder="0" />
          </Form.Item>
        </div>
        {isEdit && <p className="text-xs text-muted -mt-2 mb-4">Courier and billing period can't be changed after creation — delete and re-record if they were wrong.</p>}

        {expectedParams && (
          <div className="mb-4 rounded-lg border border-border-light bg-surface-muted px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground mb-1">
              <Sparkles size={13} className="text-primary" /> Expected, computed live from our order records
            </div>
            {expectedLoading ? (
              <div className="h-4 w-40 rounded skeleton" />
            ) : expected ? (
              <p className="text-xs text-muted">
                <strong className="text-foreground">{expected.shipments.toLocaleString("en-IN")}</strong> shipments on{" "}
                {courierOptions.find((o) => o.value === values.courierSlug)?.label} in this period
                {expected.uncostedShipments > 0 && (
                  <span className="text-amber-600"> ({expected.uncostedShipments} have no rate on file)</span>
                )}
                {" · "}we expect to owe <strong className="text-foreground">{formatCurrency(expected.expectedAmount)}</strong>
              </p>
            ) : (
              <p className="text-xs text-muted">No shipments found for this courier in this period.</p>
            )}
          </div>
        )}

        <div className="mb-2 font-medium text-sm">Courier's Billed Amount</div>
        <div className="grid grid-cols-2 gap-x-4">
          <Form.Item label="Base Freight — Rate per Shipment (₹)" name="baseFreight" rules={[{ required: true, message: "Required" }]}>
            <InputNumber min={0} step={0.0001} style={{ width: "100%" }} placeholder="0" />
          </Form.Item>
          <Form.Item label="× Shipments Billed = Taxable Amount" className="mb-0">
            <span className="text-xs text-muted">
              Use the invoice's own rate if it states one; otherwise divide its "Freight Charge" / "Tax'ble Value" by
              the shipment count for the exact rate (avoids rounding drift)
            </span>
          </Form.Item>
          <Form.Item label="FSC — Fuel Surcharge (₹)" name="fscAmount">
            <InputNumber min={0} step={0.01} style={{ width: "100%" }} placeholder="0" />
          </Form.Item>
          <Form.Item label="DPH — Diesel Price Hike (₹)" name="dphAmount">
            <InputNumber min={0} step={0.01} style={{ width: "100%" }} placeholder="0" />
          </Form.Item>
          <Form.Item label="Other Charges (₹)" name="otherCharges">
            <InputNumber min={0} step={0.01} style={{ width: "100%" }} placeholder="0" />
          </Form.Item>
          <Form.Item label="COD Handling Charges (₹)" name="codCharges">
            <InputNumber min={0} step={0.01} style={{ width: "100%" }} placeholder="0" />
          </Form.Item>
          <Form.Item label="Discount (₹)" name="discount">
            <InputNumber min={0} step={0.01} style={{ width: "100%" }} placeholder="0" />
          </Form.Item>
          <Form.Item label="Round Off (₹, can be negative)" name="roundOff">
            <InputNumber step={0.01} style={{ width: "100%" }} placeholder="0" />
          </Form.Item>
        </div>

        <div className="mb-2 font-medium text-sm">Tax (as on the courier's GST invoice)</div>
        <Form.Item name="taxType" className="mb-2">
          <Radio.Group options={TAX_TYPES.map((t) => ({ value: t, label: TAX_TYPE_LABELS[t] }))} optionType="button" buttonStyle="solid" />
        </Form.Item>
        <div className="grid grid-cols-2 gap-x-4">
          {isIntra ? (
            <>
              <Form.Item label="CGST (%)" name="cgstPercent" rules={[{ required: true, message: "Required" }]}>
                <InputNumber min={0} max={100} step={0.5} style={{ width: "100%" }} placeholder="9" />
              </Form.Item>
              <Form.Item label="SGST (%)" name="sgstPercent" rules={[{ required: true, message: "Required" }]}>
                <InputNumber min={0} max={100} step={0.5} style={{ width: "100%" }} placeholder="9" />
              </Form.Item>
            </>
          ) : (
            <Form.Item label="IGST (%)" name="igstPercent" rules={[{ required: true, message: "Required" }]}>
              <InputNumber min={0} max={100} step={0.5} style={{ width: "100%" }} placeholder="18" />
            </Form.Item>
          )}
        </div>

        <div className="rounded-lg border border-border-light px-4 py-3 mb-4 space-y-1.5">
          <Row
            label={`Taxable Amount (${formatCurrency(values.baseFreight ?? 0)} × ${values.shipmentsBilled ?? 0})`}
            value={preview.taxableFreightAmount}
          />
          <Row label="FSC" value={preview.fscAmount} />
          <Row label="DPH" value={preview.dphAmount} />
          <Row label="Other Charges" value={values.otherCharges ?? 0} />
          <Row label="COD Handling Charges" value={values.codCharges ?? 0} />
          <div className="h-px bg-border-light my-1" />
          <Row label="Total Taxable Amount" value={preview.taxableAmount} bold />
          {(values.discount ?? 0) > 0 && <Row label="Discount" value={-(values.discount ?? 0)} />}
          {isIntra ? (
            <>
              <Row label={`CGST (${values.cgstPercent ?? 0}%)`} value={preview.cgstAmount} />
              <Row label={`SGST (${values.sgstPercent ?? 0}%)`} value={preview.sgstAmount} />
            </>
          ) : (
            <Row label={`IGST (${values.igstPercent ?? 0}%)`} value={preview.igstAmount} />
          )}
          {(values.roundOff ?? 0) !== 0 && <Row label="Round Off" value={values.roundOff ?? 0} />}
          <div className="h-px bg-border-light my-1" />
          <Row label="Total Invoice Amount" value={preview.totalInvoiceAmount} bold large />
        </div>

        <Form.Item label="Notes" name="notes">
          <Input.TextArea rows={2} placeholder="Optional — context for reviewers" />
        </Form.Item>

        <Form.Item label="Supporting Documents" className="mb-4" tooltip="Attach any number of files — bills, emails, PDFs, spreadsheets, images. Stored as-is for reference.">
          {/* Legacy single bill (edit mode only) */}
          {savedBill && existing && (
            <div className="flex items-center gap-2 mb-2">
              <MessageAttachment path={courierBillingApi.billPath(existing._id)} name={savedBill.name} contentType={savedBill.contentType} size={savedBill.size} />
              <Popconfirm title="Remove this document?" onConfirm={() => deleteBillMutation.mutate(undefined, { onSuccess: () => setSavedBill(null) })} okText="Remove" okButtonProps={{ danger: true, loading: deleteBillMutation.isPending }}>
                <button type="button" className="p-0.5 text-muted hover:text-danger shrink-0"><X className="w-3.5 h-3.5" /></button>
              </Popconfirm>
            </div>
          )}
          {/* New-style attachments (edit mode only) */}
          {savedDocs.map((doc, i) => (
            <div key={i} className="flex items-center gap-2 mb-2">
              <MessageAttachment path={courierBillingApi.documentPath(existing!._id, i)} name={doc.name} contentType={doc.contentType} size={doc.size} />
              <Popconfirm title="Remove this document?" onConfirm={() => deleteDocMutation.mutate(i, { onSuccess: () => setSavedDocs((prev) => prev.filter((_, idx) => idx !== i)) })} okText="Remove" okButtonProps={{ danger: true, loading: deleteDocMutation.isPending }}>
                <button type="button" className="p-0.5 text-muted hover:text-danger shrink-0"><X className="w-3.5 h-3.5" /></button>
              </Popconfirm>
            </div>
          ))}
          {/* Pending files (not yet uploaded) */}
          {pendingFiles.map((f, i) => (
            <div key={i} className="mb-1">
              <PendingFileChip file={f} onRemove={() => setPendingFiles((prev) => prev.filter((_, idx) => idx !== i))} />
            </div>
          ))}
          <Upload.Dragger multiple beforeUpload={pickFile} showUploadList={false} className="block mt-1">
            <div className="flex items-center justify-center gap-2 py-1 text-sm text-muted">
              <Paperclip size={15} />
              <span>Click or drag files here — any type (PDF, Excel, CSV, image, etc.), up to {MAX_BILL_MB} MB each</span>
            </div>
          </Upload.Dragger>
        </Form.Item>

        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={handleClose}>Cancel</Button>
          <Button type="primary" htmlType="submit" loading={isEdit ? updateMutation.isPending : createMutation.isPending}>
            {isEdit ? "Save Changes" : "Save Invoice"}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

function Row({ label, value, bold, large }: { label: string; value: number; bold?: boolean; large?: boolean }) {
  return (
    <div className={`flex items-center justify-between text-sm ${bold ? "font-semibold text-foreground" : "text-muted"} ${large ? "text-base" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">{formatCurrency(value)}</span>
    </div>
  );
}
