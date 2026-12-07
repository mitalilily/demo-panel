import { useEffect } from "react";
import { Button, Form, InputNumber, Modal, Select, Space, message } from "antd";
import { Plus, Trash2 } from "lucide-react";
import { useUpsertCourierCost } from "../queries";
import type { CourierCostConfig, UpsertCourierCostPayload } from "../types";
import { B2C_ZONES } from "../types";

const ZONE_LABELS: Record<string, string> = {
  WITHIN_CITY: "Within City",
  WITHIN_REGION: "Within Region",
  METRO_TO_METRO: "Metro → Metro",
  ROI: "Rest of India",
  SPECIAL_ZONE: "Special Zone",
};

const ZONE_OPTIONS = [
  { value: null, label: "All Zones (universal)" },
  ...B2C_ZONES.map((z) => ({ value: z, label: ZONE_LABELS[z] })),
];

interface Props {
  open: boolean;
  serviceProvider: string;
  courierName: string;
  existing: CourierCostConfig | null;
  onClose: () => void;
}

interface SlabFormValue {
  maxGrams: number;
  zone: string | null;
  forward: number;
  rto: number;
}

interface FormValues {
  slabs: SlabFormValue[];
  codFlat: number;
  codPercent: number;
  gstPercent: number;
}

export default function CostFormModal({ open, serviceProvider, courierName, existing, onClose }: Props) {
  const [form] = Form.useForm<FormValues>();
  const mutation = useUpsertCourierCost();
  const isEdit = !!existing;

  useEffect(() => {
    if (!open) return;
    if (existing) {
      form.setFieldsValue({
        slabs: existing.slabs.map((s) => ({ ...s, zone: s.zone ?? null })),
        codFlat: existing.cod.flat,
        codPercent: existing.cod.percent,
        gstPercent: existing.gstPercent ?? 18,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({
        slabs: [{ maxGrams: 500, zone: null, forward: 0, rto: 0 }],
        codFlat: 0,
        codPercent: 0,
        gstPercent: 18,
      });
    }
  }, [open, existing, form]);

  const handleSubmit = async (values: FormValues) => {
    const payload: UpsertCourierCostPayload = {
      slabs: values.slabs.map((s) => ({
        maxGrams: s.maxGrams,
        zone: (s.zone ?? undefined) as UpsertCourierCostPayload["slabs"][number]["zone"],
        forward: s.forward,
        rto: s.rto,
      })),
      cod: {
        flat: values.codFlat ?? 0,
        percent: values.codPercent ?? 0,
      },
      gstPercent: values.gstPercent ?? 18,
    };

    try {
      await mutation.mutateAsync({ serviceProvider, payload });
      message.success(`Cost config ${isEdit ? "updated" : "saved"} for ${courierName}`);
      onClose();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Failed to save";
      message.error(msg);
    }
  };

  return (
    <Modal
      open={open}
      title={
        <div>
          <div>{isEdit ? "Edit Cost Config" : "Set Cost Config"}</div>
          <div className="text-sm font-normal text-muted font-mono">{serviceProvider}</div>
        </div>
      }
      onCancel={onClose}
      footer={null}
      width={720}
      destroyOnClose
    >
      <p className="text-sm text-muted mb-4">
        Configuring costs for <strong>{courierName}</strong>. Use "All Zones" for a flat rate, or add one row per zone for zone-based pricing.
      </p>

      <Form form={form} layout="vertical" onFinish={handleSubmit}>
        <div className="mb-2 font-medium text-sm">Weight Slabs</div>
        <Form.List
          name="slabs"
          rules={[{ validator: async (_, v) => { if (!v?.length) return Promise.reject("Add at least one slab"); } }]}
        >
          {(fields, { add, remove }, { errors }) => (
            <div className="space-y-2">
              {/* Header row */}
              <div className="grid grid-cols-[160px_140px_140px_140px_32px] gap-2 text-xs text-muted px-1">
                <span>Zone</span>
                <span>Max Weight</span>
                <span>Forward ₹</span>
                <span>RTO ₹</span>
                <span />
              </div>

              {fields.map(({ key, name }) => (
                <div key={key} className="grid grid-cols-[160px_140px_140px_140px_32px] gap-2 items-center">
                  <Form.Item name={[name, "zone"]} className="mb-0">
                    <Select options={ZONE_OPTIONS} placeholder="All Zones" style={{ width: "100%" }} />
                  </Form.Item>
                  <Form.Item name={[name, "maxGrams"]} rules={[{ required: true, message: "Required" }]} className="mb-0">
                    <InputNumber min={1} placeholder="Max grams" addonAfter="g" style={{ width: "100%" }} />
                  </Form.Item>
                  <Form.Item name={[name, "forward"]} rules={[{ required: true, message: "Required" }]} className="mb-0">
                    <InputNumber min={0} step={0.5} placeholder="0" addonBefore="₹" style={{ width: "100%" }} />
                  </Form.Item>
                  <Form.Item name={[name, "rto"]} rules={[{ required: true, message: "Required" }]} className="mb-0">
                    <InputNumber min={0} step={0.5} placeholder="0" addonBefore="₹" style={{ width: "100%" }} />
                  </Form.Item>
                  <Button
                    type="text"
                    danger
                    icon={<Trash2 size={14} />}
                    onClick={() => remove(name)}
                    disabled={fields.length <= 1}
                    className="mb-0"
                  />
                </div>
              ))}

              <Button
                type="dashed"
                onClick={() => add({ maxGrams: undefined, zone: null, forward: 0, rto: 0 })}
                icon={<Plus size={14} />}
                block
              >
                Add Slab
              </Button>
              <Form.ErrorList errors={errors} />
              <p className="text-xs text-muted">
                Max weight in grams (e.g. 500 = ≤500g, 1000 = ≤1kg). Slabs are sorted automatically.
                "All Zones" rows are used as fallback when no zone-specific row matches.
              </p>
            </div>
          )}
        </Form.List>

        <div className="mt-4 mb-2 font-medium text-sm">COD Collection Fee</div>
        <Space>
          <Form.Item label="Flat (₹)" name="codFlat" className="mb-0">
            <InputNumber min={0} step={0.5} placeholder="0" style={{ width: 130 }} />
          </Form.Item>
          <Form.Item label="Percent (%)" name="codPercent" className="mb-0">
            <InputNumber min={0} max={100} step={0.1} placeholder="0" style={{ width: 130 }} />
          </Form.Item>
        </Space>
        <p className="text-xs text-muted mb-4">
          Higher of flat or percent is charged. Set both to 0 if no COD fee applies.
        </p>

        <div className="mt-4 mb-2 font-medium text-sm">GST Rate</div>
        <Form.Item
          label="GST (%)"
          name="gstPercent"
          rules={[{ required: true, message: "Required" }]}
          className="mb-0"
        >
          <InputNumber min={0} max={100} step={0.5} placeholder="18" addonAfter="%" style={{ width: 160 }} />
        </Form.Item>
        <p className="text-xs text-muted mt-1 mb-4">
          GST the courier charges us. Applied on top of the slab rate when computing expected cost in P&L.
          Most couriers charge 18%.
        </p>

        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="primary" htmlType="submit" loading={mutation.isPending}>
            {isEdit ? "Update" : "Save"}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
