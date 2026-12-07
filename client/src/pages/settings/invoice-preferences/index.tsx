import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, BadgeCheck, CalendarClock, FileText, Loader2, ShieldAlert } from "lucide-react";
import { useBillingPreferences } from "@/queries/useBillingInvoice";

export default function InvoicePreferencesPage() {
  const navigate = useNavigate();
  const { data: preference, isLoading } = useBillingPreferences();
  const verified = preference?.gstVerification.status === "verified";

  if (isLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-2xl mx-auto space-y-6"
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate("/settings")}
          className="p-2 rounded-lg text-muted hover:text-foreground hover:bg-background-elevated"
          aria-label="Back to settings"
        >
          <ArrowLeft size={18} />
        </button>
        <FileText size={20} className="text-primary" />
        <h1 className="text-xl font-bold text-foreground">Invoice Preferences</h1>
      </div>

      <div className="border border-border-light bg-background-elevated rounded-lg overflow-hidden">
        <div className="p-5 border-b border-border-light">
          <div className="flex items-start gap-3">
            {verified ? (
              <BadgeCheck className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                GST status: {verified ? "Verified" : preference?.gstVerification.status === "failed" ? "Failed" : "Skipped"}
              </p>
              {preference?.gstVerification.gstin && (
                <p className="text-xs text-muted mt-1 font-mono">{preference.gstVerification.gstin}</p>
              )}
              {(preference?.gstVerification.tradeName || preference?.gstVerification.legalName) && (
                <p className="text-xs text-muted mt-1">
                  {preference.gstVerification.tradeName || preference.gstVerification.legalName}
                  {preference.gstVerification.taxpayerStatus ? ` - ${preference.gstVerification.taxpayerStatus}` : ""}
                </p>
              )}
              {!verified && (
                <p className="text-xs text-amber-700 mt-2">
                  Submit and verify your GSTIN in KYC so it is printed on your invoices.
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="p-5 flex items-start gap-3">
          <CalendarClock className="w-5 h-5 text-primary mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-foreground">Monthly invoices</p>
            <p className="text-xs text-muted mt-1">
              One invoice for the previous month is issued automatically at 11 AM on the 1st of every month, and you can generate one
              for any date range from the Billing page. Each carries your business name, address, GSTIN
              and other KYC details as they stand when it is issued.
            </p>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
