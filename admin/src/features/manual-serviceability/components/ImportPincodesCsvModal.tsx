import { useState } from "react";
import { Modal, Upload, Table, Tag, Alert, Button, message } from "antd";
import { Upload as UploadIcon, FileSpreadsheet, CheckCircle } from "lucide-react";
import type { UploadFile } from "antd";
import Papa from "papaparse";
import { useBulkImportPincodes } from "../queries";
import { regex } from "@/lib/constants";

interface Props {
  open: boolean;
  onClose: () => void;
  courierId: string;
}

interface ParseError {
  row: number;
  error: string;
}

type Step = "upload" | "preview" | "done";

function validateRow(
  row: Record<string, string>,
  index: number,
): { pincode: string | null; error: ParseError | null } {
  const pincode = row.pincode?.trim();

  if (!pincode) {
    return { pincode: null, error: { row: index + 1, error: "Missing pincode" } };
  }
  if (!regex.pincode.test(pincode)) {
    return {
      pincode: null,
      error: { row: index + 1, error: `Invalid pincode "${pincode}"` },
    };
  }

  return { pincode, error: null };
}

export default function ImportPincodesCsvModal({ open, onClose, courierId }: Props) {
  const [step, setStep] = useState<Step>("upload");
  const [validData, setValidData] = useState<{ pincode: string }[]>([]);
  const [errors, setErrors] = useState<ParseError[]>([]);
  const [importResult, setImportResult] = useState<{
    inserted: number;
    updated: number;
  } | null>(null);

  const bulkImport = useBulkImportPincodes();

  function handleFileSelect(file: UploadFile) {
    const rawFile = file as unknown as File;
    Papa.parse(rawFile, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const rows = results.data as Record<string, string>[];
        const valid: { pincode: string }[] = [];
        const parseErrors: ParseError[] = [];

        rows.forEach((row, i) => {
          const { pincode, error } = validateRow(row, i);
          if (pincode) valid.push({ pincode });
          if (error) parseErrors.push(error);
        });

        setValidData(valid);
        setErrors(parseErrors);
        setStep("preview");
      },
      error: () => {
        message.error("Failed to parse CSV file");
      },
    });
    return false;
  }

  function handleImport() {
    if (validData.length === 0) return;

    bulkImport.mutate(
      { courierId, entries: validData },
      {
        onSuccess: (data) => {
          setImportResult({
            inserted: data.inserted,
            updated: data.updated,
          });
          setStep("done");
        },
      },
    );
  }

  function handleClose() {
    setStep("upload");
    setValidData([]);
    setErrors([]);
    setImportResult(null);
    onClose();
  }

  const previewColumns = [
    { title: "Pincode", dataIndex: "pincode", key: "pincode", width: 120 },
  ];

  return (
    <Modal
      title="Import Pincodes from CSV"
      open={open}
      onCancel={handleClose}
      width="95vw"
      style={{ maxWidth: 520 }}
      destroyOnClose
      footer={
        step === "upload"
          ? null
          : step === "preview"
            ? [
                <Button key="cancel" onClick={handleClose}>
                  Cancel
                </Button>,
                <Button
                  key="import"
                  type="primary"
                  onClick={handleImport}
                  loading={bulkImport.isPending}
                  disabled={validData.length === 0}
                >
                  Import {validData.length} Pincode
                  {validData.length !== 1 ? "s" : ""}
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
                Expected column: pincode
              </p>
            </div>
          </Upload.Dragger>

          <div className="mt-4 p-3 bg-surface-muted rounded-lg">
            <div className="flex items-center gap-2 mb-2">
              <FileSpreadsheet size={14} className="text-muted" />
              <span className="text-xs font-medium text-foreground">
                CSV Format
              </span>
            </div>
            <code className="text-xs text-muted block leading-relaxed">
              pincode
              <br />
              110001
              <br />
              400001
              <br />
              560001
            </code>
          </div>
        </div>
      )}

      {step === "preview" && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-3 flex-wrap">
            <Tag color="blue" bordered={false}>
              {validData.length} valid
            </Tag>
            {errors.length > 0 && (
              <Tag color="red" bordered={false}>
                {errors.length} error{errors.length !== 1 ? "s" : ""}
              </Tag>
            )}
          </div>

          {errors.length > 0 && (
            <Alert
              type="warning"
              showIcon
              message={`${errors.length} row${errors.length !== 1 ? "s" : ""} will be skipped`}
              description={
                <ul className="text-xs mt-1 space-y-0.5 max-h-24 overflow-y-auto">
                  {errors.slice(0, 10).map((e, i) => (
                    <li key={i}>
                      Row {e.row}: {e.error}
                    </li>
                  ))}
                  {errors.length > 10 && (
                    <li>...and {errors.length - 10} more</li>
                  )}
                </ul>
              }
            />
          )}

          {validData.length > 0 && (
            <div className="themed-table rounded-lg border border-border-light overflow-hidden overflow-x-auto">
              <Table
                columns={previewColumns}
                dataSource={validData.slice(0, 10)}
                rowKey="pincode"
                size="small"
                pagination={false}
                locale={{ emptyText: "No valid rows" }}
              />
            </div>
          )}

          {validData.length > 10 && (
            <p className="text-xs text-muted">
              Showing first 10 of {validData.length} rows
            </p>
          )}
        </div>
      )}

      {step === "done" && importResult && (
        <div className="flex flex-col items-center gap-3 py-8">
          <CheckCircle size={40} className="text-emerald-500" />
          <p className="text-base font-medium text-foreground">
            Import Complete
          </p>
          <div className="flex items-center gap-4">
            <Tag color="green" bordered={false}>
              {importResult.inserted} imported
            </Tag>
            {importResult.updated > 0 && (
              <Tag color="orange" bordered={false}>
                {importResult.updated} updated
              </Tag>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
