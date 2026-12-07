import type { ReactNode } from "react";
import { Drawer, Popconfirm, Spin, Switch, Tag, message } from "antd";
import { Trash2 } from "lucide-react";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { formatCurrency, formatDate } from "@/lib/utils";
import { expensesApi } from "../api";
import dayjs from "dayjs";
import { useExpense, useExpenseHistory, useReconcileExpensePayment, useRemoveExpensePayment } from "../queries";
import { ACCOUNTING_TYPE_LABEL, auditActionLabel } from "../schemas";
import AttachmentLink from "../../../components/finance/FileLink";
import AuditDetails from "./AuditDetails";
import { PaymentTag, StatusTag } from "./StatusTags";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h4 className="text-xs font-bold uppercase tracking-wider text-primary">{title}</h4>
      <div className="rounded-lg border border-border-light bg-background-elevated p-3">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1 text-sm">
      <span className="text-muted shrink-0">{label}</span>
      <span className="text-foreground text-right min-w-0 break-words">{children || "—"}</span>
    </div>
  );
}

export default function ExpenseDetailDrawer({ expenseId, onClose }: { expenseId: string | null; onClose: () => void }) {
  const canManage = useCan(PERMISSIONS.EXPENSE_MANAGE);
  const { data, isLoading } = useExpense(expenseId ?? undefined);
  const { data: historyData } = useExpenseHistory(expenseId ?? undefined);
  const reconcile = useReconcileExpensePayment();
  const removePayment = useRemoveExpensePayment();
  const e = data?.expense;

  return (
    <Drawer open={!!expenseId} onClose={onClose} width={560} title={e ? `${e.expenseId}` : "Expense"} destroyOnClose>
      {isLoading || !e ? (
        <div className="py-16 flex justify-center">
          <Spin />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusTag status={e.status} />
            <PaymentTag status={e.paymentStatus} />
            <Tag>{ACCOUNTING_TYPE_LABEL[e.accountingType]}</Tag>
          </div>

          {e.status === "rejected" && e.approvalComment && (
            <div className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-600">
              Rejected: {e.approvalComment}
            </div>
          )}

          <Section title="Basic information">
            <Row label="Vendor">{e.vendor}</Row>
            <Row label="Description">{e.description}</Row>
            <Row label="Expense date">{formatDate(e.date)}</Row>
            <Row label="Accounting period">{e.accountingPeriod}</Row>
            <Row label="Category">{e.category?.name}</Row>
            <Row label="Cost center">{e.costCenter?.name}</Row>
            <Row label="Office location">{e.officeLocation}</Row>
          </Section>

          <Section title="Invoice & GST">
            <Row label="Invoice no.">{e.invoiceNumber}</Row>
            <Row label="Invoice date">{e.invoiceDate ? formatDate(e.invoiceDate) : ""}</Row>
            <Row label="Vendor GSTIN">{e.vendorGstin}</Row>
            <Row label="Taxable amount">{formatCurrency(e.amount)}</Row>
            {e.gstType === "intra" ? (
              <>
                <Row label={`CGST (${e.gstPercent / 2}%)`}>{formatCurrency(e.cgst)}</Row>
                <Row label={`SGST (${e.gstPercent / 2}%)`}>{formatCurrency(e.sgst)}</Row>
              </>
            ) : (
              <Row label={`IGST (${e.gstPercent}%)`}>{formatCurrency(e.igst)}</Row>
            )}
            {e.otherCharges > 0 && <Row label="Other charges">{formatCurrency(e.otherCharges)}</Row>}
            {e.discount > 0 && <Row label="Discount">−{formatCurrency(e.discount)}</Row>}
            <Row label="Invoice total">
              <span className="font-semibold">{formatCurrency(e.totalAmount)}</span>
            </Row>
            <Row label="ITC">
              {e.itcEligible
                ? `Eligible · ${formatCurrency(e.gstAmount)} · ${e.itcVerified ? `verified by ${e.itcVerifiedBy || "—"}` : "not yet verified"}`
                : "Not claimed"}
            </Row>
            <Row label="TDS">
              {e.tdsApplicable ? `${e.tdsSection} @ ${e.tdsPercent}% · ${formatCurrency(e.tdsAmount)}` : "Not applicable"}
            </Row>
            <Row label="Booked to books">
              <span className="font-semibold">{formatCurrency(e.bookedAmount)}</span>
            </Row>
          </Section>

          <Section title="Payments">
            <div className="grid grid-cols-3 gap-2 text-xs mb-3">
              <div>
                <div className="text-muted">Payable</div>
                <div className="font-semibold tabular-nums">{formatCurrency(e.totalAmount - e.tdsAmount)}</div>
              </div>
              <div>
                <div className="text-muted">Paid</div>
                <div className="font-semibold tabular-nums text-green-600">{formatCurrency(e.paidAmount)}</div>
              </div>
              <div>
                <div className="text-muted">Unpaid</div>
                <div className="font-semibold tabular-nums text-red-500">{formatCurrency(e.unpaidAmount)}</div>
              </div>
            </div>
            {e.payments.length === 0 ? (
              <p className="text-xs text-muted">No payments recorded.</p>
            ) : (
              <div className="divide-y divide-border-light">
                {e.payments.map((p) => (
                  <div key={p._id} className="py-2 flex items-center gap-3 text-sm">
                    <div className="flex-1 min-w-0">
                      <div className="font-medium tabular-nums">
                        {formatCurrency(p.amount)}{" "}
                        <span className="text-xs text-muted font-normal">· {p.mode === "cash" ? "Cash" : "Bank"}</span>
                      </div>
                      <div className="text-xs text-muted truncate">
                        {formatDate(p.date)}
                        {p.sourceAccount && ` · ${p.sourceAccount}`}
                        {p.utr && ` · UTR ${p.utr}`}
                      </div>
                    </div>
                    <label className="flex items-center gap-1.5 text-xs text-muted shrink-0">
                      <Switch
                        size="small"
                        checked={p.reconciled}
                        disabled={!canManage}
                        loading={reconcile.isPending && reconcile.variables?.paymentId === p._id}
                        onChange={(checked) =>
                          reconcile.mutate(
                            { id: e._id, paymentId: p._id, reconciled: checked },
                            { onSuccess: (res) => message.success(res.message) },
                          )
                        }
                      />
                      Reconciled
                    </label>
                    {canManage && (
                      <Popconfirm
                        title="Remove this payment?"
                        onConfirm={() =>
                          removePayment.mutate(
                            { id: e._id, paymentId: p._id },
                            { onSuccess: () => message.success("Payment removed") },
                          )
                        }
                        okText="Remove"
                        okButtonProps={{ danger: true }}
                      >
                        <button className="p-1 text-muted hover:text-red-500" aria-label="Remove payment">
                          <Trash2 size={14} />
                        </button>
                      </Popconfirm>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Documents & approval">
            <Row label="Bill">
              {e.attachment ? <AttachmentLink path={expensesApi.attachmentPath(e._id)} attachment={e.attachment} /> : ""}
            </Row>
            {e.documents.map((d) => (
              <Row key={d._id} label="Supporting">
                <AttachmentLink path={expensesApi.documentPath(e._id, d._id)} attachment={d} />
              </Row>
            ))}
            <Row label="Prepared by">{e.createdBy?.name || e.createdBy?.email}</Row>
            <Row label="Submitted">{e.submittedAt ? formatDate(e.submittedAt) : ""}</Row>
            <Row label="Approved by">{e.approvedBy}</Row>
            <Row label="Approved on">{e.approvedAt ? formatDate(e.approvedAt) : ""}</Row>
            {e.status !== "rejected" && <Row label="Approver comment">{e.approvalComment}</Row>}
            <Row label="Remark">{e.remark}</Row>
          </Section>

          <Section title="History">
            {(historyData?.logs ?? []).length === 0 ? (
              <p className="text-xs text-muted">No recorded activity.</p>
            ) : (
              <ol className="relative border-l border-border-light ml-1.5 space-y-3">
                {historyData!.logs.map((log) => (
                  <li key={log._id} className="ml-4">
                    <span className="absolute -left-[5px] mt-1.5 w-2.5 h-2.5 rounded-full bg-[#c28e4e]" />
                    <div className="text-sm font-medium text-foreground">{auditActionLabel(log.action)}</div>
                    <div className="text-xs text-muted">
                      {log.actorName} · {dayjs(log.createdAt).format("DD MMM YYYY, hh:mm a")}
                    </div>
                    <AuditDetails log={log} />
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </div>
      )}
    </Drawer>
  );
}
