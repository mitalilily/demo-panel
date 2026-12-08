import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Controller, useFieldArray, useForm, useWatch, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Checkbox, DatePicker, Input, InputNumber, Radio, Select, Spin, Steps, Switch, Upload, message } from "antd";
import dayjs from "dayjs";
import { AlertTriangle, CheckCircle2, ChevronLeft, CirclePlus, Paperclip, Plus, Trash2, X } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { PendingFileChip } from "@/components/common/PendingFileChip";
import { useAuth } from "@/contexts/AuthContext";
import { formatCurrency } from "@/lib/utils";
import { expensesApi } from "../api";
import { useCostCenters, useExpense, useExpenseCategories, useSaveExpense } from "../queries";
import {
  ACCOUNTING_TYPES,
  ACCOUNTING_TYPE_LABEL,
  ATTACHMENT_TYPES,
  GST_RATES,
  MAX_ATTACHMENT_MB,
  MAX_DOCUMENTS,
  PAYMENT_MODES,
  STEP_FIELDS,
  TDS_SECTIONS,
  calcExpense,
  expenseDefaults,
  expenseSchema,
  expenseToForm,
  type ExpenseFormValues,
} from "../schemas";
import type { AccountingType, ExpenseAttachment, ExpenseDocument } from "../types";
import AttachmentLink from "../../../components/finance/FileLink";
import { StatusTag } from "../components/StatusTags";
import Field from "../components/Field";

const STEPS = [
  { title: "Basic information", short: "Basic" },
  { title: "Invoice & GST", short: "Invoice & GST" },
  { title: "Accounting classification", short: "Classification" },
  { title: "Payment information", short: "Payment" },
  { title: "Documents & approval", short: "Documents" },
  { title: "Review & save", short: "Review" },
];

const ACCOUNT_HEAD: Record<AccountingType, string> = {
  operating_expense: "expense",
  fixed_asset: "Fixed assets",
  refundable_deposit: "Security deposits",
  prepaid_expense: "Prepaid expenses",
  vendor_advance: "Vendor advances",
  other: "Other assets / liabilities",
};

/** Index of the first step that has a validation error. */
function firstStepWithError(errors: FieldErrors<ExpenseFormValues>) {
  const keys = Object.keys(errors) as (keyof ExpenseFormValues)[];
  const idx = STEP_FIELDS.findIndex((fields) => fields.some((f) => keys.includes(f)));
  return idx === -1 ? 0 : idx;
}

function pickFiles(files: File[], onOk: (ok: File[]) => void) {
  const ok = files.filter((f) => {
    if (!ATTACHMENT_TYPES.includes(f.type)) {
      message.error(`${f.name}: only JPG, PNG, WebP or PDF files are allowed`);
      return false;
    }
    if (f.size > MAX_ATTACHMENT_MB * 1024 * 1024) {
      message.error(`${f.name} is larger than ${MAX_ATTACHMENT_MB} MB`);
      return false;
    }
    return true;
  });
  if (ok.length) onOk(ok);
}

export default function ExpenseFormPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isEdit = !!id;

  const { data: expenseData, isLoading: expenseLoading } = useExpense(id);
  const expense = expenseData?.expense;
  const { data: categoryData, isLoading: categoriesLoading } = useExpenseCategories();
  const { data: costCenterData } = useCostCenters();
  const categories = categoryData?.categories ?? [];
  const costCenters = (costCenterData?.costCenters ?? []).filter((c) => c.isActive || c._id === expense?.costCenter?._id);
  const save = useSaveExpense();

  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(isEdit ? STEPS.length - 1 : 0);

  const {
    control,
    handleSubmit,
    reset,
    trigger,
    setValue,
    getFieldState,
    formState: { errors },
  } = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: expenseDefaults(),
    mode: "onTouched",
  });
  const payments = useFieldArray({ control, name: "payments" });

  // ── Files ──
  const [savedBill, setSavedBill] = useState<ExpenseAttachment | null>(null);
  const [billFile, setBillFile] = useState<File | null>(null);
  const [savedDocs, setSavedDocs] = useState<ExpenseDocument[]>([]);
  const [newDocs, setNewDocs] = useState<File[]>([]);

  useEffect(() => {
    if (!expense) return;
    reset(expenseToForm(expense));
    setSavedBill(expense.attachment);
    setSavedDocs(expense.documents);
  }, [expense, reset]);

  const values = useWatch({ control }) as ExpenseFormValues;
  const calc = calcExpense(values);

  // Accounting period follows the expense date until the user picks one
  useEffect(() => {
    if (values.date && !getFieldState("accountingPeriod").isDirty) {
      setValue("accountingPeriod", values.date.slice(0, 7));
    }
  }, [values.date, getFieldState, setValue]);

  // ── Duplicate check (on the review step) ──
  const dupParams = {
    vendorGstin: values.vendorGstin || undefined,
    invoiceNumber: values.invoiceNumber || undefined,
    vendor: values.vendor || undefined,
    totalAmount: calc.totalAmount || undefined,
    date: values.date || undefined,
    excludeId: id,
  };
  const { data: dupData, isFetching: dupLoading } = useQuery({
    queryKey: ["expenses", "duplicate-check", dupParams],
    queryFn: () => expensesApi.checkDuplicate(dupParams),
    enabled: step === STEPS.length - 1,
  });

  const next = async () => {
    const ok = await trigger(STEP_FIELDS[step]);
    if (!ok) return;
    const n = Math.min(step + 1, STEPS.length - 1);
    setStep(n);
    setMaxStep((m) => Math.max(m, n));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const onSave = (submit: boolean) =>
    handleSubmit(
      (v) =>
        save.mutate(
          {
            id,
            ...v,
            costCenter: v.costCenter || null,
            invoiceDate: v.invoiceDate || null,
            tdsSection: v.tdsApplicable ? v.tdsSection : "",
            tdsPercent: v.tdsApplicable ? v.tdsPercent : 0,
            submit,
            file: billFile,
            removeAttachment: Boolean(expense?.attachment) && !savedBill && !billFile,
            documents: newDocs,
            removeDocumentIds: (expense?.documents ?? []).filter((d) => !savedDocs.some((s) => s._id === d._id)).map((d) => d._id),
          },
          {
            onSuccess: (res) => {
              message.success(res.message);
              navigate("/expenses/register");
            },
          },
        ),
      (errs) => {
        setStep(firstStepWithError(errs));
        message.error("Some fields need fixing before saving");
      },
    )();

  const checks = useMemo(() => {
    const list: { ok: boolean; text: string }[] = [];
    const dups = dupData?.duplicates ?? [];
    list.push(
      dups.length
        ? { ok: false, text: `Possible duplicate of ${dups.map((d) => d.expenseId).join(", ")}` }
        : { ok: true, text: "No duplicate invoice found" },
    );
    if (calc.gstAmount > 0) {
      list.push(
        values.vendorGstin
          ? { ok: true, text: "Vendor GSTIN is in a valid format" }
          : { ok: false, text: "GST is charged but no vendor GSTIN is entered" },
      );
      if (!values.invoiceNumber) list.push({ ok: false, text: "GST invoice has no invoice number" });
    }
    if (values.itcEligible && !values.vendorGstin) list.push({ ok: false, text: "ITC can only be claimed with the vendor's GSTIN" });
    list.push(savedBill || billFile ? { ok: true, text: "Bill attached" } : { ok: false, text: "No bill / receipt attached" });
    return list;
  }, [dupData, calc.gstAmount, values.vendorGstin, values.invoiceNumber, values.itcEligible, savedBill, billFile]);

  // ── Guards ──
  if (isEdit && expenseLoading) {
    return (
      <div className="py-24 flex justify-center">
        <Spin />
      </div>
    );
  }
  if (isEdit && !expense) return <Alert type="error" showIcon message="Expense not found" />;
  if (expense?.status === "posted") {
    return (
      <Alert
        type="warning"
        showIcon
        message={`${expense.expenseId} is posted and locked`}
        description="Ask an approver to reopen it as a draft from the Expense Register before editing."
        action={<Button onClick={() => navigate("/expenses/register")}>Back to register</Button>}
      />
    );
  }

  const categoryName = categories.find((c) => c._id === values.category)?.name ?? "";
  const costCenterName = costCenters.find((c) => c._id === values.costCenter)?.name ?? "";

  return (
    <div className="space-y-5 max-w-5xl">
      <button
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors bg-transparent border-none cursor-pointer p-0"
      >
        <ChevronLeft size={13} /> Back
      </button>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          icon={CirclePlus}
          title={isEdit ? `Edit expense · ${expense!.expenseId}` : "Add expense"}
          subtitle="Six steps: details, tax, classification, payment, documents and review"
        />
        {expense && <StatusTag status={expense.status} />}
      </div>

      {expense?.status === "rejected" && expense.approvalComment && (
        <Alert type="error" showIcon message="Rejected by approver" description={expense.approvalComment} />
      )}

      <Steps
        current={step}
        size="small"
        onChange={(s) => s <= maxStep && setStep(s)}
        items={STEPS.map((s, i) => ({ title: s.short, disabled: i > maxStep }))}
        className="!mb-2"
      />

      <div className="rounded-xl border border-border-light bg-background-elevated p-4 sm:p-6">
        <div className="flex items-baseline gap-3 mb-5">
          <span className="text-2xl font-bold text-primary tabular-nums">{String(step + 1).padStart(2, "0")}</span>
          <h2 className="text-base font-semibold text-foreground">{STEPS[step].title}</h2>
        </div>

        {/* ── 01 Basic information ── */}
        {step === 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4">
            <Field label="Expense ID" hint="Generated when the expense is first saved">
              <Input value={expense?.expenseId ?? "Auto-generated"} disabled />
            </Field>
            <Field label="Expense date" required error={errors.date?.message}>
              <Controller
                control={control}
                name="date"
                render={({ field }) => (
                  <DatePicker
                    value={field.value ? dayjs(field.value) : null}
                    onChange={(d) => field.onChange(d ? d.format("YYYY-MM-DD") : "")}
                    disabledDate={(d) => d.isAfter(dayjs(), "day")}
                    format="DD MMM YYYY"
                    status={errors.date ? "error" : undefined}
                    className="w-full"
                  />
                )}
              />
            </Field>
            <Field
              label="Accounting period"
              required
              error={errors.accountingPeriod?.message}
              hint="Month the expense belongs to in the P&L, regardless of when it is paid"
            >
              <Controller
                control={control}
                name="accountingPeriod"
                render={({ field }) => (
                  <DatePicker
                    picker="month"
                    value={field.value ? dayjs(`${field.value}-01`) : null}
                    onChange={(d) => field.onChange(d ? d.format("YYYY-MM") : "")}
                    format="MMM YYYY"
                    className="w-full"
                  />
                )}
              />
            </Field>
            <Field label="Vendor" required error={errors.vendor?.message}>
              <Controller
                control={control}
                name="vendor"
                render={({ field }) => <Input {...field} placeholder="e.g. Dell India, WeWork" status={errors.vendor ? "error" : undefined} />}
              />
            </Field>
            <Field label="Description" required error={errors.description?.message} className="sm:col-span-2">
              <Controller
                control={control}
                name="description"
                render={({ field }) => (
                  <Input.TextArea {...field} rows={2} placeholder="What was this expense for?" status={errors.description ? "error" : undefined} />
                )}
              />
            </Field>
            <Field
              label="Category"
              required
              error={errors.category?.message}
              hint={!categoriesLoading && categories.length === 0 ? "Add a category first under Categories & Cost Centers" : undefined}
            >
              <Controller
                control={control}
                name="category"
                render={({ field }) => (
                  <Select
                    value={field.value || undefined}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    placeholder="Select category"
                    loading={categoriesLoading}
                    showSearch
                    optionFilterProp="label"
                    status={errors.category ? "error" : undefined}
                    options={categories.map((c) => ({ value: c._id, label: c.name }))}
                    className="w-full"
                  />
                )}
              />
            </Field>
            <Field label="Cost center">
              <Controller
                control={control}
                name="costCenter"
                render={({ field }) => (
                  <Select
                    value={field.value || undefined}
                    onChange={(v) => {
                      field.onChange(v ?? "");
                      const cc = costCenters.find((c) => c._id === v);
                      if (cc?.location && !values.officeLocation) setValue("officeLocation", cc.location);
                    }}
                    placeholder="Select cost center"
                    allowClear
                    options={costCenters.map((c) => ({ value: c._id, label: c.name }))}
                    className="w-full"
                  />
                )}
              />
            </Field>
            <Field label="Office location" className="sm:col-span-2">
              <Controller
                control={control}
                name="officeLocation"
                render={({ field }) => <Input {...field} placeholder="e.g. Surat HQ, Noida branch" />}
              />
            </Field>
          </div>
        )}

        {/* ── 02 Invoice & GST ── */}
        {step === 1 && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-4">
              <Field label="Vendor invoice number" error={errors.invoiceNumber?.message}>
                <Controller control={control} name="invoiceNumber" render={({ field }) => <Input {...field} placeholder="e.g. INV/24-25/1043" />} />
              </Field>
              <Field label="Invoice date">
                <Controller
                  control={control}
                  name="invoiceDate"
                  render={({ field }) => (
                    <DatePicker
                      value={field.value ? dayjs(field.value) : null}
                      onChange={(d) => field.onChange(d ? d.format("YYYY-MM-DD") : "")}
                      format="DD MMM YYYY"
                      className="w-full"
                    />
                  )}
                />
              </Field>
              <Field label="Vendor GSTIN" error={errors.vendorGstin?.message}>
                <Controller
                  control={control}
                  name="vendorGstin"
                  render={({ field }) => (
                    <Input
                      {...field}
                      onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                      maxLength={15}
                      placeholder="22AAAAA0000A1Z5"
                      status={errors.vendorGstin ? "error" : undefined}
                    />
                  )}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-4">
              <Field label="Amount entered is" className="sm:col-span-3">
                <Controller
                  control={control}
                  name="gstInclusive"
                  render={({ field }) => (
                    <Radio.Group value={field.value} onChange={(e) => field.onChange(e.target.value)} optionType="button" buttonStyle="solid">
                      <Radio.Button value={false}>Before GST (exclusive)</Radio.Button>
                      <Radio.Button value={true}>Including GST (inclusive)</Radio.Button>
                    </Radio.Group>
                  )}
                />
              </Field>
              <Field label={values.gstInclusive ? "Amount incl. GST" : "Taxable amount"} required error={errors.amount?.message}>
                <Controller
                  control={control}
                  name="amount"
                  render={({ field }) => (
                    <InputNumber
                      value={field.value}
                      onChange={(v) => field.onChange(v ?? undefined)}
                      onBlur={field.onBlur}
                      min={0}
                      precision={2}
                      prefix="₹"
                      placeholder="0.00"
                      status={errors.amount ? "error" : undefined}
                      className="w-full"
                    />
                  )}
                />
              </Field>
              <Field label="GST rate">
                <Controller
                  control={control}
                  name="gstPercent"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onChange={field.onChange}
                      options={GST_RATES.map((r) => ({ value: r, label: r === 0 ? "No GST (0%)" : `${r}%` }))}
                      className="w-full"
                    />
                  )}
                />
              </Field>
              <Field label="Supply type" hint="Same state as SearchCraft → CGST + SGST; other state → IGST">
                <Controller
                  control={control}
                  name="gstType"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onChange={field.onChange}
                      options={[
                        { value: "intra", label: "Intra-state (CGST + SGST)" },
                        { value: "inter", label: "Inter-state (IGST)" },
                      ]}
                      className="w-full"
                    />
                  )}
                />
              </Field>
              <Field label="Other charges" hint="Freight, packing, etc.">
                <Controller
                  control={control}
                  name="otherCharges"
                  render={({ field }) => (
                    <InputNumber value={field.value} onChange={(v) => field.onChange(v ?? 0)} min={0} precision={2} prefix="₹" className="w-full" />
                  )}
                />
              </Field>
              <Field label="Discount" error={errors.discount?.message}>
                <Controller
                  control={control}
                  name="discount"
                  render={({ field }) => (
                    <InputNumber value={field.value} onChange={(v) => field.onChange(v ?? 0)} min={0} precision={2} prefix="₹" className="w-full" />
                  )}
                />
              </Field>
            </div>

            <div className="rounded-lg border border-border-light bg-background p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <Metric label="Taxable" value={calc.taxable} />
              {values.gstType === "intra" ? (
                <>
                  <Metric label={`CGST ${values.gstPercent / 2}%`} value={calc.cgst} />
                  <Metric label={`SGST ${values.gstPercent / 2}%`} value={calc.sgst} />
                </>
              ) : (
                <Metric label={`IGST ${values.gstPercent}%`} value={calc.igst} />
              )}
              <Metric label="Invoice total" value={calc.totalAmount} strong />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-lg border border-border-light p-3 space-y-2">
                <Controller
                  control={control}
                  name="itcEligible"
                  render={({ field }) => (
                    <label className="flex items-center justify-between gap-3 text-sm font-medium">
                      Input tax credit (ITC) eligible
                      <Switch checked={field.value} onChange={field.onChange} disabled={calc.gstAmount === 0} />
                    </label>
                  )}
                />
                <p className="text-xs text-muted">
                  When eligible, the GST ({formatCurrency(calc.gstAmount)}) is recoverable and is not booked as a cost. Blocked credits
                  (food, staff gifts, personal use) should stay off.
                </p>
              </div>
              <div className="rounded-lg border border-border-light p-3 space-y-3">
                <Controller
                  control={control}
                  name="tdsApplicable"
                  render={({ field }) => (
                    <label className="flex items-center justify-between gap-3 text-sm font-medium">
                      TDS applicable
                      <Switch checked={field.value} onChange={field.onChange} />
                    </label>
                  )}
                />
                {values.tdsApplicable && (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Section" required error={errors.tdsSection?.message}>
                      <Controller
                        control={control}
                        name="tdsSection"
                        render={({ field }) => (
                          <Select
                            value={field.value || undefined}
                            onChange={(v) => {
                              field.onChange(v);
                              const sec = TDS_SECTIONS.find((s) => s.value === v);
                              if (sec) setValue("tdsPercent", sec.rate);
                            }}
                            placeholder="Select"
                            options={TDS_SECTIONS.map((s) => ({ value: s.value, label: s.label }))}
                            popupMatchSelectWidth={false}
                            className="w-full"
                          />
                        )}
                      />
                    </Field>
                    <Field label="Rate" hint={`TDS: ${formatCurrency(calc.tdsAmount)}`}>
                      <Controller
                        control={control}
                        name="tdsPercent"
                        render={({ field }) => (
                          <InputNumber value={field.value} onChange={(v) => field.onChange(v ?? 0)} min={0} max={30} step={0.1} suffix="%" className="w-full" />
                        )}
                      />
                    </Field>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── 03 Accounting classification ── */}
        {step === 2 && (
          <div className="space-y-4">
            <Controller
              control={control}
              name="accountingType"
              render={({ field }) => (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {ACCOUNTING_TYPES.map((t) => {
                    const active = field.value === t.value;
                    return (
                      <button
                        type="button"
                        key={t.value}
                        onClick={() => field.onChange(t.value)}
                        className={`text-left rounded-xl border p-3 transition-all ${active ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border-light hover:border-primary/50"}`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`w-3.5 h-3.5 rounded-full border-2 ${active ? "border-primary bg-primary" : "border-border"}`} />
                          <span className="text-sm font-semibold text-foreground">{t.label}</span>
                        </div>
                        <p className="text-xs text-muted mt-1 ml-5.5">{t.hint}</p>
                      </button>
                    );
                  })}
                </div>
              )}
            />
            <Alert
              type="info"
              showIcon
              message="Why this matters"
              description="Only operating expenses reduce this month's profit. Laptops, deposits and prepaid bills sit on the balance sheet, so classifying them as expenses would understate SearchCraft's net profit."
            />
          </div>
        )}

        {/* ── 04 Payment information ── */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="rounded-lg border border-border-light bg-background p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <Metric label="Invoice total" value={calc.totalAmount} />
              <Metric label="Less TDS" value={calc.tdsAmount} />
              <Metric label="Paid" value={calc.paidAmount} tone="text-green-600" />
              <Metric label="Unpaid" value={calc.unpaidAmount} tone="text-red-500" strong />
            </div>

            {(errors.payments?.message || errors.payments?.root?.message) && (
              <Alert type="error" showIcon message={errors.payments?.message ?? errors.payments?.root?.message} />
            )}

            {payments.fields.length === 0 && (
              <p className="text-sm text-muted">No payment yet. The bill will be recorded as unpaid (a vendor payable).</p>
            )}

            {payments.fields.map((f, i) => (
              <div key={f.id} className="rounded-lg border border-border-light p-3 grid grid-cols-1 sm:grid-cols-6 gap-3 items-start">
                <Field label="Amount" required error={errors.payments?.[i]?.amount?.message}>
                  <Controller
                    control={control}
                    name={`payments.${i}.amount`}
                    render={({ field }) => (
                      <InputNumber value={field.value} onChange={(v) => field.onChange(v ?? undefined)} min={0} precision={2} prefix="₹" className="w-full" />
                    )}
                  />
                </Field>
                <Field label="Mode" required error={errors.payments?.[i]?.mode?.message}>
                  <Controller
                    control={control}
                    name={`payments.${i}.mode`}
                    render={({ field }) => (
                      <Select value={field.value} onChange={field.onChange} options={PAYMENT_MODES.map((m) => ({ value: m.value, label: m.label }))} className="w-full" />
                    )}
                  />
                </Field>
                <Field label="Date" required error={errors.payments?.[i]?.date?.message}>
                  <Controller
                    control={control}
                    name={`payments.${i}.date`}
                    render={({ field }) => (
                      <DatePicker
                        value={field.value ? dayjs(field.value) : null}
                        onChange={(d) => field.onChange(d ? d.format("YYYY-MM-DD") : "")}
                        format="DD MMM YY"
                        className="w-full"
                      />
                    )}
                  />
                </Field>
                <Field label="Source account">
                  <Controller control={control} name={`payments.${i}.sourceAccount`} render={({ field }) => <Input {...field} placeholder="HDFC / Petty cash" />} />
                </Field>
                <Field label="UTR / ref">
                  <Controller control={control} name={`payments.${i}.utr`} render={({ field }) => <Input {...field} />} />
                </Field>
                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 sm:pt-6">
                  <Controller
                    control={control}
                    name={`payments.${i}.reconciled`}
                    render={({ field }) => (
                      <Checkbox checked={field.value} onChange={(e) => field.onChange(e.target.checked)}>
                        <span className="text-xs">Reconciled</span>
                      </Checkbox>
                    )}
                  />
                  <button type="button" onClick={() => payments.remove(i)} className="p-1 text-muted hover:text-red-500" aria-label="Remove payment">
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}

            <div className="flex flex-wrap gap-2">
              <Button
                icon={<Plus size={14} />}
                onClick={() =>
                  payments.append({ amount: undefined as unknown as number, mode: "online", sourceAccount: "", date: dayjs().format("YYYY-MM-DD"), utr: "", reconciled: false })
                }
              >
                Add payment
              </Button>
              {calc.unpaidAmount > 0 && (
                <Button
                  onClick={() =>
                    payments.append({ amount: calc.unpaidAmount, mode: "online", sourceAccount: "", date: dayjs().format("YYYY-MM-DD"), utr: "", reconciled: false })
                  }
                >
                  Mark fully paid ({formatCurrency(calc.unpaidAmount)})
                </Button>
              )}
            </div>
          </div>
        )}

        {/* ── 05 Documents & approval ── */}
        {step === 4 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-5">
            <Field label="Bill / invoice" hint={`One photo (JPG, PNG, WebP) or PDF, up to ${MAX_ATTACHMENT_MB} MB`} className="sm:col-span-2">
              {billFile ? (
                <PendingFileChip file={billFile} onRemove={() => setBillFile(null)} />
              ) : savedBill && expense ? (
                <div className="flex items-center gap-2">
                  <AttachmentLink path={expensesApi.attachmentPath(expense._id)} attachment={savedBill} />
                  <button type="button" onClick={() => setSavedBill(null)} className="p-0.5 text-muted hover:text-foreground" aria-label="Remove bill">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <Upload.Dragger
                  accept={ATTACHMENT_TYPES.join(",")}
                  maxCount={1}
                  showUploadList={false}
                  beforeUpload={(f) => {
                    pickFiles([f], ([ok]) => {
                      setBillFile(ok);
                      setSavedBill(null);
                    });
                    return Upload.LIST_IGNORE;
                  }}
                  className="block"
                >
                  <div className="flex items-center justify-center gap-2 py-1 text-sm text-muted">
                    <Paperclip size={15} /> Click or drag the bill here
                  </div>
                </Upload.Dragger>
              )}
            </Field>

            <Field
              label="Supporting documents"
              hint={`Quotes, delivery notes, agreements. Up to ${MAX_DOCUMENTS} new files per save.`}
              className="sm:col-span-2"
            >
              <div className="space-y-2">
                {expense &&
                  savedDocs.map((d) => (
                    <div key={d._id} className="flex items-center gap-2">
                      <AttachmentLink path={expensesApi.documentPath(expense._id, d._id)} attachment={d} />
                      <button
                        type="button"
                        onClick={() => setSavedDocs((docs) => docs.filter((x) => x._id !== d._id))}
                        className="p-0.5 text-muted hover:text-foreground"
                        aria-label="Remove document"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                {newDocs.map((f, i) => (
                  <PendingFileChip key={`${f.name}-${i}`} file={f} onRemove={() => setNewDocs((docs) => docs.filter((_, j) => j !== i))} />
                ))}
                {newDocs.length < MAX_DOCUMENTS && (
                  <Upload
                    accept={ATTACHMENT_TYPES.join(",")}
                    multiple
                    showUploadList={false}
                    beforeUpload={(f, list) => {
                      // antd calls this once per file; handle the whole batch on the first one
                      if (f === list[0]) {
                        pickFiles(list, (ok) => setNewDocs((docs) => [...docs, ...ok].slice(0, MAX_DOCUMENTS)));
                      }
                      return Upload.LIST_IGNORE;
                    }}
                  >
                    <Button icon={<Paperclip size={14} />}>Add documents</Button>
                  </Upload>
                )}
              </div>
            </Field>

            <Field label="Prepared by">
              <Input value={expense?.createdBy?.name || expense?.createdBy?.email || user?.name || user?.email || ""} disabled />
            </Field>
            <Field label="Approved by" hint="Filled in automatically when an approver approves it">
              <Input value={expense?.approvedBy || "Pending"} disabled />
            </Field>

            <Field label="Comments / remark" error={errors.remark?.message} className="sm:col-span-2">
              <Controller
                control={control}
                name="remark"
                render={({ field }) => <Input.TextArea {...field} rows={3} placeholder="Anything the approver should know" />}
              />
            </Field>
          </div>
        )}

        {/* ── 06 Review & save ── */}
        {step === 5 && (
          <div className="space-y-5">
            <div className="rounded-lg border border-border-light p-3 space-y-1.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-primary mb-2">Checks</h4>
              {dupLoading ? (
                <div className="text-xs text-muted flex items-center gap-2">
                  <Spin size="small" /> Checking for duplicates…
                </div>
              ) : (
                checks.map((c) => (
                  <div key={c.text} className={`flex items-center gap-2 text-sm ${c.ok ? "text-green-600" : "text-amber-600"}`}>
                    {c.ok ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                    {c.text}
                  </div>
                ))
              )}
              {(dupData?.duplicates ?? []).map((d) => (
                <div key={d._id} className="ml-6 text-xs text-muted">
                  {d.expenseId} · {d.vendor} · Inv {d.invoiceNumber || "—"} · {formatCurrency(d.totalAmount)} · {dayjs(d.date).format("DD MMM YYYY")}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <ReviewBlock title="Expense" onEdit={() => setStep(0)}>
                <ReviewRow label="Vendor">{values.vendor}</ReviewRow>
                <ReviewRow label="Description">{values.description}</ReviewRow>
                <ReviewRow label="Date / period">
                  {values.date && dayjs(values.date).format("DD MMM YYYY")} · {values.accountingPeriod && dayjs(`${values.accountingPeriod}-01`).format("MMM YYYY")}
                </ReviewRow>
                <ReviewRow label="Category">{categoryName}</ReviewRow>
                <ReviewRow label="Cost center">{[costCenterName, values.officeLocation].filter(Boolean).join(" · ")}</ReviewRow>
                <ReviewRow label="Classification">{ACCOUNTING_TYPE_LABEL[values.accountingType]}</ReviewRow>
              </ReviewBlock>

              <ReviewBlock title="Invoice & tax" onEdit={() => setStep(1)}>
                <ReviewRow label="Invoice">{[values.invoiceNumber, values.invoiceDate && dayjs(values.invoiceDate).format("DD MMM YYYY")].filter(Boolean).join(" · ")}</ReviewRow>
                <ReviewRow label="GSTIN">{values.vendorGstin}</ReviewRow>
                <ReviewRow label="Taxable">{formatCurrency(calc.taxable)}</ReviewRow>
                <ReviewRow label={`GST ${values.gstPercent}%`}>{formatCurrency(calc.gstAmount)}</ReviewRow>
                <ReviewRow label="Invoice total">
                  <span className="font-semibold">{formatCurrency(calc.totalAmount)}</span>
                </ReviewRow>
                <ReviewRow label="TDS">{values.tdsApplicable ? `${values.tdsSection} · ${formatCurrency(calc.tdsAmount)}` : "Not applicable"}</ReviewRow>
                <ReviewRow label="Payment">
                  {formatCurrency(calc.paidAmount)} paid · {formatCurrency(calc.unpaidAmount)} due
                </ReviewRow>
              </ReviewBlock>
            </div>

            <div className="rounded-lg border border-border-light overflow-hidden">
              <div className="px-3 py-2 bg-surface-muted/60 text-xs font-bold uppercase tracking-wider text-primary">
                Accounting preview (posted on approval)
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted">
                    <th className="text-left font-medium px-3 py-1.5">Account</th>
                    <th className="text-right font-medium px-3 py-1.5 w-32">Debit</th>
                    <th className="text-right font-medium px-3 py-1.5 w-32">Credit</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  <JournalRow
                    account={values.accountingType === "operating_expense" ? `${categoryName || "Office"} expense` : ACCOUNT_HEAD[values.accountingType]}
                    debit={calc.bookedAmount}
                  />
                  {calc.eligibleItc > 0 && <JournalRow account="Input GST (ITC)" debit={calc.eligibleItc} />}
                  <JournalRow account={`Vendor payable · ${values.vendor || "vendor"}`} credit={calc.payable} />
                  {calc.tdsAmount > 0 && <JournalRow account={`TDS payable (${values.tdsSection})`} credit={calc.tdsAmount} />}
                  {calc.paidAmount > 0 && (
                    <>
                      <JournalRow account={`Vendor payable · ${values.vendor || "vendor"}`} debit={calc.paidAmount} muted />
                      <JournalRow account="Bank / Cash" credit={calc.paidAmount} muted />
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ── Footer ── */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button onClick={() => setStep((s) => Math.max(s - 1, 0))} disabled={step === 0}>
          Previous
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => onSave(false)} loading={save.isPending && !save.variables?.submit}>
            Save draft
          </Button>
          {step < STEPS.length - 1 ? (
            <Button type="primary" onClick={next}>
              Next
            </Button>
          ) : (
            <Button type="primary" onClick={() => onSave(true)} loading={save.isPending && !!save.variables?.submit}>
              Submit for approval
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value, strong, tone }: { label: string; value: number; strong?: boolean; tone?: string }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <div className={`tabular-nums ${strong ? "font-bold" : "font-medium"} ${tone ?? "text-foreground"}`}>{formatCurrency(value)}</div>
    </div>
  );
}

function ReviewBlock({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-border-light p-3">
      <div className="flex items-center justify-between mb-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-primary">{title}</h4>
        <button type="button" onClick={onEdit} className="text-xs text-primary hover:underline">
          Edit
        </button>
      </div>
      {children}
    </div>
  );
}

function ReviewRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-0.5 text-sm">
      <span className="text-muted shrink-0">{label}</span>
      <span className="text-foreground text-right min-w-0 break-words">{children || "—"}</span>
    </div>
  );
}

function JournalRow({ account, debit, credit, muted }: { account: string; debit?: number; credit?: number; muted?: boolean }) {
  return (
    <tr className={`border-t border-border-light ${muted ? "text-muted" : ""}`}>
      <td className={`px-3 py-1.5 ${credit ? "pl-8" : ""}`}>{account}</td>
      <td className="px-3 py-1.5 text-right">{debit ? formatCurrency(debit) : ""}</td>
      <td className="px-3 py-1.5 text-right">{credit ? formatCurrency(credit) : ""}</td>
    </tr>
  );
}
