import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Checkbox, DatePicker, Input, InputNumber, Modal, Select, message } from "antd";
import dayjs from "dayjs";
import { formatCurrency } from "@/lib/utils";
import { useAddExpensePayment } from "../queries";
import { PAYMENT_MODES, recordPaymentSchema, type RecordPaymentValues } from "../schemas";
import type { Expense } from "../types";
import Field from "./Field";

export default function RecordPaymentModal({ expense, onClose }: { expense: Expense | null; onClose: () => void }) {
  const addPayment = useAddExpensePayment();
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<RecordPaymentValues>({ resolver: zodResolver(recordPaymentSchema) });

  useEffect(() => {
    if (expense) {
      reset({
        amount: expense.unpaidAmount,
        mode: "online",
        sourceAccount: "",
        date: dayjs().format("YYYY-MM-DD"),
        utr: "",
        reconciled: false,
      });
    }
  }, [expense, reset]);

  if (!expense) return null;

  const onSubmit = handleSubmit((values) => {
    if (values.amount > expense.unpaidAmount + 0.01) {
      message.error(`Only ${formatCurrency(expense.unpaidAmount)} is unpaid on this bill`);
      return;
    }
    addPayment.mutate(
      { id: expense._id, ...values },
      {
        onSuccess: () => {
          message.success("Payment recorded");
          onClose();
        },
      },
    );
  });

  return (
    <Modal
      open
      title={`Record payment · ${expense.expenseId}`}
      onCancel={onClose}
      onOk={onSubmit}
      okText="Record payment"
      confirmLoading={addPayment.isPending}
      width={520}
    >
      <div className="rounded-lg border border-border-light bg-background px-3 py-2 mb-4 grid grid-cols-3 gap-2 text-xs">
        <div>
          <div className="text-muted">Invoice total</div>
          <div className="font-semibold tabular-nums">{formatCurrency(expense.totalAmount)}</div>
        </div>
        <div>
          <div className="text-muted">Paid so far</div>
          <div className="font-semibold tabular-nums text-green-600">{formatCurrency(expense.paidAmount)}</div>
        </div>
        <div>
          <div className="text-muted">Unpaid</div>
          <div className="font-semibold tabular-nums text-red-500">{formatCurrency(expense.unpaidAmount)}</div>
        </div>
      </div>

      <form onSubmit={onSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4">
        <Field label="Amount" required error={errors.amount?.message}>
          <Controller
            control={control}
            name="amount"
            render={({ field }) => (
              <InputNumber
                value={field.value}
                onChange={(v) => field.onChange(v ?? undefined)}
                min={0}
                precision={2}
                prefix="₹"
                className="w-full"
              />
            )}
          />
        </Field>
        <Field label="Mode" required error={errors.mode?.message}>
          <Controller
            control={control}
            name="mode"
            render={({ field }) => (
              <Select
                value={field.value}
                onChange={field.onChange}
                options={PAYMENT_MODES.map((m) => ({ value: m.value, label: m.label }))}
                className="w-full"
              />
            )}
          />
        </Field>
        <Field label="Payment date" required error={errors.date?.message}>
          <Controller
            control={control}
            name="date"
            render={({ field }) => (
              <DatePicker
                value={field.value ? dayjs(field.value) : null}
                onChange={(d) => field.onChange(d ? d.format("YYYY-MM-DD") : "")}
                disabledDate={(d) => d.isAfter(dayjs(), "day")}
                format="DD MMM YYYY"
                className="w-full"
              />
            )}
          />
        </Field>
        <Field label="Source bank / cash account">
          <Controller
            control={control}
            name="sourceAccount"
            render={({ field }) => <Input {...field} placeholder="e.g. HDFC current a/c, Petty cash" />}
          />
        </Field>
        <Field label="UTR / reference" className="sm:col-span-2">
          <Controller control={control} name="utr" render={({ field }) => <Input {...field} placeholder="Optional" />} />
        </Field>
        <Controller
          control={control}
          name="reconciled"
          render={({ field }) => (
            <Checkbox checked={field.value} onChange={(e) => field.onChange(e.target.checked)} className="sm:col-span-2">
              Already matched with the bank statement / cash book
            </Checkbox>
          )}
        />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
