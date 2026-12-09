import { Alert, Select, Tag } from "antd";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api";

export const sellerName = (seller: any) =>
  typeof seller === "string"
    ? seller
    : seller?.businessName ||
      seller?.name ||
      seller?.companyName ||
      [seller?.firstName, seller?.lastName].filter(Boolean).join(" ") ||
      seller?.email ||
      "—";
export const rowId = (value: any): string =>
  typeof value === "string" ? value : value?._id;
export const money = (value: unknown) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    Number(value || 0),
  );
export const dateTime = (value: any) =>
  value
    ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
    : "—";
export function Status({ value }: { value: string }) {
  return (
    <Tag
      color={
        [
          "paid",
          "accepted",
          "approved",
          "completed",
          "success",
          "booked",
          "active",
        ].includes(value)
          ? "green"
          : ["failed", "rejected", "cancelled"].includes(value)
            ? "red"
            : "default"
      }
    >
      {value?.replace(/_/g, " ") || "—"}
    </Tag>
  );
}
export function QueryError({ error }: { error: unknown }) {
  return error ? (
    <Alert
      className="mb-4"
      type="error"
      showIcon
      message={(error as Error).message}
    />
  ) : null;
}
export function SellerSelect(props: {
  value?: string;
  onChange?: (value: string) => void;
  allowClear?: boolean;
}) {
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["operations-sellers", search],
    queryFn: async () =>
      (await api.get("/operations/options", { params: { search } })).data,
  });
  return (
    <Select
      aria-label="Seller"
      {...props}
      showSearch
      allowClear={props.allowClear}
      placeholder="Select seller"
      filterOption={false}
      onSearch={setSearch}
      loading={query.isLoading}
      style={{ minWidth: 220, width: "100%" }}
      notFoundContent={query.error ? (query.error as Error).message : undefined}
      options={(query.data?.sellers || []).map((seller: any) => ({
        label: `${sellerName(seller)} · ${seller.email}`,
        value: seller._id,
      }))}
    />
  );
}
export async function downloadResponse(path: string, name: string, body?: any) {
  const response = body
    ? await api.post(path, body, { responseType: "blob" })
    : await api.get(path, { responseType: "blob" });
  const url = URL.createObjectURL(response.data),
    anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function exportRows(
  rows: any[],
  columns: Array<{ title: string; value: (row: any) => unknown }>,
  filename: string,
) {
  const escape = (value: unknown) =>
    `"${String(value ?? "")
      .replace(/^[=+@\-\t\r]/, "'$&")
      .replace(/"/g, '""')}"`;
  const text = [
    columns.map((column) => column.title),
    ...rows.map((row) => columns.map((column) => column.value(row))),
  ]
    .map((row) => row.map(escape).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(
      new Blob(["\ufeff", text], { type: "text/csv;charset=utf-8" }),
    ),
    anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
