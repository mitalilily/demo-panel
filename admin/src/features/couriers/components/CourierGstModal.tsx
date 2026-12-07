import { useEffect, useState } from "react";
import { Button, Input, Modal, Spin, Tag, message } from "antd";
import { regex } from "@/lib/constants";
import { useCourierTaxProfiles, useSaveCourierTaxProfile } from "@/features/sales-purchases/queries";
import type { CourierTaxProfile } from "@/features/sales-purchases/types";

type Draft = Pick<CourierTaxProfile, "legalName" | "gstin" | "state">;

/** One row per courier company; every service variant (xpressbees_1kg, …) shares it. */
export default function CourierGstModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, isLoading } = useCourierTaxProfiles(open);
  const save = useSaveCourierTaxProfile();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  useEffect(() => {
    if (!data) return;
    setDrafts(Object.fromEntries(data.profiles.map((p) => [p.courierSlug, { legalName: p.legalName, gstin: p.gstin, state: p.state }])));
  }, [data]);

  const set = (slug: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [slug]: { ...d[slug], ...patch } }));

  const dirty = (p: CourierTaxProfile) => {
    const d = drafts[p.courierSlug];
    return !!d && (d.legalName !== p.legalName || d.gstin !== p.gstin || d.state !== p.state);
  };

  const onSave = (p: CourierTaxProfile) => {
    const d = drafts[p.courierSlug];
    if (d.gstin && !regex.gstin.test(d.gstin)) {
      message.error(`${p.displayName}: GSTIN is not a valid 15-character GSTIN`);
      return;
    }
    save.mutate({ slug: p.courierSlug, ...d }, { onSuccess: () => message.success(`${p.displayName} saved`) });
  };

  return (
    <Modal open={open} onCancel={onClose} footer={null} width={860} title="Courier GST details" destroyOnClose>
      <p className="text-xs text-muted mb-4">
        Your CA needs each courier's legal name and GSTIN on purchase bills. Enter them once per courier company; they show on every bill
        in the Purchase Register.
      </p>
      {isLoading ? (
        <div className="py-10 flex justify-center">
          <Spin />
        </div>
      ) : (
        <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
          <div className="hidden md:grid grid-cols-[140px_1fr_170px_130px_80px] gap-2 text-xs font-medium text-muted px-1">
            <span>Courier</span>
            <span>Legal name</span>
            <span>GSTIN</span>
            <span>State</span>
            <span />
          </div>
          {(data?.profiles ?? []).map((p) => {
            const d = drafts[p.courierSlug] ?? { legalName: "", gstin: "", state: "" };
            const invalid = !!d.gstin && !regex.gstin.test(d.gstin);
            return (
              <div
                key={p.courierSlug}
                className="grid grid-cols-1 md:grid-cols-[140px_1fr_170px_130px_80px] gap-2 items-center rounded-lg border border-border-light p-2"
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium">{p.displayName}</span>
                  {!p.gstin && <Tag color="red" className="!m-0 !text-xs">No GSTIN</Tag>}
                </div>
                <Input
                  size="small"
                  value={d.legalName}
                  onChange={(e) => set(p.courierSlug, { legalName: e.target.value })}
                  placeholder="e.g. Shadowfax Technologies Pvt Ltd"
                />
                <Input
                  size="small"
                  value={d.gstin}
                  onChange={(e) => set(p.courierSlug, { gstin: e.target.value.toUpperCase().trim() })}
                  placeholder="22AAAAA0000A1Z5"
                  maxLength={15}
                  status={invalid ? "error" : undefined}
                  className="font-mono"
                />
                <Input size="small" value={d.state} onChange={(e) => set(p.courierSlug, { state: e.target.value })} placeholder="State" />
                <Button
                  size="small"
                  type="primary"
                  disabled={!dirty(p) || invalid}
                  loading={save.isPending && save.variables?.slug === p.courierSlug}
                  onClick={() => onSave(p)}
                >
                  Save
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
