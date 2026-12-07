import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button, DatePicker, message } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { ArrowUpFromLine, Download, FileDown, Percent, ShoppingCart, type LucideIcon } from "lucide-react";
import { PANEL, SectionLabel } from "@/components/finance/FinanceCards";
import FinanceSubHeader from "@/components/finance/FinanceSubHeader";
import { salesPurchaseApi } from "../api";
import type { DateRange } from "../types";
import { BACK } from "../shared";

type Kind = "sales" | "purchases" | "gst";

const FILES: { kind: Kind; icon: LucideIcon; title: string; detail: string }[] = [
  {
    kind: "sales",
    icon: ArrowUpFromLine,
    title: "Sales Register",
    detail: "Every seller invoice: GSTIN, state, taxable, nil-rated, CGST/SGST/IGST, total and payment status, plus a summary sheet.",
  },
  {
    kind: "purchases",
    icon: ShoppingCart,
    title: "Purchase Register",
    detail: "Courier bills and posted vendor bills on separate sheets: GSTIN, invoice no., taxable, GST split, ITC, paid and unpaid.",
  },
  {
    kind: "gst",
    icon: Percent,
    title: "GST Summary",
    detail: "Month-wise output vs input GST, registered/unregistered split, nil-rated sales, eligible ITC and net GST.",
  },
];

/** A month picker defaulting to last month, the one usually being closed. */
export default function CaExportPage() {
  const [params] = useSearchParams();
  const initial = params.get("dateFrom") ? dayjs(params.get("dateFrom")!) : dayjs().subtract(1, "month");
  const [month, setMonth] = useState<Dayjs>(initial.startOf("month"));
  const [busy, setBusy] = useState<Kind | "all" | null>(null);

  const range: DateRange = {
    dateFrom: month.startOf("month").format("YYYY-MM-DD"),
    dateTo: month.endOf("month").format("YYYY-MM-DD"),
  };

  const run = async (kind: Kind) => {
    if (kind === "sales") await salesPurchaseApi.exportSales(range);
    else if (kind === "purchases") await salesPurchaseApi.exportPurchases(range);
    else await salesPurchaseApi.exportGstSummary(range);
  };

  const download = async (kind: Kind | "all") => {
    setBusy(kind);
    try {
      if (kind === "all") {
        for (const f of FILES) await run(f.kind);
      } else {
        await run(kind);
      }
    } catch {
      message.error("Export failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <FinanceSubHeader
        {...BACK}
        icon={FileDown}
        title="CA Export"
        subtitle="Month-end files for your chartered accountant"
        right={
          <>
            <DatePicker
              picker="month"
              value={month}
              onChange={(d) => d && setMonth(d.startOf("month"))}
              allowClear={false}
              format="MMMM YYYY"
              disabledDate={(d) => d.isAfter(dayjs(), "month")}
            />
            <Button type="primary" icon={<Download size={14} />} loading={busy === "all"} onClick={() => download("all")}>
              Download all 3
            </Button>
          </>
        }
      />

      <section>
        <SectionLabel>{month.format("MMMM YYYY")}</SectionLabel>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {FILES.map((f, i) => (
            <div key={f.kind} className={`${PANEL} p-4 flex flex-col gap-3`}>
              <div className="flex items-center gap-3">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                    i % 2 === 1
                      ? "bg-[#ead8bc] text-[#57201a] dark:bg-[#3d2e1c] dark:text-[#dfad73]"
                      : "bg-[#d8e2cb] text-[#1e3011] dark:bg-[#2c3b20] dark:text-[#a8cf8d]"
                  }`}
                >
                  <f.icon size={17} />
                </div>
                <div className="text-sm font-bold text-foreground">{f.title}</div>
              </div>
              <p className="text-xs text-muted leading-snug flex-1">{f.detail}</p>
              <Button icon={<Download size={14} />} loading={busy === f.kind} disabled={busy === "all"} onClick={() => download(f.kind)}>
                Download Excel
              </Button>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted mt-3">
          Excel (.xlsx) files with a summary sheet, colour-coded payment status and live totals; they also open in Google Sheets. "Download all 3" saves three separate files; your browser may ask once to allow
          multiple downloads.
        </p>
      </section>
    </div>
  );
}
