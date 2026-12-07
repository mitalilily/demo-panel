import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Alert, Badge, Button, Descriptions, Select, Spin, Table, Tag, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ArrowLeft, CheckCircle2, FileBarChart2 } from "lucide-react";
import { toast } from "sonner";
import PageHeader from "@/components/common/PageHeader";
import { formatCurrency, formatDate } from "@/lib/utils";
import { useCourierArBatch, useCourierArEntries, useResolveArEntry } from "../queries";
import type { ArMatchStatus, ArRemittanceStatus, CourierArEntry, EntryFilters } from "../types";

const MATCH_TAG: Record<ArMatchStatus, { color: string; label: string }> = {
  matched: { color: "green", label: "Matched" },
  unmatched: { color: "red", label: "Unmatched" },
  amount_discrepancy: { color: "orange", label: "Amount Discrepancy" },
};

const REMITTANCE_TAG: Record<ArRemittanceStatus, { color: string; label: string }> = {
  pending: { color: "volcano", label: "Pending" },
  remitted: { color: "green", label: "Remitted" },
};

export default function BatchDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [filters, setFilters] = useState<EntryFilters>({ page: 1, limit: 50 });
  const { data: batchData, isLoading: batchLoading } = useCourierArBatch(id);
  const { data: entriesData, isLoading: entriesLoading } = useCourierArEntries(id, filters);
  const resolve = useResolveArEntry(id);

  async function handleResolve(entry: CourierArEntry) {
    try {
      await resolve.mutateAsync({ entryId: entry._id, notes: entry.notes || "Manually resolved" });
      toast.success("Entry resolved");
    } catch {
      toast.error("Failed to resolve entry");
    }
  }

  if (batchLoading) return <div className="flex justify-center p-12"><Spin /></div>;
  if (!batchData) return <Alert type="error" message="Batch not found" />;

  const { batch, summary } = batchData;

  const columns: ColumnsType<CourierArEntry> = [
    {
      title: "AWB",
      dataIndex: "awbNumber",
      width: 160,
      render: (awb: string, row) => (
        <div>
          <div className="font-mono text-xs">{awb}</div>
          {row.orderId && (
            <div className="text-xs text-muted">{row.orderId.orderId}</div>
          )}
        </div>
      ),
    },
    {
      title: "Delivery Date",
      dataIndex: "deliveryDate",
      width: 110,
      render: (d: string | null) => d ? formatDate(d) : "—",
    },
    {
      title: "Courier COD",
      dataIndex: "courierCodAmount",
      width: 110,
      render: (v: number) => formatCurrency(v),
    },
    {
      title: "Our COD",
      dataIndex: "ourCodAmount",
      width: 110,
      render: (v: number | null) => v != null ? formatCurrency(v) : <span className="text-muted">—</span>,
    },
    {
      title: "Match",
      dataIndex: "matchStatus",
      width: 140,
      render: (s: ArMatchStatus) => {
        const t = MATCH_TAG[s];
        return <Tag color={t.color}>{t.label}</Tag>;
      },
    },
    {
      title: "Remittance",
      dataIndex: "remittanceStatus",
      width: 110,
      render: (s: ArRemittanceStatus) => {
        const t = REMITTANCE_TAG[s];
        return <Tag color={t.color}>{t.label}</Tag>;
      },
    },
    {
      title: "Due Date",
      dataIndex: "dueRemittanceDate",
      width: 110,
      render: (d: string | null) => d ? formatDate(d) : "—",
    },
    {
      title: "Actual Date",
      dataIndex: "actualRemittanceDate",
      width: 110,
      render: (d: string | null) => d ? formatDate(d) : "—",
    },
    {
      title: "Bank Ref",
      dataIndex: "bankReferenceNo",
      width: 130,
      render: (v: string) => v || "—",
    },
    {
      title: "Resolved",
      dataIndex: "resolvedAt",
      width: 100,
      render: (v: string | null, row) =>
        v ? (
          <Tooltip title={row.notes || "No notes"}>
            <CheckCircle2 className="w-4 h-4 text-green-500" />
          </Tooltip>
        ) : (
          <Button
            size="small"
            onClick={() => handleResolve(row)}
            loading={resolve.isPending}
            disabled={row.matchStatus === "matched"}
          >
            Resolve
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        icon={FileBarChart2}
        title={batch.batchLabel}
        subtitle={`${batch.courierSlug} · ${batch.fileName}`}
        titleExtra={
          <Button icon={<ArrowLeft className="w-4 h-4" />} onClick={() => navigate("/courier-ar")}>
            Back
          </Button>
        }
      />

      {batch.status === "processing" && (
        <Alert type="info" showIcon message="Processing CSV — this page refreshes automatically." />
      )}
      {batch.status === "error" && (
        <Alert type="error" showIcon message={`Processing failed: ${batch.errorMessage}`} />
      )}

      <Descriptions bordered size="small" className="bg-card rounded-lg">
        <Descriptions.Item label="Total rows">{batch.totalRows}</Descriptions.Item>
        <Descriptions.Item label="Total COD">{formatCurrency(batch.totalCodAmount)}</Descriptions.Item>
        <Descriptions.Item label="Uploaded">
          {formatDate(batch.createdAt)}
        </Descriptions.Item>
        <Descriptions.Item label="Matched">
          <Badge count={summary.matched} color="green" showZero />
        </Descriptions.Item>
        <Descriptions.Item label="Discrepancy">
          <Badge count={summary.discrepancy} color="orange" showZero />
        </Descriptions.Item>
        <Descriptions.Item label="Unmatched">
          <Badge count={summary.unmatched} color="red" showZero />
        </Descriptions.Item>
        <Descriptions.Item label="Remitted">
          <Badge count={summary.remitted} color="green" showZero />
        </Descriptions.Item>
        <Descriptions.Item label="Pending">
          <Badge count={summary.pending} color="volcano" showZero />
        </Descriptions.Item>
      </Descriptions>

      <div className="flex gap-2 flex-wrap">
        <Select
          allowClear
          placeholder="Filter by match status"
          style={{ width: 200 }}
          options={[
            { value: "matched", label: "Matched" },
            { value: "unmatched", label: "Unmatched" },
            { value: "amount_discrepancy", label: "Amount Discrepancy" },
          ]}
          onChange={(v) => setFilters((f) => ({ ...f, matchStatus: v ?? "", page: 1 }))}
        />
        <Select
          allowClear
          placeholder="Filter by remittance"
          style={{ width: 180 }}
          options={[
            { value: "pending", label: "Pending" },
            { value: "remitted", label: "Remitted" },
          ]}
          onChange={(v) => setFilters((f) => ({ ...f, remittanceStatus: v ?? "", page: 1 }))}
        />
      </div>

      <Table
        rowKey="_id"
        columns={columns}
        dataSource={entriesData?.entries ?? []}
        loading={entriesLoading}
        scroll={{ x: 1100 }}
        pagination={{
          current: filters.page,
          pageSize: filters.limit,
          total: entriesData?.total ?? 0,
          onChange: (page, pageSize) => setFilters((f) => ({ ...f, page, limit: pageSize })),
          showSizeChanger: true,
          showTotal: (t) => `${t} entries`,
        }}
        size="small"
      />
    </div>
  );
}
