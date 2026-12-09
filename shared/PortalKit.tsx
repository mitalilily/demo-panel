import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Empty,
  Form,
  Input,
  InputNumber,
  Select,
  Spin,
  Tag,
} from "antd";
import type { AxiosInstance } from "axios";
export type Row = Record<string, any>;
export const money = (paise = 0) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);
export const day = (value?: string) =>
  value
    ? new Date(value).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";
export const label = (value = "") =>
  value.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
export function Status({ value }: { value: string }) {
  return (
    <Tag
      color={
        /active|paid|verified|delivered|eligible|approved/.test(value)
          ? "green"
          : /cancel|reject|suspend|revers|void/.test(value)
            ? "red"
            : /pending|requested|review|draft/.test(value)
              ? "orange"
              : "blue"
      }
    >
      {label(value)}
    </Tag>
  );
}
export function useResource(api: AxiosInstance, path: string, revision = 0) {
  const [data, setData] = useState<Row>({}),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    api
      .get(path)
      .then((r) => {
        if (alive) setData(r.data);
      })
      .catch((e) => {
        if (alive) setError(e.response?.data?.error || e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, path, revision]);
  return { data, loading, error };
}
export function Feedback({
  loading,
  error,
  children,
}: {
  loading?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return error ? (
    <Alert
      type="error"
      showIcon
      message="Could not load this view"
      description={error}
    />
  ) : loading ? (
    <div className="network-loading" role="status">
      <Spin />
      <span>Loading workspace…</span>
    </div>
  ) : (
    <>{children}</>
  );
}
export function Blank({ text = "Nothing here yet" }: { text?: string }) {
  return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text} />;
}
export function Fields({
  fields,
}: {
  fields: {
    name: string | (string | number)[];
    label: string;
    required?: boolean;
    type?: string;
    options?: string[];
    min?: number;
    max?: number;
    hint?: string;
  }[];
}) {
  return (
    <div className="network-form-grid">
      {fields.map((f) => (
        <Form.Item
          key={String(f.name)}
          name={f.name}
          label={f.label}
          help={f.hint}
          rules={
            f.required === false
              ? []
              : [{ required: true, message: `Enter ${f.label.toLowerCase()}` }]
          }
        >
          {f.options ? (
            <Select
              options={f.options.map((value) => ({
                value,
                label: label(value),
              }))}
            />
          ) : f.type === "number" ? (
            <InputNumber
              min={f.min ?? 0}
              max={f.max}
              style={{ width: "100%" }}
            />
          ) : f.type === "textarea" ? (
            <Input.TextArea rows={3} maxLength={5000} />
          ) : (
            <Input
              type={f.type || (/phone/i.test(f.label) ? "tel" : "text")}
              autoComplete="off"
              spellCheck={!/email|code|postal|pincode|ifsc/i.test(f.label)}
              maxLength={f.type === "email" ? 150 : 500}
            />
          )}
        </Form.Item>
      ))}
    </div>
  );
}
export function Metrics({
  items,
}: {
  items: { label: string; value: React.ReactNode; detail?: string }[];
}) {
  return (
    <div className="network-metrics">
      {items.map((x, i) => (
        <div key={x.label} className={`network-metric tone-${i % 4}`}>
          <span>{x.label}</span>
          <strong>{x.value}</strong>
          {x.detail && <small>{x.detail}</small>}
        </div>
      ))}
    </div>
  );
}
export async function download(api: AxiosInstance, path: string, name: string) {
  const { data } = await api.get(path, { responseType: "blob" });
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function Download({
  api,
  path,
  name,
  children,
}: {
  api: AxiosInstance;
  path: string;
  name: string;
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <>
      <Button
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await download(api, path, name);
          } catch {
            setError("Download failed. Try again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {children}
      </Button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}
