import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, InputNumber, Switch } from "antd";
import { ArrowLeft, Bell, Mail, Save, Scale } from "lucide-react";
import { useUpdateWeightAuditSettings, useWeightAuditSettings } from "@/queries/useWeightDiscrepancies";

export function WeightAuditSettingsPage() {
  const navigate = useNavigate();
  const { data } = useWeightAuditSettings();
  const updateSettings = useUpdateWeightAuditSettings();
  const [form, setForm] = useState({
    autoAcceptEnabled: false,
    autoAcceptThresholdKg: 0.5,
    notifyLargeDiscrepancies: true,
    largeDiscrepancyThresholdKg: 0.5,
    dailySummary: false,
    weeklyReport: true,
  });

  useEffect(() => {
    if (!data) return;
    setForm({
      autoAcceptEnabled: data.autoAcceptEnabled,
      autoAcceptThresholdKg: data.autoAcceptThresholdKg,
      notifyLargeDiscrepancies: data.notifyLargeDiscrepancies,
      largeDiscrepancyThresholdKg: data.largeDiscrepancyThresholdKg,
      dailySummary: data.dailySummary,
      weeklyReport: data.weeklyReport,
    });
  }, [data]);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2"><Scale size={22} /> Weight Audit Rules</h1>
          <p className="text-sm text-muted mt-1">Control how small discrepancies, alerts, and reports are handled.</p>
        </div>
        <Button icon={<ArrowLeft size={14} />} onClick={() => navigate("/reconciliation/weight")}>Back to Weight Reconciliation</Button>
      </div>

      <section className="rounded-2xl border border-border-light bg-background-elevated p-5 shadow-sm space-y-5">
        <div className="flex items-start justify-between gap-4 rounded-xl bg-background p-4">
          <div>
            <h2 className="text-base font-semibold text-primary flex items-center gap-2"><Scale size={18} /> Auto Accept Small Differences</h2>
            <p className="text-sm text-muted mt-1">Automatically accept low-value weight differences below your threshold.</p>
          </div>
          <Switch checked={form.autoAcceptEnabled} onChange={(v) => setForm((p) => ({ ...p, autoAcceptEnabled: v }))} />
        </div>
        <div>
          <label className="text-sm font-semibold text-primary">Auto Accept Threshold (gm)</label>
          <InputNumber className="w-full mt-2" min={0} step={0.1} value={form.autoAcceptThresholdKg} onChange={(v) => setForm((p) => ({ ...p, autoAcceptThresholdKg: Number(v ?? 0) }))} />
          <p className="text-xs text-muted mt-2">Differences up to this value can be accepted automatically.</p>
        </div>
        <div className="border-t border-border-light pt-5">
          <div className="flex items-start justify-between gap-4 rounded-xl bg-background p-4">
            <div>
              <h2 className="text-base font-semibold text-primary flex items-center gap-2"><Bell size={18} /> Notify on Large Discrepancies</h2>
              <p className="text-sm text-muted mt-1">Get priority alerts for significant courier weight differences.</p>
            </div>
            <Switch checked={form.notifyLargeDiscrepancies} onChange={(v) => setForm((p) => ({ ...p, notifyLargeDiscrepancies: v }))} />
          </div>
          <label className="text-sm font-semibold text-primary block mt-5">Large Discrepancy Threshold (gm)</label>
          <InputNumber className="w-full mt-2" min={0} step={0.1} value={form.largeDiscrepancyThresholdKg} onChange={(v) => setForm((p) => ({ ...p, largeDiscrepancyThresholdKg: Number(v ?? 0) }))} />
          <p className="text-xs text-muted mt-2">Send priority alert if weight difference exceeds this value.</p>
        </div>
      </section>

      <section className="rounded-2xl border border-border-light bg-background-elevated p-5 shadow-sm space-y-5">
        <div>
          <h2 className="text-lg font-bold text-primary flex items-center gap-2"><Mail size={19} /> Email Reports</h2>
          <p className="text-sm text-muted mt-1">Receive regular email summaries of weight reconciliation activities.</p>
        </div>
        <div className="flex items-center justify-between gap-4 rounded-xl bg-background p-4">
          <div>
            <h3 className="font-semibold text-primary">Daily Summary</h3>
            <p className="text-sm text-muted">Receive a daily email with all weight discrepancies.</p>
          </div>
          <Switch checked={form.dailySummary} onChange={(v) => setForm((p) => ({ ...p, dailySummary: v }))} />
        </div>
        <div className="flex items-center justify-between gap-4 rounded-xl bg-background p-4">
          <div>
            <h3 className="font-semibold text-primary">Weekly Report</h3>
            <p className="text-sm text-muted">Receive a comprehensive weekly report with analytics.</p>
          </div>
          <Switch checked={form.weeklyReport} onChange={(v) => setForm((p) => ({ ...p, weeklyReport: v }))} />
        </div>
      </section>

      <div className="flex justify-end gap-3">
        <Button onClick={() => navigate("/reconciliation/weight")}>Cancel</Button>
        <Button type="primary" icon={<Save size={14} />} loading={updateSettings.isPending} onClick={() => updateSettings.mutate(form)}>Save Settings</Button>
      </div>
    </div>
  );
}
