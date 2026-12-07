import { useState } from "react";
import {
  Table,
  Input,
  Select,
  Button,
  Popconfirm,
  Switch,
  message,
} from "antd";
import {
  Plus,
  Trash2,
  Search,
  MapPin,
  Upload,
  Globe,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import CollapsibleFilters from "@/components/common/CollapsibleFilters";
import { useDebounce } from "@/hooks/useDebounce";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import type { ColumnsType } from "antd/es/table";
import {
  useManualPincodes,
  useManualPincodeStates,
  useDeletePincode,
  useTogglePincode,
} from "../queries";
import type { ManualPincode } from "../types";
import AddPincodeModal from "./AddPincodeModal";
import ImportPincodesCsvModal from "./ImportPincodesCsvModal";

interface Props {
  courierId: string;
}

export default function PincodesTab({ courierId }: Props) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const filters = useDeferredFilters(
    { search: "" as string, state: undefined as string | undefined, isActive: undefined as string | undefined },
    () => setPage(1),
  );
  const debouncedSearch = useDebounce(filters.applied.search, 400);

  const { data: pincodesData, isLoading } = useManualPincodes(courierId, {
    search: debouncedSearch || undefined,
    state: filters.applied.state,
    isActive: filters.applied.isActive,
    page,
    limit: pageSize,
  });
  const { data: statesData } = useManualPincodeStates(courierId);

  const deletePincode = useDeletePincode();
  const togglePincode = useTogglePincode();

  const pincodes = pincodesData?.pincodes ?? [];
  const pagination = pincodesData?.pagination;
  const states = statesData?.states ?? [];

  const columns: ColumnsType<ManualPincode> = [
    {
      title: "Pincode",
      dataIndex: "pincode",
      key: "pincode",
      width: 110,
      render: (v: string) => (
        <span className="text-sm font-medium text-foreground font-mono">{v}</span>
      ),
    },
    {
      title: "City",
      dataIndex: "city",
      key: "city",
      width: 160,
      render: (v: string) => (
        <span className="text-sm text-foreground">{v || "—"}</span>
      ),
    },
    {
      title: "State",
      dataIndex: "state",
      key: "state",
      width: 160,
      render: (v: string) => (
        <span className="text-sm text-foreground">{v || "—"}</span>
      ),
    },
    {
      title: "Batch",
      dataIndex: "importBatch",
      key: "importBatch",
      width: 100,
      render: (v: string | null) =>
        v ? (
          <span className="text-xs text-muted font-mono">{v.slice(-6)}</span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      title: "Status",
      key: "status",
      width: 100,
      render: (_, record) => (
        <Popconfirm
          title={`${record.isActive ? "Deactivate" : "Activate"} pincode?`}
          onConfirm={() =>
            togglePincode.mutate(record._id, {
              onSuccess: () =>
                message.success(
                  `Pincode ${record.isActive ? "deactivated" : "activated"}`,
                ),
            })
          }
          okText={record.isActive ? "Deactivate" : "Activate"}
          okButtonProps={{ danger: record.isActive }}
        >
          <Switch
            checked={record.isActive}
            size="small"
            loading={togglePincode.isPending}
          />
        </Popconfirm>
      ),
    },
    {
      title: "Action",
      key: "actions",
      width: 50,
      align: "right",
      render: (_, record) => (
        <Popconfirm
          title="Delete pincode?"
          onConfirm={() =>
            deletePincode.mutate(record._id, {
              onSuccess: () => message.success("Pincode deleted"),
            })
          }
          okText="Delete"
          okButtonProps={{ danger: true }}
        >
          <button className="p-1 rounded hover:bg-background transition-colors text-muted hover:text-red-500">
            <Trash2 size={15} />
          </button>
        </Popconfirm>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        icon={MapPin}
        title="Serviceable Pincodes"
        subtitle="Manage serviceable pincodes for this courier"
        card={false}
        stats={
          pagination
            ? [
              {
                icon: Globe,
                iconColor: "text-indigo-500",
                value: pagination.total,
                label: "total",
              },
            ]
            : undefined
        }
        filters={
          <CollapsibleFilters
            activeCount={[filters.draft.state, filters.draft.isActive].filter(Boolean).length}
            onApply={filters.apply}
            onClearAll={filters.clearAll}
            primary={[
              {
                key: "search",
                label: "Search",
                width: "240px",
                render: (
                  <Input
                    prefix={<Search size={14} className="text-muted" />}
                    placeholder="Pincode, city, state..."
                    value={filters.draft.search}
                    onChange={(e) => filters.setFilter("search", e.target.value)}
                    allowClear
                    className="w-full"
                    size="middle"
                  />
                ),
              },
              {
                key: "state",
                label: "State",
                width: "170px",
                render: (
                  <Select
                    allowClear
                    showSearch
                    placeholder="All states"
                    value={filters.draft.state}
                    onChange={(val) => filters.setFilter("state", val || undefined)}
                    className="w-full"
                    size="middle"
                    filterOption={(input, option) =>
                      (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
                    }
                    options={states.map((s) => ({ label: s, value: s }))}
                  />
                ),
              },
            ]}
            secondary={[
              {
                key: "status",
                label: "Status",
                width: "130px",
                render: (
                  <Select
                    allowClear
                    placeholder="All"
                    value={filters.draft.isActive}
                    onChange={(val) => filters.setFilter("isActive", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "Active", value: "true" },
                      { label: "Inactive", value: "false" },
                    ]}
                  />
                ),
              },
            ]}
            extra={
              <>
                <Button
                  size="middle"
                  icon={<Upload size={14} />}
                  onClick={() => setImportModalOpen(true)}
                >
                  Import CSV
                </Button>
                <Button
                  type="primary"
                  size="middle"
                  icon={<Plus size={14} />}
                  onClick={() => setAddModalOpen(true)}
                >
                  Add Pincode
                </Button>
              </>
            }
          />
        }
      />

      {/* Pincodes table */}
      <div className="themed-table rounded-xl border border-border-light overflow-hidden bg-background-elevated overflow-x-auto">
        <Table
          columns={columns}
          dataSource={pincodes}
          rowKey="_id"
          loading={isLoading}
          size="middle"
          pagination={
            pagination
              ? {
                current: pagination.page,
                pageSize: pagination.limit,
                total: pagination.total,
                showSizeChanger: true,
                pageSizeOptions: [20, 50, 100],
                onChange: (p, size) => {
                  if (size !== pageSize) {
                    setPageSize(size);
                    setPage(1);
                  } else {
                    setPage(p);
                  }
                },
              }
              : false
          }
          locale={{ emptyText: "No pincodes configured yet" }}
          scroll={{ x: 700 }}
          onRow={(record) => ({
            className: !record.isActive ? "opacity-60" : "",
          })}
        />
      </div>

      {/* Modals */}
      <AddPincodeModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        courierId={courierId}
      />
      <ImportPincodesCsvModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        courierId={courierId}
      />
    </div>
  );
}
