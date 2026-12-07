import { Modal, Table, Tag } from "antd";
import { Skeleton } from "@/components/common/Skeleton";
import { formatCourierDisplay, formatDate } from "@/lib/utils";
import { useNotCostedOrders } from "../queries";
import type { NotCostedOrders } from "../types";
import type { PeriodParams } from "../api";

interface Props {
  open: boolean;
  onClose: () => void;
  period: PeriodParams;
  periodLabel: string;
  /** Only this seller's orders; all sellers when omitted */
  userId?: string;
}

type OrderRow = NotCostedOrders["orders"][number];

const kg = (grams: number) => `${Math.round((grams / 1000) * 1000) / 1000} kg`;
const courierLabel = (sp: string | null) => {
  if (!sp) return "—";
  const name = formatCourierDisplay(sp);
  return name === "Courier" ? sp : name;
};

/** Orders left out of courier cost and margin, with the config action each one needs. */
export default function NotCostedModal({ open, onClose, period, periodLabel, userId }: Props) {
  const { data, isLoading } = useNotCostedOrders(period, userId, open);

  return (
    <Modal
      title={`Orders without courier cost · ${periodLabel}`}
      open={open}
      onCancel={onClose}
      footer={null}
      width={1000}
      destroyOnClose
    >
      {isLoading || !data ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-60 w-full rounded-xl" />
        </div>
      ) : (
        <div className="space-y-5">
          <div>
            <div className="text-sm font-semibold text-foreground mb-1">Rates to configure</div>
            <div className="text-xs text-muted mb-2">
              Add the missing cost slab in Admin → Finance → Courier Rate Card.
            </div>
            <Table
              size="small"
              rowKey="needs"
              pagination={false}
              dataSource={data.missing}
              columns={[
                {
                  title: "Action needed",
                  dataIndex: "needs",
                  render: (v: string) => <span className="text-xs">{v}</span>,
                },
                { title: "Reason", dataIndex: "reason" },
                { title: "Courier", dataIndex: "courier", render: (v: string) => courierLabel(v) },
                {
                  title: "Orders",
                  dataIndex: "orders",
                  align: "right",
                  render: (v: number) => <span className="tabular-nums">{v}</span>,
                },
              ]}
            />
          </div>

          <div>
            <div className="text-sm font-semibold text-foreground mb-2">
              Orders ({data.total}
              {data.orders.length < data.total ? `, first ${data.orders.length} shown` : ""})
            </div>
            <Table<OrderRow>
              size="small"
              rowKey="_id"
              dataSource={data.orders}
              pagination={{ defaultPageSize: 10, showSizeChanger: true, pageSizeOptions: [10, 20, 50] }}
              scroll={{ x: 900 }}
              columns={[
                {
                  title: "Order",
                  key: "order",
                  render: (_, r) => (
                    <div>
                      <div className="text-sm">{r.orderId}</div>
                      <div className="text-xs text-muted">
                        AWB {r.awb} · {formatDate(r.createdAt)}
                      </div>
                    </div>
                  ),
                },
                ...(userId
                  ? []
                  : [
                      {
                        title: "Seller",
                        key: "seller",
                        render: (_: unknown, r: OrderRow) => (
                          <div>
                            <div className="text-sm">{r.seller ?? "—"}</div>
                            {r.merchantId && <div className="text-xs text-muted">{r.merchantId}</div>}
                          </div>
                        ),
                      },
                    ]),
                { title: "Courier", dataIndex: "courier", render: (v: string | null) => courierLabel(v) },
                {
                  title: "Weight",
                  dataIndex: "weightGrams",
                  align: "right",
                  render: (v: number) => <span className="tabular-nums">{kg(v)}</span>,
                },
                {
                  title: "Status",
                  dataIndex: "status",
                  render: (v: string) => <Tag>{v.replace(/_/g, " ")}</Tag>,
                },
                {
                  title: "Missing",
                  key: "needs",
                  render: (_, r) => (
                    <div>
                      <span className="text-xs">{r.needs}</span>
                      <div className="text-xs text-muted">{r.reason}</div>
                    </div>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}
    </Modal>
  );
}
