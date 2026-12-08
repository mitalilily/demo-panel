import { useMemo, useState } from "react";
import { Alert, Button, DatePicker, Form, Input, InputNumber, Modal, Drawer, Select, Tag, Upload as AntUpload } from "antd";
import { Download, IndianRupee, Plus, Scale, Search, TriangleAlert, Upload } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import CollapsibleFilters from "@/components/common/CollapsibleFilters";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useDebounce } from "@/hooks/useDebounce";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { formatCourierDisplay, formatCurrency, formatDate } from "@/lib/utils";
import { weightReconciliationApi } from "./api";
import { useAdminWeightDiscrepancies, useCreateWeightDiscrepancy, useImportWeightDiscrepancies, useUpdateWeightDiscrepancyStatus } from "./queries";
import type { CreateWeightDiscrepancyPayload, WeightDiscrepancyItem } from "./types";

import { Evidence } from "@/features/operations/ReviewPages";

const STATUS_OPTIONS = ["pending", "accepted", "disputed", "resolved", "rejected"];
const statusColors: Record<string, string> = {
  pending: "gold",
  accepted: "green",
  disputed: "red",
  resolved: "blue",
  rejected: "default",
};

function userLabel(user: WeightDiscrepancyItem["userId"]) {
  if (typeof user === "string") return user;
  return user.businessName || user.name || user.email || user._id;
}

function userSubtext(user: WeightDiscrepancyItem["userId"]) {
  if (typeof user === "string") return "";
  return user.email || user.phone || "";
}

function AddDiscrepancyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form] = Form.useForm<CreateWeightDiscrepancyPayload>();
  const createMutation = useCreateWeightDiscrepancy();

  function submit() {
    form.validateFields().then((values) => {
      createMutation.mutate(values, {
        onSuccess: () => {
          form.resetFields();
          onClose();
        },
      });
    });
  }

  return (
    <Modal
      title="Add Weight Discrepancy"
      open={open}
      onCancel={onClose}
      onOk={submit}
      okText="Add Discrepancy"
      confirmLoading={createMutation.isPending}
    >
      <Form form={form} layout="vertical" className="pt-2" initialValues={{ priority: "medium", extraCharge: 0 }}>
        <Form.Item name="orderRef" label="Order # / AWB / Order ID" rules={[{ required: true, message: "Enter an order number or AWB" }]}>
          <Input placeholder="DP12345 or AWB number" />
        </Form.Item>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Form.Item name="chargedWeightKg" label="Charged Weight (kg)" rules={[{ required: true, message: "Enter charged weight" }]}>
            <InputNumber min={0.001} step={0.1} className="w-full" />
          </Form.Item>
          <Form.Item name="extraCharge" label="Extra Charge" rules={[{ required: true, message: "Enter extra charge" }]}>
            <InputNumber min={0} step={1} className="w-full" prefix="₹" />
          </Form.Item>
        </div>
        <Form.Item name="priority" label="Priority">
          <Select
            options={[
              { label: "Low", value: "low" },
              { label: "Medium", value: "medium" },
              { label: "High", value: "high" },
            ]}
          />
        </Form.Item>
        <Form.Item name="adminNotes" label="Admin Notes">
          <Input.TextArea rows={3} placeholder="Reason, invoice note, or audit reference" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function ImportDiscrepanciesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const importMutation = useImportWeightDiscrepancies();

  function submit() {
    if (!file) return;
    importMutation.mutate(file, {
      onSuccess: () => {
        setFile(null);
        onClose();
      },
    });
  }

  return (
    <Modal
      title="Import Weight Discrepancies"
      open={open}
      onCancel={() => {
        setFile(null);
        onClose();
      }}
      onOk={submit}
      okText="Import CSV"
      okButtonProps={{ disabled: !file }}
      confirmLoading={importMutation.isPending}
    >
      <div className="space-y-4 pt-2">
        <Alert
          type="info"
          showIcon
          message="CSV format"
          description="Required columns: *order_ref, *charged_weight_kg, *extra_charge. Optional columns: priority, admin_notes. order_ref can be Order ID, client order ID, Mongo ID, or AWB."
        />
        <Button onClick={() => weightReconciliationApi.downloadImportTemplate()}>
          Download Sample CSV
        </Button>
        <AntUpload
          accept=".csv,text/csv"
          maxCount={1}
          beforeUpload={(selectedFile) => {
            setFile(selectedFile as File);
            return false;
          }}
          onRemove={() => {
            setFile(null);
          }}
        >
          <Button icon={<Upload size={14} />}>Choose CSV</Button>
        </AntUpload>
        {importMutation.data?.failedCount ? (
          <div className="max-h-44 overflow-auto rounded-lg border border-border-light bg-surface-muted/40 p-3 text-xs">
            <div className="font-semibold text-foreground mb-2">
              {importMutation.data.failedCount} failed row(s)
            </div>
            {importMutation.data.results
              .filter((row) => row.status === "failed")
              .slice(0, 20)
              .map((row) => (
                <div key={`${row.row}-${row.orderRef}`} className="text-muted">
                  Row {row.row}: {row.orderRef || "-"} - {row.message}
                </div>
              ))}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

export default function WeightReconciliationPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();
  const [evidenceId, setEvidenceId] = useState<string>();
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [statusTarget, setStatusTarget] = useState<WeightDiscrepancyItem | null>(null);
  const [statusValue, setStatusValue] = useState<"accepted" | "resolved" | "rejected">("resolved");
  const [adminNotes, setAdminNotes] = useState("");

  const filters = useDeferredFilters(
    {
      search: "",
      status: undefined as string | undefined,
      hasDispute: undefined as boolean | undefined,
      dateFrom: undefined as string | undefined,
      dateTo: undefined as string | undefined,
    },
    () => setPage(1),
  );
  const debouncedSearch = useDebounce(filters.applied.search, 400);
  const params = {
    search: debouncedSearch || undefined,
    status: filters.applied.status,
    hasDispute: filters.applied.hasDispute,
    dateFrom: filters.applied.dateFrom,
    dateTo: filters.applied.dateTo,
    page,
    limit: pageSize,
    sortField,
    sortOrder,
  };

  const { data, isLoading } = useAdminWeightDiscrepancies(params);
  const updateStatus = useUpdateWeightDiscrepancyStatus();

  const activeCount = useMemo(
    () => [filters.applied.status, filters.applied.hasDispute, filters.applied.dateFrom, filters.applied.dateTo].filter((v) => v !== undefined).length,
    [filters.applied],
  );

  function openStatusModal(record: WeightDiscrepancyItem, status: "accepted" | "resolved" | "rejected") {
    setStatusTarget(record);
    setStatusValue(status);
    setAdminNotes(record.adminNotes || "");
  }

  function submitStatus() {
    if (!statusTarget) return;
    updateStatus.mutate(
      { id: statusTarget._id, status: statusValue, adminNotes: adminNotes.trim() || undefined },
      { onSuccess: () => { setStatusTarget(null); setAdminNotes(""); } },
    );
  }

  const columns: ResponsiveColumnsType<WeightDiscrepancyItem> = [
    {
      title: "Order #",
      key: "order",
      width: 150,
      mobileTitle: true,
      render: (_, r) => (
        <div>
          <div className="font-mono text-xs font-semibold">{r.orderNumber}</div>
          <div className="font-mono text-xs text-muted">AWB: {r.awbNumber}</div>
        </div>
      ),
    },
    {
      title: "User",
      key: "user",
      width: 180,
      render: (_, r) => (
        <div className="min-w-0">
          <div className="text-sm text-foreground truncate">{userLabel(r.userId)}</div>
          <div className="text-xs text-muted truncate">{userSubtext(r.userId)}</div>
        </div>
      ),
    },
    { title: "Courier", dataIndex: "courierPartner", key: "courier", width: 110, render: (provider: string) => <span>{formatCourierDisplay(provider)}</span> },
    { title: "Declared (kg)", dataIndex: "declaredWeightKg", key: "declaredWeightKg", width: 120, sorter: true, render: (v: number) => v.toFixed(2) },
    { title: "Charged (kg)", dataIndex: "chargedWeightKg", key: "chargedWeightKg", width: 120, sorter: true, render: (v: number) => v.toFixed(2) },
    { title: "Difference", dataIndex: "differenceKg", key: "differenceKg", width: 110, sorter: true, render: (v: number) => <span className="font-semibold text-orange-600">+{v.toFixed(2)}</span> },
    { title: "Extra Charge", dataIndex: "extraCharge", key: "extraCharge", width: 130, align: "right", sorter: true, render: (v: number) => <span className="font-semibold">{formatCurrency(v)}</span> },
    { title: "Status", dataIndex: "status", key: "status", width: 105, render: (v: string) => <Tag color={statusColors[v]} bordered={false} className="capitalize">{v}</Tag> },
    { title: "Dispute", dataIndex: "hasDispute", key: "hasDispute", width: 100, render: (v: boolean, r) => v ? <Tag color="red" bordered={false}>{r.disputeReason || "Yes"}</Tag> : <Tag bordered={false}>No</Tag> },
    { title: "Date", dataIndex: "createdAt", key: "createdAt", width: 120, sorter: true, mobileHidden: true, render: (v: string) => <span className="text-xs text-muted">{formatDate(v)}</span> },
    {
      title: "Actions",
      key: "actions",
      width: 220,
      align: "right",
      fixed: "right",
      mobileActions: true,
      render: (_, r) => (
        <div className="flex justify-end gap-1.5">
          <Button size="small" onClick={() => setEvidenceId(r._id)}>Evidence</Button>
          <Button size="small" onClick={() => openStatusModal(r, "accepted")}>Accept</Button>
          <Button size="small" type="primary" onClick={() => openStatusModal(r, "resolved")}>Resolve</Button>
          <Button size="small" danger onClick={() => openStatusModal(r, "rejected")}>Reject</Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <Drawer title="Weight discrepancy evidence" open={!!evidenceId} onClose={() => setEvidenceId(undefined)} width={720}>{evidenceId && <Evidence kind="discrepancies" id={evidenceId} />}</Drawer>
      <PageHeader
        icon={Scale}
        title="Weight Reconciliation"
        subtitle="Track shipment weight differences and manually add discrepancy records"
        stats={[
          { label: "Total", value: data?.stats.total ?? 0, icon: Scale, iconColor: "text-primary" },
          { label: "Pending", value: data?.stats.pending ?? 0, icon: TriangleAlert, iconColor: "text-amber-500" },
          { label: "Disputed", value: data?.stats.disputed ?? 0, icon: TriangleAlert, iconColor: "text-rose-500" },
          { label: "Extra Charge", value: data?.stats.totalExtraCharge ?? 0, icon: IndianRupee, iconColor: "text-emerald-500" },
        ]}
        filtersExtra={
          <div className="flex gap-2">
            <Button icon={<Download size={14} />} onClick={() => weightReconciliationApi.export(params)}>Export CSV</Button>
            <Button icon={<Download size={14} />} onClick={() => setImportOpen(true)}>Import CSV</Button>
            <Button type="primary" icon={<Plus size={14} />} onClick={() => setAddOpen(true)}>Add Discrepancy</Button>
          </div>
        }
        filters={
          <CollapsibleFilters
            activeCount={activeCount}
            onApply={filters.apply}
            onClearAll={filters.clearAll}
            primary={[
              { key: "search", label: "Search", width: "260px", render: <Input placeholder="Search orders, users, AWB" prefix={<Search size={14} />} value={filters.draft.search} onChange={(e) => filters.setFilter("search", e.target.value)} allowClear /> },
              { key: "status", label: "Status", width: "170px", render: <Select allowClear placeholder="Select Status" value={filters.draft.status} onChange={(v) => filters.setFilter("status", v || undefined)} className="w-full" options={STATUS_OPTIONS.map((s) => ({ label: s[0].toUpperCase() + s.slice(1), value: s }))} /> },
              { key: "hasDispute", label: "Has Dispute", width: "170px", render: <Select allowClear placeholder="Select Has Dispute" value={filters.draft.hasDispute} onChange={(v) => filters.setFilter("hasDispute", v)} className="w-full" options={[{ label: "Yes", value: true }, { label: "No", value: false }]} /> },
            ]}
            secondary={[
              { key: "dateFrom", label: "From Date", width: "180px", render: <DatePicker className="w-full" placeholder="From Date" onChange={(d) => filters.setFilter("dateFrom", d?.toISOString())} /> },
              { key: "dateTo", label: "To Date", width: "180px", render: <DatePicker className="w-full" placeholder="To Date" onChange={(d) => filters.setFilter("dateTo", d?.toISOString())} /> },
            ]}
          />
        }
      />

      <ResponsiveTable
        columns={columns}
        dataSource={data?.discrepancies ?? []}
        rowKey="_id"
        loading={isLoading}
        size="middle"
        onChange={(_p, _f, sorter) => {
          if (!Array.isArray(sorter) && sorter.order) {
            setSortField(sorter.columnKey as string);
            setSortOrder(sorter.order === "ascend" ? "asc" : "desc");
          } else {
            setSortField(undefined);
            setSortOrder(undefined);
          }
        }}
        pagination={{
          current: data?.pagination.page ?? page,
          pageSize,
          total: data?.pagination.total ?? 0,
          showTotal: (total, range) => `${range[0]}-${range[1]} of ${total}`,
          onChange: (p, ps) => {
            if (ps !== pageSize) {
              setPageSize(ps);
              setPage(1);
            } else {
              setPage(p);
            }
          },
          showSizeChanger: true,
        }}
        scroll={{ x: 1350 }}
        locale={{ emptyText: "No records available" }}
      />

      <AddDiscrepancyModal open={addOpen} onClose={() => setAddOpen(false)} />
      <ImportDiscrepanciesModal open={importOpen} onClose={() => setImportOpen(false)} />

      <Modal
        title="Update Discrepancy Status"
        open={!!statusTarget}
        onCancel={() => setStatusTarget(null)}
        onOk={submitStatus}
        okText="Save Status"
        confirmLoading={updateStatus.isPending}
      >
        <div className="space-y-3 pt-2">
          <Select
            className="w-full"
            value={statusValue}
            onChange={setStatusValue}
            options={[
              { label: "Accepted", value: "accepted" },
              { label: "Resolved", value: "resolved" },
              { label: "Rejected", value: "rejected" },
            ]}
          />
          <Input.TextArea rows={4} placeholder="Admin notes" value={adminNotes} onChange={(e) => setAdminNotes(e.target.value)} />
          {statusTarget?.hasDispute && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
              <strong>Seller dispute:</strong> {statusTarget.disputeReason}
              {statusTarget.disputeComment ? <div className="mt-1">{statusTarget.disputeComment}</div> : null}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
