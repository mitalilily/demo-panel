import { useState } from "react";
import { Modal, Upload, Table, Tag, Alert, Button, message } from "antd";
import { Upload as UploadIcon, FileSpreadsheet, CheckCircle, Download } from "lucide-react";
import type { UploadFile } from "antd";
import Papa from "papaparse";
import type { B2cPricingItem } from "@/features/b2c-pricing/types";
import { GST_PERCENT } from "@/lib/constants";
import { useImportSellerPricing } from "../queries";
import type { SellerPricingImportRow, SellerPricingImportError } from "../types";

interface Props {
  open: boolean;
  onClose: () => void;
  userId: string;
  /** The seller's current custom pricing, offered as a ready-to-edit CSV. */
  pricing: B2cPricingItem[];
  /** Used to build the sample file with real courier and zone names. */
  sampleCourier?: { name: string; serviceProvider: string };
  zoneCodes: string[];
}

type Step = "upload" | "preview" | "done";

const REQUIRED_COLUMNS = ["courier", "mode", "zone", "min_weight", "max_weight", "forward", "rto"] as const;
const CSV_COLUMNS = [
  "courier",
  "service_provider",
  "mode",
  "other_charges",
  "zone",
  "min_weight",
  "max_weight",
  "forward",
  "rto",
  "cod_charges",
  "cod_percent",
  "tax_percent",
  "tail_step_weight",
  "tail_forward",
  "tail_rto",
] as const;

type CsvRecord = Record<(typeof CSV_COLUMNS)[number], string | number>;

/** "Min Weight" / "min-weight" → "min_weight" */
function normalizeHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

/** Empty cell → null; anything that is not a number → NaN (reported as an error). */
function toNumber(value: string | undefined): number | null {
  const text = (value ?? "").trim();
  if (text === "") return null;
  return Number(text);
}

function parseRows(records: Record<string, string>[]): {
  rows: SellerPricingImportRow[];
  errors: SellerPricingImportError[];
} {
  const rows: SellerPricingImportRow[] = [];
  const errors: SellerPricingImportError[] = [];

  records.forEach((record, i) => {
    const line = i + 2; // line 1 is the header
    const numbers = {
      otherCharges: toNumber(record.other_charges),
      minWeight: toNumber(record.min_weight),
      maxWeight: toNumber(record.max_weight),
      forward: toNumber(record.forward),
      rto: toNumber(record.rto),
      codCharges: toNumber(record.cod_charges),
      codPercent: toNumber(record.cod_percent),
      // Tax is fixed at 18%; the server applies it whatever the file says
      taxPercent: GST_PERCENT,
      tailStepWeight: toNumber(record.tail_step_weight),
      tailForward: toNumber(record.tail_forward),
      tailRto: toNumber(record.tail_rto),
    };

    const notNumeric = Object.entries(numbers).find(([, v]) => v !== null && Number.isNaN(v));
    if (notNumeric) {
      errors.push({ row: line, message: `${notNumeric[0]} is not a number` });
      return;
    }
    if (numbers.minWeight === null || numbers.forward === null || numbers.rto === null) {
      errors.push({ row: line, message: "min_weight, forward and rto are required" });
      return;
    }

    rows.push({
      courier: (record.courier ?? "").trim(),
      serviceProvider: (record.service_provider ?? "").trim() || undefined,
      mode: (record.mode ?? "").trim().toLowerCase(),
      zone: (record.zone ?? "").trim(),
      ...numbers,
      minWeight: numbers.minWeight,
      forward: numbers.forward,
      rto: numbers.rto,
    });
  });

  return { rows, errors };
}

function downloadCsv(filename: string, records: CsvRecord[]) {
  const csv = Papa.unparse({ fields: [...CSV_COLUMNS], data: records });
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Flatten saved pricing into one CSV line per courier × zone × slab. */
function pricingToRecords(pricing: B2cPricingItem[]): CsvRecord[] {
  const records: CsvRecord[] = [];
  for (const item of pricing) {
    // Zone names start with their letter ("Zone A - …"), so this writes zones A → E.
    const zoneRates = [...item.zoneRates].sort((a, b) => (a.zone?.name ?? "").localeCompare(b.zone?.name ?? ""));
    for (const zr of zoneRates) {
      item.weightSlabs.forEach((slab, i) => {
        const rate = zr.slabRates?.[i];
        records.push({
          courier: item.courier.name,
          service_provider: item.courier.serviceProvider,
          mode: item.mode,
          other_charges: item.otherCharges,
          zone: zr.zone.code,
          min_weight: slab.minWeight,
          max_weight: slab.maxWeight ?? "",
          forward: rate?.forward ?? 0,
          rto: rate?.rto ?? 0,
          cod_charges: rate?.codCharges ?? 0,
          cod_percent: rate?.codPercent ?? 0,
          tax_percent: GST_PERCENT,
          tail_step_weight: zr.tailRate?.stepWeight ?? 0,
          tail_forward: zr.tailRate?.forward ?? 0,
          tail_rto: zr.tailRate?.rto ?? 0,
        });
      });
    }
  }
  return records;
}

function sampleRecords(courier: Props["sampleCourier"], zoneCodes: string[]): CsvRecord[] {
  const zones = zoneCodes.length > 0 ? zoneCodes : ["A"];
  const slabs: [number, number | ""][] = [
    [0, 500],
    [500, ""],
  ];
  return zones.flatMap((zone) =>
    slabs.map(([min, max]) => ({
      courier: courier?.name ?? "Courier name",
      service_provider: courier?.serviceProvider ?? "",
      mode: "surface",
      other_charges: 0,
      zone,
      min_weight: min,
      max_weight: max,
      forward: 0,
      rto: 0,
      cod_charges: 0,
      cod_percent: 0,
      tax_percent: GST_PERCENT,
      tail_step_weight: 0,
      tail_forward: 0,
      tail_rto: 0,
    })),
  );
}

export default function ImportSellerPricingCsvModal({
  open,
  onClose,
  userId,
  pricing,
  sampleCourier,
  zoneCodes,
}: Props) {
  const [step, setStep] = useState<Step>("upload");
  const [rows, setRows] = useState<SellerPricingImportRow[]>([]);
  const [errors, setErrors] = useState<SellerPricingImportError[]>([]);
  const [savedCount, setSavedCount] = useState(0);

  const importPricing = useImportSellerPricing(userId);

  function handleFileSelect(file: UploadFile) {
    const rawFile = file as unknown as File;
    Papa.parse(rawFile, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: normalizeHeader,
      complete: (results) => {
        const missing = REQUIRED_COLUMNS.filter((c) => !(results.meta.fields ?? []).includes(c));
        if (missing.length > 0) {
          message.error(`CSV is missing column(s): ${missing.join(", ")}`);
          return;
        }
        const parsed = parseRows(results.data as Record<string, string>[]);
        setRows(parsed.rows);
        setErrors(parsed.errors);
        setStep("preview");
      },
      error: () => {
        message.error("Failed to parse CSV file");
      },
    });
    return false;
  }

  function handleImport() {
    importPricing.mutate(rows, {
      onSuccess: (result) => {
        if (result.rowErrors.length > 0) {
          setErrors(result.rowErrors);
          return;
        }
        setSavedCount(result.saved);
        setStep("done");
      },
    });
  }

  function handleClose() {
    setStep("upload");
    setRows([]);
    setErrors([]);
    setSavedCount(0);
    onClose();
  }

  const courierCount = new Set(rows.map((r) => `${r.courier.toLowerCase()}|${r.serviceProvider ?? ""}`)).size;

  const previewColumns = [
    { title: "Courier", dataIndex: "courier", key: "courier" },
    { title: "Mode", dataIndex: "mode", key: "mode", width: 80 },
    { title: "Zone", dataIndex: "zone", key: "zone", width: 70 },
    {
      title: "Slab (g)",
      key: "slab",
      width: 110,
      render: (_: unknown, r: SellerPricingImportRow) =>
        r.maxWeight === null ? `${r.minWeight}+` : `${r.minWeight}–${r.maxWeight}`,
    },
    { title: "Fwd", dataIndex: "forward", key: "forward", width: 70 },
    { title: "RTO", dataIndex: "rto", key: "rto", width: 70 },
    {
      title: "COD",
      key: "cod",
      width: 100,
      render: (_: unknown, r: SellerPricingImportRow) =>
        `₹${r.codCharges ?? 0}${(r.codPercent ?? 0) > 0 ? ` or ${r.codPercent}%` : ""}`,
    },
    {
      title: "Tax",
      key: "tax",
      width: 70,
      render: () => `${GST_PERCENT}%`,
    },
  ];

  return (
    <Modal
      title="Upload Custom Pricing CSV"
      open={open}
      onCancel={handleClose}
      width="95vw"
      style={{ maxWidth: 760 }}
      destroyOnClose
      footer={
        step === "upload"
          ? null
          : step === "preview"
            ? [
                <Button key="back" onClick={() => setStep("upload")}>
                  Choose another file
                </Button>,
                <Button
                  key="import"
                  type="primary"
                  onClick={handleImport}
                  loading={importPricing.isPending}
                  disabled={rows.length === 0 || errors.length > 0}
                >
                  Import {courierCount} Courier{courierCount !== 1 ? "s" : ""}
                </Button>,
              ]
            : [
                <Button key="close" type="primary" onClick={handleClose}>
                  Done
                </Button>,
              ]
      }
    >
      {step === "upload" && (
        <div className="py-4">
          <Upload.Dragger
            accept=".csv"
            maxCount={1}
            showUploadList={false}
            beforeUpload={handleFileSelect}
          >
            <div className="flex flex-col items-center gap-2 py-4">
              <UploadIcon size={32} className="text-muted" />
              <p className="text-sm text-foreground font-medium">
                Click or drag a CSV file here
              </p>
              <p className="text-xs text-muted">
                One line per courier, zone and weight slab
              </p>
            </div>
          </Upload.Dragger>

          <div className="mt-4 p-3 bg-surface-muted rounded-lg">
            <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
              <div className="flex items-center gap-2">
                <FileSpreadsheet size={14} className="text-muted" />
                <span className="text-xs font-medium text-foreground">CSV Format</span>
              </div>
              <div className="flex items-center gap-2">
                {pricing.length > 0 && (
                  <Button
                    size="small"
                    icon={<Download size={12} />}
                    onClick={() => downloadCsv("custom-pricing-current.csv", pricingToRecords(pricing))}
                  >
                    Current rates
                  </Button>
                )}
                <Button
                  size="small"
                  icon={<Download size={12} />}
                  onClick={() => downloadCsv("custom-pricing-sample.csv", sampleRecords(sampleCourier, zoneCodes))}
                >
                  Sample file
                </Button>
              </div>
            </div>
            <code className="text-xs text-muted block leading-relaxed break-words">
              {CSV_COLUMNS.join(", ")}
            </code>
            <ul className="text-xs text-muted mt-2 space-y-1 list-disc pl-4">
              <li>
                <strong>courier</strong> is the courier name as shown in Couriers; fill{" "}
                <strong>service_provider</strong> only if two couriers share a name.
              </li>
              <li>
                <strong>zone</strong> is the zone code. Weights are in grams; leave{" "}
                <strong>max_weight</strong> empty on the last slab to make it open-ended.
              </li>
              <li>Every zone of a courier needs a line for each of that courier's weight slabs.</li>
              <li>
                For COD orders the COD charge is <strong>cod_charges</strong> or{" "}
                <strong>cod_percent</strong> of the order amount, whichever is higher.
              </li>
              <li>
                <strong>tax_percent</strong> is fixed at 18% and added on top of freight, COD and
                other charges when the seller books. Any other value in the file is ignored.
              </li>
              <li>
                A courier in the file replaces that courier's existing custom pricing. Couriers not in
                the file are left unchanged.
              </li>
            </ul>
          </div>
        </div>
      )}

      {step === "preview" && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-3 flex-wrap">
            <Tag color="blue" bordered={false}>
              {rows.length} row{rows.length !== 1 ? "s" : ""}
            </Tag>
            <Tag color="purple" bordered={false}>
              {courierCount} courier{courierCount !== 1 ? "s" : ""}
            </Tag>
            {errors.length > 0 && (
              <Tag color="red" bordered={false}>
                {errors.length} error{errors.length !== 1 ? "s" : ""}
              </Tag>
            )}
          </div>

          {errors.length > 0 && (
            <Alert
              type="error"
              showIcon
              message="Fix these errors in the file and upload it again. Nothing has been imported."
              description={
                <ul className="text-xs mt-1 space-y-0.5 max-h-40 overflow-y-auto">
                  {errors.slice(0, 50).map((e, i) => (
                    <li key={i}>
                      {e.row > 0 ? `Line ${e.row}: ` : ""}
                      {e.message}
                    </li>
                  ))}
                  {errors.length > 50 && <li>...and {errors.length - 50} more</li>}
                </ul>
              }
            />
          )}

          {rows.length > 0 && (
            <div className="themed-table rounded-lg border border-border-light overflow-hidden overflow-x-auto">
              <Table
                columns={previewColumns}
                dataSource={rows.slice(0, 10)}
                rowKey={(_, i) => String(i)}
                size="small"
                pagination={false}
                locale={{ emptyText: "No valid rows" }}
              />
            </div>
          )}

          {rows.length > 10 && (
            <p className="text-xs text-muted">Showing first 10 of {rows.length} rows</p>
          )}
        </div>
      )}

      {step === "done" && (
        <div className="flex flex-col items-center gap-3 py-8">
          <CheckCircle size={40} className="text-emerald-500" />
          <p className="text-base font-medium text-foreground">Import Complete</p>
          <Tag color="green" bordered={false}>
            Pricing saved for {savedCount} courier{savedCount !== 1 ? "s" : ""}
          </Tag>
        </div>
      )}
    </Modal>
  );
}
