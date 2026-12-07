import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button, Input, Popconfirm, Select, Tooltip, message } from "antd";
import { FileMinus2, FilePlus2, Hash, IndianRupee, Plus, Search, Trash2 } from "lucide-react";
import ResponsiveTable, { type ResponsiveColumnsType } from "../../../components/common/ResponsiveTable";
import { DateRangeFilter } from "../../../components/common/DateRangeFilter";
import { SectionLabel, StatCard } from "../../../components/finance/FinanceCards";
import FinanceSubHeader from "../../../components/finance/FinanceSubHeader";
import FileLink from "../../../components/finance/FileLink";
import { useCan } from "../../../contexts/AuthContext";
import { PERMISSIONS } from "../../admin-staff/permissions";
import { useDebounce } from "../../../hooks/useDebounce";
import { formatCurrency, formatDate } from "../../../lib/utils";
import { salesPurchaseApi } from "../api";
import { useCourierNotes, useCourierTaxProfiles, useDeleteCourierNote } from "../queries";
import { BACK, fyToDate } from "../shared";
import type { CourierNote, CourierNoteKind } from "../types";
import AddNoteModal from "../components/AddNoteModal";

const COPY: Record<CourierNoteKind, { title: string; subtitle: string; icon: typeof FileMinus2; color: string; one: string }> = {
  credit: {
    title: "Credit Notes",
    subtitle: "Courier credit notes: amounts couriers have taken off their bills",
    icon: FileMinus2,
    color: "#168594",
    one: "credit note",
  },
  debit: {
    title: "Debit Notes",
    subtitle: "Courier debit notes: extra charges couriers have added",
    icon: FilePlus2,
    color: "#C28E4E",
    one: "debit note",
  },
};

export default function NotesPage({ kind }: { kind: CourierNoteKind }) {
  const copy = COPY[kind];
  const canManage = useCan(PERMISSIONS.COURIER_BILLING_MANAGE);
  const [params] = useSearchParams();
  const [fyFrom, fyTo] = fyToDate();
  const [dateFrom, setDateFrom] = useState(() => params.get("dateFrom") ?? fyFrom);
  const [dateTo, setDateTo] = useState(() => params.get("dateTo") ?? fyTo);
  const [courierSlug, setCourierSlug] = useState<string | undefined>();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [adding, setAdding] = useState(false);
  const debouncedSearch = useDebounce(search, 300);

  const { data, isLoading, isFetching } = useCourierNotes({
    kind,
    courierSlug,
    search: debouncedSearch.trim() || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    page,
    limit,
  });
  const { data: profileData } = useCourierTaxProfiles();
  const remove = useDeleteCourierNote();
  const sum = data?.summary;

  const columns: ResponsiveColumnsType<CourierNote> = [
    {
      title: "Note number",
      key: "noteNumber",
      width: 170,
      render: (_, r) => (
        <div>
          <div className="text-sm font-medium">{r.noteNumber}</div>
          <div className="text-xs text-muted">{formatDate(r.noteDate)}</div>
        </div>
      ),
    },
    {
      title: "Courier",
      dataIndex: "courierName",
      key: "courier",
      width: 180,
      ellipsis: true,
      render: (v: string) => <span className="text-sm font-medium">{v}</span>,
    },
    {
      title: "Against bill",
      key: "bill",
      width: 170,
      mobileHidden: true,
      render: (_, r) => <span className="text-sm">{r.courierInvoiceNumber ?? <span className="text-muted">—</span>}</span>,
    },
    {
      title: "Amount",
      dataIndex: "amount",
      key: "amount",
      width: 140,
      align: "right",
      render: (v: number) => <span className="text-sm font-semibold tabular-nums">{formatCurrency(v)}</span>,
    },
    {
      title: "Courier's file",
      key: "file",
      width: 220,
      ellipsis: true,
      render: (_, r) => <FileLink path={salesPurchaseApi.noteFilePath(r._id)} attachment={r.file} />,
    },
    {
      title: "Remarks",
      dataIndex: "remarks",
      key: "remarks",
      width: 200,
      ellipsis: true,
      mobileHidden: true,
      render: (v: string) =>
        v ? (
          <Tooltip title={v}>
            <span className="text-xs text-muted">{v}</span>
          </Tooltip>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      title: "Added",
      key: "added",
      width: 150,
      mobileHidden: true,
      render: (_, r) => (
        <div className="min-w-0">
          <div className="text-xs truncate">{r.createdBy?.name || r.createdBy?.email || "—"}</div>
          <div className="text-xs text-muted">{formatDate(r.createdAt)}</div>
        </div>
      ),
    },
    ...(canManage
      ? ([
          {
            title: "",
            key: "actions",
            width: 60,
            align: "right",
            fixed: "right",
            render: (_, r) => (
              <Popconfirm
                title={`Delete ${copy.one}?`}
                description={`Remove ${r.noteNumber} (${formatCurrency(r.amount)})?`}
                onConfirm={() => remove.mutate(r._id, { onSuccess: () => message.success("Note deleted") })}
                okText="Delete"
                okButtonProps={{ danger: true }}
              >
                <button className="p-1 rounded text-muted hover:text-red-500" aria-label={`Delete ${r.noteNumber}`}>
                  <Trash2 size={15} />
                </button>
              </Popconfirm>
            ),
          },
        ] as ResponsiveColumnsType<CourierNote>)
      : []),
  ];

  return (
    <div className="space-y-6">
      <FinanceSubHeader
        {...BACK}
        icon={copy.icon}
        title={copy.title}
        subtitle={copy.subtitle}
        right={
          canManage ? (
            <Button type="primary" icon={<Plus size={14} />} onClick={() => setAdding(true)}>
              Add {copy.one}
            </Button>
          ) : undefined
        }
      />

      <section>
        <SectionLabel>Summary</SectionLabel>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <StatCard label={copy.title} value={String(sum?.count ?? 0)} sub="In this range" icon={Hash} color={copy.color} loading={isLoading} />
          <StatCard
            label="Total amount"
            value={formatCurrency(sum?.amount ?? 0)}
            sub={kind === "credit" ? "Taken off courier bills" : "Added to courier bills"}
            icon={IndianRupee}
            color={kind === "credit" ? "#3B82F6" : "#D97706"}
            loading={isLoading}
          />
        </div>
      </section>

      <div className="flex flex-col lg:flex-row lg:items-center gap-2">
        <Input
          placeholder="Search note number or remarks..."
          prefix={<Search size={14} className="text-muted" />}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          allowClear
          className="w-full lg:w-72"
        />
        <Select
          value={courierSlug}
          onChange={(v) => {
            setCourierSlug(v);
            setPage(1);
          }}
          placeholder="All couriers"
          allowClear
          options={(profileData?.profiles ?? []).map((p) => ({ value: p.courierSlug, label: p.legalName || p.displayName }))}
          className="w-full lg:w-52"
        />
        <DateRangeFilter
          allowAllTime
          from={dateFrom}
          to={dateTo}
          onChange={(from, to) => {
            setDateFrom(from);
            setDateTo(to);
            setPage(1);
          }}
          className="w-full lg:w-[380px] shrink-0"
        />
      </div>

      <ResponsiveTable
        columns={columns}
        dataSource={data?.notes ?? []}
        rowKey="_id"
        loading={isLoading || (isFetching && !data)}
        size="middle"
        scroll={{ x: 1250 }}
        locale={{ emptyText: `No ${copy.one}s in this range` }}
        pagination={{
          current: page,
          pageSize: limit,
          total: data?.pagination.total ?? 0,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50, 100],
          onChange: (p, size) => {
            setPage(size !== limit ? 1 : p);
            setLimit(size);
          },
        }}
      />

      <AddNoteModal kind={kind} open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
