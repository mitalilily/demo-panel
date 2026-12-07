import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, Select } from "antd";
import { useCouriers } from "@/features/couriers/queries";
import PincodesTab from "./components/PincodesTab";
import CreateOrderTab from "./components/CreateOrderTab";

export default function ManualServiceabilityPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedCourier, setSelectedCourier] = useState<string | undefined>(
    searchParams.get("courierId") ?? undefined,
  );

  const initialTab = searchParams.get("tab") ?? "pincodes";
  const [activeTab, setActiveTab] = useState(initialTab);

  // Sync URL param on change
  useEffect(() => {
    const params: Record<string, string> = {};
    if (selectedCourier) params.courierId = selectedCourier;
    if (activeTab !== "pincodes") params.tab = activeTab;
    setSearchParams(params, { replace: true });
  }, [selectedCourier, activeTab, setSearchParams]);

  const { data: couriersData, isLoading: couriersLoading } = useCouriers({
    courierType: "manual",
    limit: 250,
  });

  const manualCouriers = couriersData?.couriers ?? [];

  return (
    <div className="space-y-4">
      {/* Courier Selector */}
      <div className="bg-background-elevated border border-border-light rounded-xl px-5 py-4">
        <div className="flex items-center gap-4">
          <div className="flex-1 max-w-sm">
            <label className="block text-xs font-medium text-muted mb-1.5">
              Select Manual Courier
            </label>
            <Select
              showSearch
              placeholder="Choose a manual courier..."
              value={selectedCourier}
              onChange={(val) => setSelectedCourier(val)}
              className="w-full"
              allowClear
              loading={couriersLoading}
              filterOption={(input, option) =>
                (option?.label ?? "")
                  .toLowerCase()
                  .includes(input.toLowerCase())
              }
              options={manualCouriers.map((c) => ({
                label: c.name,
                value: c.id,
              }))}
            />
          </div>
          {selectedCourier && (
            <div className="text-sm text-muted pt-5">
              Configure pincodes, rates, and create orders for this courier.
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      {selectedCourier ? (
        <div className="bg-background-elevated border border-border-light rounded-xl px-5 py-4">
          <Tabs
            activeKey={activeTab}
            onChange={setActiveTab}
            items={[
              {
                key: "pincodes",
                label: "Serviceable Pincodes",
                children: <PincodesTab courierId={selectedCourier} />,
              },
              {
                key: "orders",
                label: "Create Order",
                children: <CreateOrderTab courierId={selectedCourier} />,
              },
            ]}
          />
        </div>
      ) : (
        <div className="bg-background-elevated border border-border-light rounded-xl px-5 py-16 text-center">
          <p className="text-muted text-sm">
            Select a manual courier above to configure serviceability.
          </p>
        </div>
      )}
    </div>
  );
}
