import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarClock, Check, Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { message } from "antd";
import { codRemittanceApi, type CodPayoutCycle } from "@/lib/codRemittanceApi";

const QUERY_KEY = ["cod-remittance", "payout-cycles"] as const;

function cycleSubtitle(cycle: CodPayoutCycle) {
  if (cycle.daysAfterDelivery === 0) return cycle.description || "Custom payout cycle configured by admin";
  return cycle.description || `COD payout is processed ${cycle.daysAfterDelivery} day${cycle.daysAfterDelivery === 1 ? "" : "s"} after collection`;
}

export default function CodCycleSettingsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedCycleId, setSelectedCycleId] = useState<string>("");

  const { data: cyclesData, isLoading: cyclesLoading } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: codRemittanceApi.listPayoutCycles,
  });

  const { data: preferenceData, isLoading: preferenceLoading } = useQuery({
    queryKey: [...QUERY_KEY, "preference"],
    queryFn: codRemittanceApi.getPayoutPreference,
  });

  useEffect(() => {
    if (preferenceData?.cycleId) setSelectedCycleId(preferenceData.cycleId);
  }, [preferenceData?.cycleId]);

  const cycles = cyclesData?.cycles ?? [];
  const selectedCycle = useMemo(
    () => cycles.find((cycle) => cycle._id === selectedCycleId),
    [cycles, selectedCycleId],
  );

  const savePreference = useMutation({
    mutationFn: codRemittanceApi.updatePayoutPreference,
    onSuccess: () => {
      message.success("COD payout cycle saved");
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ["cod-remittance"] });
    },
    onError: (err: Error) => message.error(err.message || "Could not save COD cycle"),
  });

  const loading = cyclesLoading || preferenceLoading;

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-0">
      <div className="flex items-center gap-3 sm:gap-4 mb-5 sm:mb-6 animate-fade-in-up">
        <button
          type="button"
          onClick={() => navigate("/settings")}
          className="w-9 h-9 rounded-lg flex items-center justify-center text-muted hover:text-primary hover:bg-primary/[0.06] transition-all"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center">
            <CalendarClock className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-foreground">COD Payout Cycle</h1>
            <p className="text-xs sm:text-xs text-muted">Choose when you prefer to receive COD remittance payouts</p>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-6 h-6 text-primary animate-spin" />
        </div>
      ) : (
        <div className="rounded-2xl border border-border-light bg-background-elevated p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {cycles.map((cycle) => {
              const selected = selectedCycleId === cycle._id;
              return (
                <button
                  key={cycle._id}
                  type="button"
                  onClick={() => setSelectedCycleId(cycle._id)}
                  className={`text-left rounded-xl border p-4 transition-all ${
                    selected
                      ? "border-primary bg-primary/[0.06] shadow-sm"
                      : "border-border-light bg-background hover:border-primary/30"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-foreground">{cycle.name}</p>
                      <p className="mt-1 text-xs leading-relaxed text-muted">{cycleSubtitle(cycle)}</p>
                    </div>
                    <span className={`h-6 w-6 rounded-full border flex items-center justify-center shrink-0 ${
                      selected ? "bg-primary border-primary text-white" : "border-border-light text-transparent"
                    }`}>
                      <Check size={14} />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-border-light pt-4">
            <p className="text-xs text-muted">
              Selected cycle: <span className="font-semibold text-foreground">{selectedCycle?.name || "None"}</span>
            </p>
            <button
              type="button"
              disabled={!selectedCycleId || savePreference.isPending}
              onClick={() => savePreference.mutate(selectedCycleId)}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary-hover disabled:opacity-60 transition-all"
            >
              {savePreference.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Save Preference
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
