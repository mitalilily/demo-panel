import { useEffect, useMemo, useState } from "react";
import { Button, Form, Input, InputNumber, Modal, Select, Tag, message } from "antd";
import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  CreditCard,
  FileText,
  HandCoins,
  WalletCards,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import CollapsibleFilters from "@/components/common/CollapsibleFilters";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { formatCurrency } from "@/lib/utils";
import { useUsers } from "@/features/users/queries";
import { codRemittanceApi } from "@/features/cod-remittance/api";
import {
  useCreditStatements,
  useAssignedCreditSummaries,
  useGenerateCreditStatement,
  useSellerCreditSetting,
  useSettleCreditStatement,
  useUpdateSellerCreditSetting,
} from "./queries";
import type { CreditSettingPayload, CreditStatement, CreditStatementStatus } from "./types";
import type { CodRemittanceItem } from "@/features/cod-remittance/types";

const modes = [
  { label: "COD deduction", value: "cod" },
  { label: "Razorpay", value: "razorpay" },
  { label: "Manual/offline", value: "manual" },
];

const frequencies = [
  { label: "Monthly", value: "monthly" },
  { label: "Weekly", value: "weekly" },
  { label: "Manual", value: "manual" },
];

const statusColor: Record<string, string> = {
  open: "blue",
  partially_settled: "gold",
  settled: "green",
  overdue: "red",
};

function toDateInput(value?: string | null) {
  if (!value) return "";
  return new Date(value).toISOString().slice(0, 10);
}

export default function CreditBillingPage() {
  const [params, setParams] = useState({ page: 1, limit: 20 });
  const [sellerId, setSellerId] = useState("");
  const [settleTarget, setSettleTarget] = useState<CreditStatement | null>(null);
  const [settleMethod, setSettleMethod] = useState<"manual" | "cod">("manual");
  const [settleForm] = Form.useForm();
  const [creditForm] = Form.useForm<CreditSettingPayload>();
  const filters = useDeferredFilters(
    { search: "" as string, status: undefined as CreditStatementStatus | undefined },
    () => setParams((p) => ({ ...p, page: 1 })),
  );

  const users = useUsers({ limit: 100, isActive: "true" });
  const sellerSetting = useSellerCreditSetting(sellerId);
  const assignedSummaries = useAssignedCreditSummaries();
  const statements = useCreditStatements({
    ...params,
    search: filters.applied.search || undefined,
    status: filters.applied.status,
  });
  const pendingCod = useMemo(() => settleTarget?.userId || sellerId, [sellerId, settleTarget?.userId]);
  const generateStatement = useGenerateCreditStatement();
  const updateSeller = useUpdateSellerCreditSetting();
  const settle = useSettleCreditStatement();

  const [codRemittances, setCodRemittances] = useState<CodRemittanceItem[]>([]);

  const groupedCodRemittances = useMemo(() => {
    const merchantId = settleTarget?.user?.merchantId || "DP-MER-000000";
    const map = new Map<
      string,
      {
        date: string;
        merchantId: string;
        code: string;
        totalRemittable: number;
        totalCodAmount: number;
        orderCount: number;
        remittanceIds: string[];
      }
    >();

    for (const r of codRemittances) {
      if (r.status && r.status !== "pending") continue;
      const rawDate = r.collectedAt ? r.collectedAt.slice(0, 10) : new Date().toISOString().slice(0, 10);

      if (!map.has(rawDate)) {
        map.set(rawDate, {
          date: rawDate,
          merchantId,
          code: r.settlementId || "",
          totalRemittable: 0,
          totalCodAmount: 0,
          orderCount: 0,
          remittanceIds: [],
        });
      }
      const entry = map.get(rawDate)!;
      if (r.settlementId) {
        entry.code = r.settlementId;
      }
      entry.totalRemittable += r.remittableAmount || 0;
      entry.totalCodAmount += r.codAmount || r.remittableAmount || 0;
      entry.orderCount += 1;
      entry.remittanceIds.push(r._id);
    }

    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [codRemittances, settleTarget]);

  const selectedRemittanceKeys: string[] | undefined = Form.useWatch("remittanceId", settleForm);

  const selectedRemittances = useMemo(() => {
    if (!selectedRemittanceKeys || !Array.isArray(selectedRemittanceKeys)) return [];
    return groupedCodRemittances.filter(
      (g) => selectedRemittanceKeys.includes(g.code) || selectedRemittanceKeys.includes(g.date),
    );
  }, [selectedRemittanceKeys, groupedCodRemittances]);

  const selectedOrderCount = selectedRemittances.reduce((sum, g) => sum + g.orderCount, 0);
  const selectedCodSum = selectedRemittances.reduce((sum, g) => sum + g.totalCodAmount, 0);

  const watchedTotalCod = Form.useWatch("totalCod", settleForm);
  const watchedAmount = Form.useWatch("amount", settleForm);

  const totalCodVal = typeof watchedTotalCod === "number" ? watchedTotalCod : (selectedCodSum || 0);
  const availableBalanceVal = typeof watchedAmount === "number" ? watchedAmount : (settleTarget?.pendingBalance || 0);
  const remainingDiff = availableBalanceVal - totalCodVal;
  const isCodOverLimit = settleMethod === "cod" && totalCodVal > 0 && availableBalanceVal > 0 && totalCodVal > availableBalanceVal;

  useEffect(() => {
    if (settleMethod === "cod" && selectedRemittanceKeys && selectedRemittanceKeys.length > 0) {
      settleForm.setFieldsValue({ totalCod: Number(selectedCodSum.toFixed(2)) });
    } else if (!selectedRemittanceKeys || selectedRemittanceKeys.length === 0) {
      settleForm.setFieldsValue({ totalCod: undefined });
    }
  }, [selectedRemittanceKeys, selectedCodSum, settleForm, settleMethod]);

  useEffect(() => {
    if (!sellerSetting.data?.setting) {
      creditForm.setFieldsValue({
        creditLimit: 0,
        statementFrequency: "monthly",
        statementGenerationDay: 1,
        creditDueDate: "",
        settlementModes: ["cod", "razorpay", "manual"],
        usageAlertThresholdPercent: 80,
      });
      return;
    }
    const setting = sellerSetting.data.setting;
    creditForm.setFieldsValue({
      creditLimit: setting.creditLimit,
      statementFrequency: setting.statementFrequency,
      statementGenerationDay: setting.statementGenerationDay,
      creditDueDate: toDateInput(setting.creditDueDate),
      settlementModes: setting.settlementModes,
      usageAlertThresholdPercent: setting.usageAlertThresholdPercent,
    });
  }, [creditForm, sellerSetting.data?.setting]);

  useEffect(() => {
    if (!pendingCod || settleMethod !== "cod" || !settleTarget) return;
    codRemittanceApi
      .getUserRemittances(pendingCod, { status: "pending", limit: 10000 })
      .then((res) => {
        const onlyPending = (res.remittances || []).filter((r) => r.status === "pending");
        setCodRemittances(onlyPending);
      })
      .catch(() => setCodRemittances([]));
  }, [pendingCod, settleMethod, settleTarget]);

  const rows = statements.data?.statements ?? [];
  const stats = rows.reduce(
    (acc, s) => {
      acc.due += s.pendingBalance;
      if (s.status !== "settled") acc.open += 1;
      if (s.status === "overdue") acc.overdue += 1;
      return acc;
    },
    { due: 0, open: 0, overdue: 0 },
  );

  const assignedCreditRows = assignedSummaries.data?.sellers ?? [];

  const sellerOptions = useMemo(() => {
    const baseUsers = users.data?.users ?? [];
    const baseIds = new Set(baseUsers.map((u) => u.id));
    const extraFromSnapshot = assignedCreditRows
      .filter((row) => !baseIds.has(row.userId))
      .map((row) => ({
        id: row.userId,
        merchantId: row.merchantId,
        businessName: row.businessName,
        name: row.name,
        email: row.email,
      }));
    return [...baseUsers, ...extraFromSnapshot].map((u) => ({
      value: u.id,
      label: `${[u.merchantId, u.businessName || u.name || u.email || u.id].filter(Boolean).join(" - ")} (${u.email || "no email"})`,
    }));
  }, [users.data?.users, assignedCreditRows]);

  const columns: ResponsiveColumnsType<CreditStatement> = [
    {
      title: "Seller",
      key: "seller",
      render: (_, r) => (
        <div>
          <div className="text-sm font-medium text-foreground">{r.user?.businessName || r.user?.name || "Seller"}</div>
          <div className="text-xs text-muted">{r.user?.email || r.userId}</div>
          {r.user?.merchantId && (
            <div className="text-xs font-mono text-tertiary">{r.user.merchantId}</div>
          )}
        </div>
      ),
    },
    { title: "Statement", dataIndex: "statementNumber", key: "statementNumber" },
    { title: "Due", dataIndex: "amountDue", key: "amountDue", align: "right", render: (v) => formatCurrency(Number(v)) },
    { title: "Pending", dataIndex: "pendingBalance", key: "pendingBalance", align: "right", render: (v) => formatCurrency(Number(v)) },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      render: (v) => <Tag color={statusColor[v] ?? "default"}>{String(v).replace("_", " ")}</Tag>,
    },
    { title: "Due Date", dataIndex: "dueDate", key: "dueDate", render: (v) => new Date(String(v)).toLocaleDateString() },
    {
      title: "Actions",
      key: "actions",
      align: "right",
      render: (_, r) => (
        <div className="flex justify-end gap-2">
          <Button size="small" disabled={r.status === "settled"} onClick={() => openSettlement(r, "cod")}>
            Settle with COD
          </Button>
          <Button size="small" disabled={r.status === "settled"} onClick={() => openSettlement(r, "manual")}>
            Manual
          </Button>
        </div>
      ),
    },
  ];

  function openSettlement(statement: CreditStatement, method: "manual" | "cod") {
    setSettleTarget(statement);
    setSettleMethod(method);
    setCodRemittances([]);
    settleForm.setFieldsValue({
      amount: statement.pendingBalance,
      totalCod: undefined,
      remittanceId: undefined,
      utrNumber: undefined,
      notes: undefined,
    });
  }

  async function submitCreditAssignment(values: CreditSettingPayload) {
    if (!sellerId) {
      message.error("Select a seller first");
      return;
    }
    try {
      await updateSeller.mutateAsync({ userId: sellerId, payload: values });
      message.success("Seller credit limit assigned");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Could not assign credit");
    }
  }

  async function submitSettlement(values: any) {
    if (!settleTarget) return;
    try {
      if (settleMethod === "cod") {
        const selectedKeys: string[] = Array.isArray(values.remittanceId)
          ? values.remittanceId
          : [values.remittanceId].filter(Boolean);

        if (!selectedKeys.length) {
          message.error("Please select at least one COD remittance");
          return;
        }

        const selectedRemittanceIds: string[] = [];
        for (const key of selectedKeys) {
          const g = groupedCodRemittances.find((item) => item.code === key || item.date === key);
          if (g) {
            selectedRemittanceIds.push(...g.remittanceIds);
          }
        }

        if (!selectedRemittanceIds.length) {
          message.error("No valid remittance records found for the selected date");
          return;
        }

        if (totalCodVal > availableBalanceVal) {
          message.error("Total COD remittance cannot be more than Available balance");
          return;
        }

        const settleAmount = Number(values.totalCod || selectedCodSum);

        await settle.mutateAsync({
          statementId: settleTarget._id,
          method: "cod",
          payload: {
            remittanceId: selectedRemittanceIds[0],
            remittanceIds: selectedRemittanceIds,
            amount: settleAmount > 0 ? settleAmount : undefined,
            notes: values.notes,
          },
        });
      } else {
        await settle.mutateAsync({
          statementId: settleTarget._id,
          method: settleMethod,
          payload: {
            ...values,
            amount: values.amount ? Number(values.amount) : undefined,
          },
        });
      }
      message.success("Credit settlement applied");
      setSettleTarget(null);
      setCodRemittances([]);
      settleForm.resetFields();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Settlement failed");
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        icon={WalletCards}
        title="Prepaid Billing / Credit Limit"
        subtitle="Assign seller credit manually, generate statements, and settle used credit"
        stats={[
          { icon: FileText, iconColor: "text-blue-500", value: rows.length, label: "loaded statements" },
          { icon: Banknote, iconColor: "text-amber-500", value: stats.open, label: "open statements" },
          { icon: AlertTriangle, iconColor: "text-red-500", value: stats.overdue, label: "overdue" },
          { icon: CreditCard, iconColor: "text-green-500", value: stats.due, label: "pending amount (Rs)" },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-[1.1fr_0.9fr] gap-4 xl:items-start">
        <div className="rounded-xl border border-border-light bg-background-elevated p-4 space-y-4 min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <HandCoins size={16} />
            Assign seller credit
          </div>
          <Select
            showSearch
            value={sellerId || undefined}
            onChange={setSellerId}
            placeholder="Select seller"
            optionFilterProp="label"
            className="w-full"
            style={{ maxWidth: "100%" }}
            loading={users.isLoading}
            options={sellerOptions}
          />

          <Form form={creditForm} layout="vertical" onFinish={submitCreditAssignment}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Form.Item name="creditLimit" label="Credit limit" rules={[{ required: true }]}>
                <InputNumber min={0} precision={2} prefix="Rs" className="w-full" />
              </Form.Item>
              <Form.Item
                name="creditDueDate"
                label="Credit due date"
                rules={[
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!getFieldValue("creditLimit") || value) return Promise.resolve();
                      return Promise.reject(new Error("Due date is required when credit limit is assigned"));
                    },
                  }),
                ]}
              >
                <Input type="date" />
              </Form.Item>
              <Form.Item name="statementFrequency" label="Statement frequency" rules={[{ required: true }]}>
                <Select options={frequencies} />
              </Form.Item>
              <Form.Item name="statementGenerationDay" label="Statement day" rules={[{ required: true }]}>
                <InputNumber min={1} max={31} className="w-full" />
              </Form.Item>
              <Form.Item name="usageAlertThresholdPercent" label="Usage alert %" rules={[{ required: true }]}>
                <InputNumber min={1} max={100} className="w-full" />
              </Form.Item>
              <Form.Item name="settlementModes" label="Allowed settlement modes" rules={[{ required: true }]}>
                <Select mode="multiple" options={modes} />
              </Form.Item>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                loading={generateStatement.isPending}
                disabled={!sellerId}
                onClick={() =>
                  generateStatement.mutate(
                    { userId: sellerId, dueDate: creditForm.getFieldValue("creditDueDate") || undefined },
                    { onSuccess: () => message.success("Credit statement generated") },
                  )
                }
              >
                Generate Statement
              </Button>
              <Button htmlType="submit" type="primary" loading={updateSeller.isPending} disabled={!sellerId}>
                Save Credit
              </Button>
            </div>
          </Form>
        </div>

        <div className="rounded-xl border border-border-light bg-background-elevated p-4 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-3 flex-shrink-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <CalendarClock size={16} />
              Credit snapshot
            </div>
            <Tag bordered={false} color="green">
              {assignedCreditRows.length} assigned
            </Tag>
          </div>

          <div className="max-h-[360px] overflow-y-auto pr-1 space-y-2">
            {assignedSummaries.isLoading ? (
              <div className="rounded-lg border border-border-light bg-background p-4 text-sm text-muted">
                Loading assigned credit users...
              </div>
            ) : assignedCreditRows.length === 0 ? (
              <div className="rounded-lg border border-border-light bg-background p-4 text-sm text-muted">
                No sellers have assigned credit yet.
              </div>
            ) : (
              assignedCreditRows.map((row) => {
                const displayName = row.businessName || row.name || "Seller";
                return (
                  <button
                    key={row.userId}
                    type="button"
                    onClick={() => setSellerId(row.userId)}
                    className={`w-full rounded-lg border p-3 text-left transition-colors ${sellerId === row.userId
                      ? "border-primary bg-primary/[0.06]"
                      : "border-border-light bg-background hover:border-primary/30"
                      }`}
                  >
                    <div className="grid grid-cols-1 gap-2 lg:grid-cols-[minmax(180px,1.25fr)_repeat(3,minmax(90px,0.7fr))] lg:items-center">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-foreground truncate">{displayName}</div>
                        <div className="text-xs text-muted truncate">{row.email || "No email"}</div>
                        {row.merchantId && (
                          <div className="text-xs font-mono text-tertiary truncate">{row.merchantId}</div>
                        )}
                      </div>
                      <div>
                        <div className="text-xs uppercase font-semibold text-muted">Credit limit</div>
                        <div className="text-sm font-bold text-foreground tabular-nums">{formatCurrency(row.creditLimit)}</div>
                      </div>
                      <div>
                        <div className="text-xs uppercase font-semibold text-muted">Used</div>
                        <div className="text-sm font-bold text-amber-600 tabular-nums">{formatCurrency(row.usedCredit)}</div>
                      </div>
                      <div>
                        <div className="text-xs uppercase font-semibold text-muted">Available</div>
                        <div className="text-sm font-bold text-emerald-600 tabular-nums">{formatCurrency(row.availableCredit)}</div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      <CollapsibleFilters
        activeCount={(filters.applied.search ? 1 : 0) + (filters.applied.status ? 1 : 0)}
        onApply={filters.apply}
        onClearAll={filters.clearAll}
        primary={[
          {
            key: "search",
            label: "Search",
            width: "260px",
            render: <Input value={filters.draft.search} onChange={(e) => filters.setFilter("search", e.target.value)} placeholder="Seller, email, merchant ID, statement" allowClear />,
          },
          {
            key: "status",
            label: "Status",
            width: "190px",
            render: (
              <Select
                allowClear
                className="w-full"
                value={filters.draft.status}
                onChange={(v) => filters.setFilter("status", v)}
                options={Object.keys(statusColor).map((s) => ({ label: s.replace("_", " "), value: s }))}
              />
            ),
          },
        ]}
      />

      <ResponsiveTable
        columns={columns}
        dataSource={rows}
        rowKey="_id"
        loading={statements.isLoading}
        pagination={{
          current: statements.data?.pagination.page ?? 1,
          pageSize: statements.data?.pagination.limit ?? 20,
          total: statements.data?.pagination.total ?? 0,
          onChange: (page, limit) => setParams({ page, limit }),
          showSizeChanger: true,
        }}
      />

      <Modal
        open={!!settleTarget}
        width={750}
        title={`${settleMethod === "cod" ? "Settle credit with COD remittance" : "Manual credit settlement"}`}
        onCancel={() => {
          setSettleTarget(null);
        }}
        onOk={() => settleForm.submit()}
        okButtonProps={{ disabled: isCodOverLimit }}
        confirmLoading={settle.isPending}
        destroyOnClose
      >
        <Form form={settleForm} layout="vertical" onFinish={submitSettlement}>
          {settleMethod === "cod" && (
            <>
              {isCodOverLimit && (
                <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  <span>
                    Total COD remittance ({formatCurrency(totalCodVal)}) cannot be more than Available balance ({formatCurrency(availableBalanceVal)}). Please adjust the selected dates or amount.
                  </span>
                </div>
              )}

              <Form.Item
                name="remittanceId"
                label="Pending COD remittance"
                rules={[{ required: true, message: "Please select pending COD remittance" }]}
              >
                <Select
                  mode="multiple"
                  placeholder="Select COD remittance date(s)"
                  className="w-full"
                  maxTagCount="responsive"
                  options={groupedCodRemittances.map((g) => ({
                    value: g.code || g.date,
                    label: `${g.code ? `${g.code} / ` : ""}${g.date} - ${formatCurrency(g.totalCodAmount)} (${g.orderCount} orders)`,
                  }))}
                />
              </Form.Item>

              <Form.Item
                name="totalCod"
                label={
                  <div className="flex items-center justify-between w-full">
                    <span>Total COD remittance</span>
                  </div>
                }
                validateStatus={isCodOverLimit ? "error" : undefined}
                help={
                  isCodOverLimit
                    ? `Total COD remittance (${formatCurrency(totalCodVal)}) cannot be more than Available balance (${formatCurrency(availableBalanceVal)})`
                    : undefined
                }
                extra={
                  !isCodOverLimit && selectedOrderCount > 0
                    ? `Selected COD total: ${formatCurrency(selectedCodSum)} across ${selectedOrderCount} orders`
                    : undefined
                }
              >
                <InputNumber min={0} precision={2} prefix="Rs" className="w-full" placeholder="Total COD amount" />
              </Form.Item>
            </>
          )}
          <Form.Item
            name="amount"
            label={
              <div className="flex items-center justify-between w-full">
                <span>{settleMethod === "cod" ? "Available balance" : "Amount"}</span>
                {settleMethod === "cod" && totalCodVal > 0 && (
                  <span className={`text-xs font-medium ml-2 ${isCodOverLimit ? "text-red-500" : "text-amber-600"}`}>
                    {isCodOverLimit
                      ? `(Exceeds Available Balance by ${formatCurrency(Math.abs(remainingDiff))})`
                      : remainingDiff > 0
                        ? `(Remaining Balance: ${formatCurrency(remainingDiff)})`
                        : "(Fully settled)"}
                  </span>
                )}
              </div>
            }
          >
            <InputNumber min={0.01} precision={2} prefix="Rs" className="w-full" />
          </Form.Item>
          {settleMethod === "manual" && (
            <Form.Item name="utrNumber" label="Reference / UTR">
              <Input />
            </Form.Item>
          )}
          <Form.Item name="notes" label="Notes">
            <Input.TextArea rows={3} />
          </Form.Item>
          {settleMethod === "cod" && (
            <p className="text-xs text-muted">
              The selected COD remittance will first settle this credit statement. Any remaining COD amount is credited to the seller wallet.
            </p>
          )}
        </Form>
      </Modal>
    </div>
  );
}
