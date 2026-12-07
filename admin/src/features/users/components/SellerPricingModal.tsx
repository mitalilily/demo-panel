import { useMemo, useState } from "react";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { Modal, Button, Popconfirm, Switch, Tabs, Tag, Alert, message } from "antd";
import { Plus, Trash2, Pencil, Upload as UploadIcon } from "lucide-react";
import ServiceProviderBadge from "@/components/common/ServiceProviderBadge";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useCouriers } from "@/features/couriers/queries";
import { useB2cZones } from "@/features/b2c-pricing/queries";
import AddPricingModal from "@/features/b2c-pricing/components/AddPricingModal";
import {
  SlabsCell,
  ZoneRatesDetail,
  PricingMobileCard,
} from "@/features/b2c-pricing/components/PricingTab";
import type { B2cPricingItem } from "@/features/b2c-pricing/types";
import {
  useSellerPricing,
  useUpsertSellerPricing,
  useToggleSellerPricing,
  useDeleteSellerPricing,
} from "../queries";
import type { UserListItem } from "../types";
import ImportSellerPricingCsvModal from "./ImportSellerPricingCsvModal";
import { UserPlanSettlementFields } from "./UserPlanSettlementFields";

interface Props {
  open: boolean;
  onClose: () => void;
  user: UserListItem;
  sellerName: string;
}

/** Plan slug that switches a seller to their own custom pricing (matches the server). */
const CUSTOM_PLAN_SLUG = "custom";

function formatPlan(plan: string): string {
  return plan.charAt(0).toUpperCase() + plan.slice(1);
}

export default function SellerPricingModal({ open, onClose, user, sellerName }: Props) {
  const userId = user.id;
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<B2cPricingItem | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [expandedRowKey, setExpandedRowKey] = useState<string | null>(null);

  const canUpdatePlan = useCan(PERMISSIONS.SELLER_UPDATE_PLAN);
  const canView = useCan(PERMISSIONS.SELLER_PRICING_VIEW);
  const canCreate = useCan(PERMISSIONS.SELLER_PRICING_CREATE);
  const canUpdate = useCan(PERMISSIONS.SELLER_PRICING_UPDATE);
  const canToggle = useCan(PERMISSIONS.SELLER_PRICING_TOGGLE);
  const canDelete = useCan(PERMISSIONS.SELLER_PRICING_DELETE);
  // CSV upload adds new couriers and overwrites existing ones, so the server needs both.
  const canImport = canCreate && canUpdate;

  const { data, isLoading } = useSellerPricing(userId, open && canView);
  const { data: zonesData } = useB2cZones({ limit: 250 });
  const { data: couriersData } = useCouriers({ limit: 250, businessType: "b2c" });
  const upsertPricing = useUpsertSellerPricing(userId);
  const togglePricing = useToggleSellerPricing(userId);
  const deletePricing = useDeleteSellerPricing(userId);

  // Memoised so the editor does not see a new (empty) list on every render while loading.
  const pricing = useMemo(() => data?.pricing ?? [], [data]);
  // Custom pricing is in use exactly when the seller is on the custom plan (Plan & Settlement tab).
  const enabled = user.plan === CUSTOM_PLAN_SLUG;
  const planName = formatPlan(user.plan ?? "basic");
  const allZones = zonesData?.zones ?? [];
  const sampleCourier = couriersData?.couriers?.[0];
  const hasActivePricing = pricing.some((p) => p.isActive !== false);

  function handleEdit(item: B2cPricingItem) {
    setEditingItem(item);
    setEditorOpen(true);
  }

  function handleCloseEditor() {
    setEditingItem(null);
    setEditorOpen(false);
  }

  function handleDelete(id: string) {
    deletePricing.mutate(id, {
      onSuccess: () => message.success("Custom pricing deleted"),
    });
  }

  function handleTogglePricing(record: B2cPricingItem) {
    togglePricing.mutate(record._id, {
      onSuccess: (result) => message.success(result.message),
    });
  }

  const columns: ResponsiveColumnsType<B2cPricingItem> = useMemo(() => [
    {
      title: "Courier",
      key: "courier",
      width: 200,
      render: (_, record) => (
        <span className="text-sm font-medium text-foreground">
          {record.courier?.name ?? "-"}
        </span>
      ),
    },
    {
      title: "Service Provider",
      key: "serviceProvider",
      mobileHidden: true,
      width: 140,
      render: (_, record) => {
        const slug = record.courier?.serviceProvider;
        if (!slug) return <span className="text-muted">—</span>;
        return <ServiceProviderBadge slug={slug} />;
      },
    },
    {
      title: "Mode",
      dataIndex: "mode",
      key: "mode",
      width: 70,
      render: (mode: string) => (
        <Tag color={mode === "air" ? "blue" : "green"} bordered={false}>
          {mode.charAt(0).toUpperCase() + mode.slice(1)}
        </Tag>
      ),
    },
    {
      title: "Slabs",
      key: "slabs",
      width: 240,
      render: (_, record) => {
        const slabs = record.weightSlabs ?? [];
        if (slabs.length === 0) return <span className="text-muted text-xs">—</span>;
        return <SlabsCell slabs={slabs} />;
      },
    },
    {
      title: "Other Charges",
      dataIndex: "otherCharges",
      key: "otherCharges",
      mobileHidden: true,
      width: 120,
      render: (v: number) => (
        <span className="text-sm text-foreground">{v}</span>
      ),
    },
    {
      title: "Zones",
      key: "zoneCount",
      width: 80,
      align: "center",
      render: (_, record) => (
        <span className="text-sm text-foreground">{record.zoneRates?.length ?? 0}</span>
      ),
    },
    {
      title: "Enabled",
      key: "enabled",
      width: 90,
      align: "center",
      fixed: "right",
      render: (_, record) => (
        <Switch
          size="small"
          disabled={!canToggle}
          checked={record.isActive !== false}
          loading={togglePricing.isPending && togglePricing.variables === record._id}
          onChange={() => handleTogglePricing(record)}
          aria-label={`Toggle ${record.courier?.name ?? "courier"} for this seller`}
        />
      ),
    },
    {
      title: "Action",
      key: "actions",
      width: 90,
      fixed: "right",
      align: "right",
      render: (_, record) => (
        <div className="flex items-center justify-end gap-1">
          {canUpdate && (
            <button
              className="p-1 rounded hover:bg-background transition-colors text-muted hover:text-foreground"
              onClick={() => handleEdit(record)}
            >
              <Pencil size={15} />
            </button>
          )}
          {canDelete && (
            <Popconfirm
              title="Delete pricing?"
              description="Remove this courier's custom pricing?"
              onConfirm={() => handleDelete(record._id)}
              okText="Delete"
              okButtonProps={{ danger: true }}
            >
              <button className="p-1 rounded hover:bg-background transition-colors text-muted hover:text-red-500">
                <Trash2 size={15} />
              </button>
            </Popconfirm>
          )}
        </div>
      ),
    },
  ], [togglePricing.isPending, togglePricing.variables, canUpdate, canToggle, canDelete]);

  const planTab = (
    <div className="space-y-4 pt-2">
      <UserPlanSettlementFields user={user} variant="labelled" />
      {enabled && (
        <Alert
          type="info"
          showIcon
          message="This seller is on the Custom plan, so B2C shipments are charged the rates set in the Custom Pricing tab."
        />
      )}
    </div>
  );

  const customPricingTab = (
    <div className="space-y-4 pt-2">
      {!enabled && (
        <Alert
          type="info"
          showIcon
          message={`This seller is on the ${planName} plan, so the rates below are saved but not used. Select the Custom plan in the Plan & Settlement tab to apply them.`}
        />
      )}

      {enabled && !isLoading && !hasActivePricing && (
        <Alert
          type="warning"
          showIcon
          message="This seller is on the Custom plan but no courier has active rates, so they cannot see or book any courier. Add pricing below or move them to another plan."
        />
      )}

      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-medium text-muted tabular-nums">
          {pricing.length} courier{pricing.length !== 1 ? "s" : ""} configured
        </span>
        <div className="flex items-center gap-2">
          {canImport && (
            <Button size="middle" icon={<UploadIcon size={14} />} onClick={() => setImportOpen(true)}>
              Upload CSV
            </Button>
          )}
          {canCreate && (
            <Button
              type="primary"
              size="middle"
              icon={<Plus size={14} />}
              onClick={() => setEditorOpen(true)}
            >
              Add Pricing
            </Button>
          )}
        </div>
      </div>

      <ResponsiveTable
        columns={columns}
        dataSource={pricing}
        rowKey="_id"
        size="middle"
        pagination={false}
        loading={isLoading}
        locale={{ emptyText: "No custom pricing configured for this seller yet" }}
        scroll={{ x: 1100 }}
        expandable={{
          expandedRowKeys: expandedRowKey ? [expandedRowKey] : [],
          onExpand: (expanded, record) =>
            setExpandedRowKey(expanded ? record._id : null),
          expandedRowRender: (record) => (
            <ZoneRatesDetail record={record} allZones={allZones} stackedZone />
          ),
        }}
        mobileCard={(record) => (
          <PricingMobileCard
            record={record}
            allZones={allZones}
            onEdit={canUpdate ? () => handleEdit(record) : undefined}
            onDelete={canDelete ? () => handleDelete(record._id) : undefined}
          />
        )}
      />
    </div>
  );

  return (
    <Modal
      title={`Plan & Pricing Settings — ${sellerName}`}
      open={open}
      onCancel={onClose}
      footer={null}
      width="98vw"
      style={{ maxWidth: 1280 }}
      destroyOnClose
    >
      <Tabs
        defaultActiveKey={canUpdatePlan ? "plan" : "custom-pricing"}
        items={[
          ...(canUpdatePlan
            ? [{ key: "plan", label: "Plan & Settlement", children: planTab }]
            : []),
          ...(canView
            ? [{ key: "custom-pricing", label: "Custom Pricing", children: customPricingTab }]
            : []),
        ]}
      />

      <AddPricingModal
        open={editorOpen}
        onClose={handleCloseEditor}
        editingItem={editingItem}
        custom={{
          pricing,
          saving: upsertPricing.isPending,
          onSave: (payload) => upsertPricing.mutateAsync(payload),
        }}
      />

      <ImportSellerPricingCsvModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        userId={userId}
        pricing={pricing}
        sampleCourier={sampleCourier}
        zoneCodes={allZones.filter((z) => z.isActive).map((z) => z.code)}
      />
    </Modal>
  );
}
