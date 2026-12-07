import { useEffect, useState } from "react";
import { Input, Modal, message } from "antd";
import { formatCurrency } from "@/lib/utils";
import { useExpenseWorkflow } from "../queries";
import type { Expense, WorkflowAction } from "../types";

const COPY: Record<WorkflowAction, { title: string; ok: string; note: string; commentLabel: string; danger?: boolean }> = {
  submit: {
    title: "Submit for approval",
    ok: "Submit",
    note: "The expense goes to an approver and can't be posted until they approve it.",
    commentLabel: "Note for the approver (optional)",
  },
  approve: {
    title: "Approve and post",
    ok: "Approve & post",
    note: "Approving posts the expense to the books. It then counts in the dashboard totals and is locked for editing.",
    commentLabel: "Comment (optional)",
  },
  reject: {
    title: "Reject expense",
    ok: "Reject",
    note: "The preparer can correct it and submit again.",
    commentLabel: "Reason for rejecting",
    danger: true,
  },
  reopen: {
    title: "Reopen as draft",
    ok: "Reopen",
    note: "The expense leaves the books and goes back to draft so it can be corrected. It needs approval again afterwards.",
    commentLabel: "Why is it being reopened? (optional)",
    danger: true,
  },
};

export default function WorkflowModal({
  expense,
  action,
  onClose,
}: {
  expense: Expense | null;
  action: WorkflowAction | null;
  onClose: () => void;
}) {
  const workflow = useExpenseWorkflow();
  const [comment, setComment] = useState("");

  useEffect(() => setComment(""), [expense, action]);

  if (!expense || !action) return null;
  const copy = COPY[action];
  const needsComment = action === "reject";

  const submit = () =>
    workflow.mutate(
      { id: expense._id, action, comment: comment.trim() || undefined },
      {
        onSuccess: (res) => {
          message.success(res.message);
          onClose();
        },
      },
    );

  return (
    <Modal
      open
      title={`${copy.title} · ${expense.expenseId}`}
      onCancel={onClose}
      onOk={submit}
      okText={copy.ok}
      okButtonProps={{ danger: copy.danger, disabled: needsComment && !comment.trim() }}
      confirmLoading={workflow.isPending}
      width={460}
    >
      <div className="space-y-3 pt-1">
        <div className="rounded-lg border border-border-light bg-background px-3 py-2 text-sm">
          <div className="font-medium text-foreground">{expense.vendor}</div>
          <div className="text-xs text-muted">
            {expense.description} · {formatCurrency(expense.totalAmount)}
          </div>
        </div>
        <p className="text-xs text-muted">{copy.note}</p>
        <div>
          <label className="text-xs font-medium text-muted block mb-1.5">
            {copy.commentLabel} {needsComment && <span className="text-error">*</span>}
          </label>
          <Input.TextArea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
        </div>
      </div>
    </Modal>
  );
}
