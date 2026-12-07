import { useState, useEffect } from "react";
import { Select, InputNumber, Button, Form, Collapse, message } from "antd";
import { Save, Plus, Trash2 } from "lucide-react";
import IconButton from "@/components/common/IconButton";
import { Skeleton, SkeletonText } from "@/components/common/Skeleton";
import { useB2bAdditionalCharges, useUpsertB2bAdditionalCharges } from "../queries";
import { useCouriers } from "@/features/couriers/queries";

const PLAN_OPTIONS = [
  { label: "Basic", value: "basic" },
  { label: "Gold", value: "gold" },
  { label: "Platinum", value: "platinum" },
  { label: "Diamond", value: "diamond" },
];

export default function AdditionalChargesTab() {
  const [selectedCourier, setSelectedCourier] = useState<string>();
  const [selectedPlan, setSelectedPlan] = useState<string>("basic");
  const [form] = Form.useForm();

  const { data: couriersData } = useCouriers();
  const couriers = (couriersData?.couriers ?? []).filter((c: { businessType: string[] }) =>
    c.businessType?.includes("b2b"),
  );

  const { data, isLoading: chargesLoading } = useB2bAdditionalCharges({ courier: selectedCourier, plan: selectedPlan });
  const upsertCharges = useUpsertB2bAdditionalCharges();

  const charges = data?.data ?? [];
  const currentCharge = charges[0];

  useEffect(() => {
    if (currentCharge) {
      form.setFieldsValue({ ...currentCharge, plan: currentCharge.plan ?? selectedPlan });
    } else {
      form.resetFields();
      form.setFieldsValue({ plan: selectedPlan });
    }
  }, [currentCharge, form, selectedPlan]);

  async function handleSave() {
    if (!selectedCourier) {
      message.warning("Select a courier first");
      return;
    }
    const values = await form.validateFields();
    const courier = couriers.find((c: { id: string }) => c.id === selectedCourier);
    const plan = values.plan || selectedPlan || "basic";
    await upsertCharges.mutateAsync({
      ...values,
      courier: selectedCourier,
      plan,
      serviceProvider: courier?.serviceProvider ?? "",
    });
    setSelectedPlan(plan);
    message.success("Charges saved");
  }

  const collapseItems = [
    {
      key: "base",
      label: "Base Charges",
      children: (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-3">
          <Form.Item name="awbCharges" label="AWB Charges (₹)">
            <InputNumber min={0} step={1} className="w-full" />
          </Form.Item>
          <Form.Item name="minimumChargeableWeight" label="Min Chargeable Weight (gm)">
            <InputNumber min={0} step={0.5} className="w-full" />
          </Form.Item>
          <Form.Item name="minimumChargeableAmount" label="Min Chargeable Amount (₹)">
            <InputNumber min={0} step={1} className="w-full" />
          </Form.Item>
        </div>
      ),
    },
    {
      key: "cod",
      label: "COD & ROV / Insurance",
      children: (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-3">
          <Form.Item name="codChargesFlat" label="COD Flat (₹)">
            <InputNumber min={0} className="w-full" />
          </Form.Item>
          <Form.Item name="codPercent" label="COD (%)">
            <InputNumber min={0} max={100} step={0.1} className="w-full" />
          </Form.Item>
          <Form.Item name="codMinimum" label="COD Minimum (₹)">
            <InputNumber min={0} className="w-full" />
          </Form.Item>
          <Form.Item name="rovPercent" label="ROV (%)">
            <InputNumber min={0} max={100} step={0.1} className="w-full" />
          </Form.Item>
          <Form.Item name="rovMinimum" label="ROV Minimum (₹)">
            <InputNumber min={0} className="w-full" />
          </Form.Item>
        </div>
      ),
    },
    {
      key: "handling",
      label: "Handling Charges",
      children: (
        <Form.List name="handlingCharges">
          {(fields, { add, remove }) => (
            <div className="space-y-2">
              {fields.map(({ key, name, ...restField }) => (
                <div key={key} className="flex flex-col sm:flex-row sm:gap-3 sm:items-end border-b sm:border-0 border-border-light/60 pb-2 sm:pb-0">
                  <Form.Item {...restField} name={[name, "minWeight"]} label="Min Weight (gm)" className="flex-1 mb-2 sm:mb-6">
                    <InputNumber min={0} className="w-full" />
                  </Form.Item>
                  <Form.Item {...restField} name={[name, "maxWeight"]} label="Max Weight (gm)" className="flex-1 mb-2 sm:mb-6">
                    <InputNumber min={0} className="w-full" />
                  </Form.Item>
                  <Form.Item {...restField} name={[name, "charge"]} label="Charge (₹)" className="flex-1 mb-2 sm:mb-6">
                    <InputNumber min={0} className="w-full" />
                  </Form.Item>
                  <Button danger icon={<Trash2 size={14} />} onClick={() => remove(name)} className="self-end sm:self-auto sm:mb-6" />
                </div>
              ))}
              <IconButton size="sm" icon={<Plus size={15} />} label="Add tier" onClick={() => add({ minWeight: 0, maxWeight: 100, charge: 0 })} />
            </div>
          )}
        </Form.List>
      ),
    },
    {
      key: "oda",
      label: "ODA & CSD & Mall",
      children: (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-3">
          <Form.Item name="odaChargesFlat" label="ODA Flat (₹)">
            <InputNumber min={0} className="w-full" />
          </Form.Item>
          <Form.Item name="odaChargesPerGm" label="ODA Per gm (₹)">
            <InputNumber min={0} step={0.5} className="w-full" />
          </Form.Item>
          <Form.Item name="csdCharges" label="CSD Charges (₹)">
            <InputNumber min={0} className="w-full" />
          </Form.Item>
          <Form.Item name="mallDeliveryCharges" label="Mall Delivery (₹)">
            <InputNumber min={0} className="w-full" />
          </Form.Item>
        </div>
      ),
    },
    {
      key: "surcharges",
      label: "Fuel Surcharge & Green Tax",
      children: (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-3">
          <Form.Item name="fuelSurchargePercent" label="Fuel Surcharge (%)">
            <InputNumber min={0} max={100} step={0.5} className="w-full" />
          </Form.Item>
          <Form.Item name="greenTax" label="Green Tax (₹)">
            <InputNumber min={0} className="w-full" />
          </Form.Item>
        </div>
      ),
    },
    {
      key: "demurrage",
      label: "Storage & Demurrage",
      children: (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-3">
          <Form.Item name="demurrageFreeHours" label="Free Storage (hours)">
            <InputNumber min={0} className="w-full" />
          </Form.Item>
          <Form.Item name="demurragePerHour" label="Demurrage/hour (₹)">
            <InputNumber min={0} step={0.5} className="w-full" />
          </Form.Item>
          <Form.Item name="demurrageMaxDays" label="Max Days">
            <InputNumber min={0} className="w-full" />
          </Form.Item>
        </div>
      ),
    },
    {
      key: "special",
      label: "Special Delivery",
      children: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
          <Form.Item name="timeSpecificDeliveryCharge" label="Time-Specific Delivery (₹)">
            <InputNumber min={0} className="w-full" />
          </Form.Item>
          <Form.Item name="holidayPickupCharge" label="Holiday Pickup (₹)">
            <InputNumber min={0} className="w-full" />
          </Form.Item>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-3">
        <Select
          showSearch
          placeholder="Select courier"
          value={selectedCourier}
          onChange={setSelectedCourier}
          allowClear
          className="w-full sm:w-60"
          optionFilterProp="label"
          options={couriers.map((c: { id: string; name: string }) => ({ label: c.name, value: c.id }))}
        />
        <Select
          placeholder="Plan"
          value={selectedPlan}
          onChange={(v) => setSelectedPlan(v)}
          className="w-full sm:w-36"
          options={PLAN_OPTIONS}
        />
        <div className="sm:ml-auto">
          <IconButton
            variant="primary"
            icon={<Save size={18} />}
            label={selectedCourier ? "Save charges" : "Select a courier to save"}
            onClick={handleSave}
            loading={upsertCharges.isPending}
            disabled={!selectedCourier}
          />
        </div>
      </div>

      {selectedCourier && chargesLoading ? (
        // Shimmer shaped like the charge sections while this courier/plan loads
        <div className="space-y-3" aria-busy="true" aria-label="Loading charges">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="rounded-lg border border-border-light p-4 space-y-3">
              <Skeleton className="h-4 w-32 rounded" />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {Array.from({ length: 3 }, (_, j) => (
                  <div key={j} className="space-y-1.5">
                    <SkeletonText className="w-20" />
                    <Skeleton className="h-8 w-full rounded-md" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : selectedCourier ? (
        <Form form={form} layout="vertical" initialValues={{ plan: selectedPlan }}>
          <Form.Item name="plan" hidden>
            <Select options={PLAN_OPTIONS} />
          </Form.Item>
          <Collapse items={collapseItems} defaultActiveKey={["base", "cod"]} />
        </Form>
      ) : (
        <div className="text-center py-12 text-foreground/50">
          Select a courier to configure additional charges
        </div>
      )}
    </div>
  );
}
