import { useState } from "react";
import { InputNumber, Segmented, Select } from "antd";
import { formatCurrency } from "@/lib/utils";
import { PANEL } from "@/components/finance/FinanceCards";

const RATES = [0, 5, 12, 18, 28];
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Splits an amount into taxable value + GST, inclusive or exclusive. Nothing is saved. */
export default function InvoiceCalculator() {
  const [kind, setKind] = useState<"sales" | "purchase">("sales");
  const [amount, setAmount] = useState<number | null>(11800);
  const [rate, setRate] = useState(18);
  const [inclusive, setInclusive] = useState(true);
  const [interState, setInterState] = useState(false);

  const entered = amount && amount > 0 ? amount : 0;
  const taxable = inclusive ? round2(entered / (1 + rate / 100)) : round2(entered);
  const gst = inclusive ? round2(entered - taxable) : round2((taxable * rate) / 100);
  const half = round2(gst / 2);
  const total = round2(taxable + gst);

  return (
    <div className={`${PANEL} p-4 space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-foreground">Sales / Purchase invoice calculator</h3>
        <Segmented
          size="small"
          value={kind}
          onChange={(v) => setKind(v as "sales" | "purchase")}
          options={[
            { value: "sales", label: "Sales invoice" },
            { value: "purchase", label: "Purchase bill" },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <label className="text-xs font-medium text-muted block mb-1.5">
            {kind === "sales" ? "Seller invoice amount (₹)" : "Vendor bill amount (₹)"}
          </label>
          <InputNumber value={amount} onChange={setAmount} min={0} precision={2} prefix="₹" className="w-full" />
        </div>
        <div>
          <label className="text-xs font-medium text-muted block mb-1.5">GST rate</label>
          <Select value={rate} onChange={setRate} options={RATES.map((r) => ({ value: r, label: `${r}%` }))} className="w-full" />
        </div>
        <div>
          <label className="text-xs font-medium text-muted block mb-1.5">Amount type</label>
          <Select
            value={inclusive}
            onChange={setInclusive}
            options={[
              { value: true, label: "GST inclusive" },
              { value: false, label: "GST exclusive" },
            ]}
            className="w-full"
          />
        </div>
        <div className="sm:col-span-2">
          <Segmented
            size="small"
            value={interState ? "inter" : "intra"}
            onChange={(v) => setInterState(v === "inter")}
            options={[
              { value: "intra", label: "Same state (CGST + SGST)" },
              { value: "inter", label: "Other state (IGST)" },
            ]}
          />
        </div>
      </div>

      <div className="border-t border-[#eadbc4]/90 dark:border-border-light pt-3 space-y-1.5 text-sm">
        <div className="flex justify-between">
          <span className="text-muted">Taxable value</span>
          <span className="font-semibold tabular-nums">{formatCurrency(taxable)}</span>
        </div>
        {interState ? (
          <div className="flex justify-between">
            <span className="text-muted">IGST {rate}%</span>
            <span className="tabular-nums">{formatCurrency(gst)}</span>
          </div>
        ) : (
          <>
            <div className="flex justify-between">
              <span className="text-muted">CGST {rate / 2}%</span>
              <span className="tabular-nums">{formatCurrency(half)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">SGST {rate / 2}%</span>
              <span className="tabular-nums">{formatCurrency(round2(gst - half))}</span>
            </div>
          </>
        )}
        <div className="flex justify-between text-muted">
          <span>{kind === "sales" ? "Output GST" : "Input GST"}</span>
          <span className="tabular-nums">{formatCurrency(gst)}</span>
        </div>
        <div className="flex justify-between border-t border-[#eadbc4]/90 dark:border-border-light pt-2">
          <span className="font-bold">Invoice total</span>
          <span className="font-bold text-lg tabular-nums text-[#168594] dark:text-[#a8cf8d]">{formatCurrency(total)}</span>
        </div>
      </div>

      {kind === "purchase" && (
        <p className="text-xs text-muted leading-snug">
          GST on purchases is not automatically claimable as input tax credit. It counts only after ITC eligibility and
          reconciliation with the vendor's filing are checked.
        </p>
      )}
    </div>
  );
}
