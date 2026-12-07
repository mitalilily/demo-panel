import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Input, Modal, Switch, message } from "antd";
import { useSaveCostCenter } from "../queries";
import { COST_CENTER_DEFAULTS, costCenterSchema, type CostCenterFormValues } from "../schemas";
import type { CostCenter } from "../types";
import Field from "./Field";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Cost center being edited; null adds a new one */
  costCenter: CostCenter | null;
}

export default function CostCenterFormModal({ open, onClose, costCenter }: Props) {
  const save = useSaveCostCenter();
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CostCenterFormValues>({ resolver: zodResolver(costCenterSchema), defaultValues: COST_CENTER_DEFAULTS });

  useEffect(() => {
    if (!open) return;
    reset(
      costCenter
        ? { name: costCenter.name, location: costCenter.location, description: costCenter.description, isActive: costCenter.isActive }
        : COST_CENTER_DEFAULTS,
    );
  }, [open, costCenter, reset]);

  const onSubmit = handleSubmit((values) => {
    save.mutate(
      { id: costCenter?._id, ...values },
      {
        onSuccess: () => {
          message.success(costCenter ? "Cost center updated" : "Cost center added");
          onClose();
        },
      },
    );
  });

  return (
    <Modal
      title={costCenter ? "Edit cost center" : "Add cost center"}
      open={open}
      onCancel={onClose}
      onOk={onSubmit}
      okText={costCenter ? "Save changes" : "Add cost center"}
      confirmLoading={save.isPending}
      width={440}
      destroyOnClose
    >
      <form onSubmit={onSubmit} className="space-y-4 pt-2">
        <Field label="Name" required error={errors.name?.message}>
          <Controller
            control={control}
            name="name"
            render={({ field }) => <Input {...field} autoFocus placeholder="e.g. Surat" status={errors.name ? "error" : undefined} />}
          />
        </Field>
        <Field label="Location" error={errors.location?.message} hint="Filled into new expenses for this cost center">
          <Controller control={control} name="location" render={({ field }) => <Input {...field} placeholder="e.g. Surat, Gujarat" />} />
        </Field>
        <Field label="Description" error={errors.description?.message}>
          <Controller
            control={control}
            name="description"
            render={({ field }) => <Input.TextArea {...field} rows={2} placeholder="Optional" />}
          />
        </Field>
        <Controller
          control={control}
          name="isActive"
          render={({ field }) => (
            <label className="flex items-center justify-between text-sm">
              Active (can be picked on new expenses)
              <Switch checked={field.value} onChange={field.onChange} />
            </label>
          )}
        />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
