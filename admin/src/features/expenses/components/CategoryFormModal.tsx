import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Input, Modal, message } from "antd";
import { useSaveExpenseCategory } from "../queries";
import { CATEGORY_DEFAULTS, categorySchema, type CategoryFormValues } from "../schemas";
import type { ExpenseCategory } from "../types";
import Field from "./Field";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Category being edited; null adds a new one */
  category: ExpenseCategory | null;
}

export default function CategoryFormModal({ open, onClose, category }: Props) {
  const save = useSaveExpenseCategory();
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CategoryFormValues>({ resolver: zodResolver(categorySchema), defaultValues: CATEGORY_DEFAULTS });

  useEffect(() => {
    if (open) reset(category ? { name: category.name, description: category.description } : CATEGORY_DEFAULTS);
  }, [open, category, reset]);

  const onSubmit = handleSubmit((values) => {
    save.mutate(
      { id: category?._id, ...values },
      {
        onSuccess: () => {
          message.success(category ? "Category updated" : "Category added");
          onClose();
        },
      },
    );
  });

  return (
    <Modal
      title={category ? "Edit category" : "Add category"}
      open={open}
      onCancel={onClose}
      onOk={onSubmit}
      okText={category ? "Save changes" : "Add category"}
      confirmLoading={save.isPending}
      width={440}
      destroyOnClose
    >
      <form onSubmit={onSubmit} className="space-y-4 pt-2">
        <Field label="Name" required error={errors.name?.message}>
          <Controller
            control={control}
            name="name"
            render={({ field }) => (
              <Input {...field} autoFocus placeholder="e.g. Office rent" status={errors.name ? "error" : undefined} />
            )}
          />
        </Field>
        <Field label="Description" error={errors.description?.message}>
          <Controller
            control={control}
            name="description"
            render={({ field }) => <Input.TextArea {...field} rows={2} placeholder="Optional" />}
          />
        </Field>
        {/* Lets Enter submit the form */}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
