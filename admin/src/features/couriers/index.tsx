import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Tag, Button, Switch, Typography, Select, Popconfirm, message } from "antd";
import IconButton from "@/components/common/IconButton";
import { SkeletonStats } from "@/components/common/Skeleton";
import { useTablePagination } from "@/hooks/useTablePagination";
import { Plus, Trash2, Truck, CheckCircle2, XCircle, PackageCheck, Hand, Landmark } from "lucide-react";
import ServiceProviderBadge from "@/components/common/ServiceProviderBadge";
import CourierLogo from "@/components/common/CourierLogo";
import PageHeader from "@/components/common/PageHeader";
import CollapsibleFilters from "@/components/common/CollapsibleFilters";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { useCouriers, useDeleteCourier, useToggleCourier } from "./queries";
import { useServiceProviders } from "../service-providers/queries";
import type { CourierListItem } from "./types";
import AddCourierModal from "./components/AddCourierModal";
import CourierGstModal from "./components/CourierGstModal";

const { Text } = Typography;

export default function CouriersPage() {
  // Sales & Purchases links here with ?gst=1 to open the GST details straight away
  const [searchParams, setSearchParams] = useSearchParams();
  const [gstOpen, setGstOpen] = useState(searchParams.get("gst") === "1");
  const closeGst = () => {
    setGstOpen(false);
    if (searchParams.has("gst")) setSearchParams({}, { replace: true });
  };
  const { page, pageSize, resetPage, config: paginationConfig } = useTablePagination("couriers");

  const filters = useDeferredFilters(
    {
      serviceProvider: undefined as string | undefined,
      courierType: undefined as string | undefined,
      businessType: undefined as string | undefined,
      isEnabled: undefined as string | undefined,
    },
    resetPage,
  );

  const { data, isLoading, isPlaceholderData } = useCouriers({
    serviceProvider: filters.applied.serviceProvider,
    courierType: filters.applied.courierType,
    businessType: filters.applied.businessType,
    isEnabled: filters.applied.isEnabled,
    page,
    limit: pageSize,
  });
  // Shimmer on first load and on every page/filter change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;
  const { data: spData } = useServiceProviders();
  const deleteCourier = useDeleteCourier();
  const toggleCourier = useToggleCourier();

  const [addModalOpen, setAddModalOpen] = useState(false);

  const couriers = data?.couriers ?? [];
  const pagination = data?.pagination;
  const stats = data?.stats;
  const providers = spData?.providers ?? [];

  function handleToggle(courier: CourierListItem) {
    toggleCourier.mutate(courier.id);
  }

  function handleDelete(id: string) {
    deleteCourier.mutate(id, {
      onSuccess: () => message.success("Courier deleted"),
    });
  }

  const columns: ResponsiveColumnsType<CourierListItem> = [
    {
      title: "Courier Name",
      dataIndex: "name",
      key: "name",
      render: (name: string, record) => (
        <div className="flex items-center gap-2">
          <CourierLogo logo={record.logo} name={name} size="sm" />
          <Text strong className="!text-foreground">{name}</Text>
        </div>
      ),
    },
    {
      title: "Service Provider",
      key: "serviceProvider",
      render: (_, record) => (
        <ServiceProviderBadge
          slug={record.serviceProvider}
        />
      ),
    },
    {
      title: "Type",
      dataIndex: "courierType",
      key: "courierType",
      render: (type: string) => (
        <Tag color={type === "delivery" ? "blue" : "orange"} bordered={false}>
          {type === "delivery" ? "Delivery" : "Manual"}
        </Tag>
      ),
    },
    {
      title: "Business Type",
      dataIndex: "businessType",
      key: "businessType",
      render: (types: string[]) => (
        <div className="flex gap-1">
          {types.map((t) => (
            <Tag key={t} bordered={false}>{t.toUpperCase()}</Tag>
          ))}
        </div>
      ),
    },
    {
      title: "Status",
      key: "isEnabled",
      align: "center",
      render: (_, record) => (
        <Switch
          checked={record.isEnabled}
          onChange={() => handleToggle(record)}
          loading={toggleCourier.isPending}
          checkedChildren="Enabled"
          unCheckedChildren="Disabled"
        />
      ),
    },
    {
      title: "Action",
      key: "actions",
      align: "right",
      width: 60,
      render: (_, record) => (
        <Popconfirm
          title="Delete courier?"
          description="Are you sure you want to delete this courier?"
          onConfirm={() => handleDelete(record.id)}
          okText="Delete"
          okButtonProps={{ danger: true }}
        >
          <Button
            type="text"
            danger
            size="small"
            icon={<Trash2 size={14} />}
            loading={deleteCourier.isPending}
          />
        </Popconfirm>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Truck}
        title="Couriers"
        subtitle="Manage individual courier services across providers"
        size="default"
        stats={
          stats
            ? [
              { icon: Truck, iconColor: "text-indigo-500", value: stats.total, label: "total" },
              { icon: CheckCircle2, iconColor: "text-emerald-500", value: stats.enabled, label: "enabled" },
              { icon: XCircle, iconColor: "text-red-400", value: stats.disabled, label: "disabled" },
              { icon: PackageCheck, iconColor: "text-blue-500", value: stats.delivery, label: "delivery" },
              { icon: Hand, iconColor: "text-orange-500", value: stats.manual, label: "manual" },
            ]
            : undefined
        }
        titleExtra={
          <>
            {isLoading && <SkeletonStats count={5} />}
            <Button icon={<Landmark size={14} />} onClick={() => setGstOpen(true)}>
              GST details
            </Button>
            <IconButton variant="primary" icon={<Plus size={20} />} label="Add Courier" onClick={() => setAddModalOpen(true)} />
          </>
        }
        filters={
          <CollapsibleFilters
            activeCount={[filters.draft.serviceProvider, filters.draft.courierType, filters.draft.businessType, filters.draft.isEnabled].filter(Boolean).length}
            onApply={filters.apply}
            onClearAll={filters.clearAll}
            primary={[
              {
                key: "serviceProvider",
                label: "Provider",
                width: "170px",
                render: (
                  <Select
                    allowClear
                    placeholder="All providers"
                    value={filters.draft.serviceProvider}
                    onChange={(val) => filters.setFilter("serviceProvider", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={providers.map((p) => ({
                      label: p.displayName,
                      value: p.serviceProvider,
                    }))}
                  />
                ),
              },
              {
                key: "courierType",
                label: "Type",
                width: "140px",
                render: (
                  <Select
                    allowClear
                    placeholder="All types"
                    value={filters.draft.courierType}
                    onChange={(val) => filters.setFilter("courierType", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "Delivery", value: "delivery" },
                      { label: "Manual", value: "manual" },
                    ]}
                  />
                ),
              },
              {
                key: "businessType",
                label: "Business Type",
                width: "140px",
                render: (
                  <Select
                    allowClear
                    placeholder="All"
                    value={filters.draft.businessType}
                    onChange={(val) => filters.setFilter("businessType", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "B2C", value: "b2c" },
                      { label: "B2B", value: "b2b" },
                    ]}
                  />
                ),
              },
              {
                key: "isEnabled",
                label: "Status",
                width: "140px",
                render: (
                  <Select
                    allowClear
                    placeholder="All statuses"
                    value={filters.draft.isEnabled}
                    onChange={(val) => filters.setFilter("isEnabled", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "Enabled", value: "true" },
                      { label: "Disabled", value: "false" },
                    ]}
                  />
                ),
              },
            ]}
          />
        }
      />

      <ResponsiveTable
        columns={columns}
        dataSource={couriers}
        rowKey="id"
        skeleton={showSkeleton}
        fitHeight={{ rowHeight: 56, minRows: 10 }}
        pagination={pagination ? paginationConfig(pagination.total) : false}
        locale={{ emptyText: "No couriers found" }}
      />

      <AddCourierModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
      />
      <CourierGstModal open={gstOpen} onClose={closeGst} />
    </div>
  );
}
