import assert from "node:assert/strict";
import { Order } from "../models/Order.js";
import { NdrEvent } from "../models/NdrEvent.js";
import { getProvider, BaseProvider } from "../services/providers/index.js";
import { takeNdrAction } from "../services/ndrService.js";
import { listSellerNdr } from "../services/sellerNdr.js";
import { confirmNdrDelivery } from "../services/trackingPoller.js";

const sellerId = "000000000000000000000001",
  orderId = "000000000000000000000002";
const indiaToday = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const tomorrow = new Date(`${indiaToday}T00:00:00.000Z`);
tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
const tomorrowDate = tomorrow.toISOString().slice(0, 10);
const provider = getProvider("ekart")!;
const originals = {
  findOne: Order.findOne,
  aggregate: Order.aggregate,
  update: NdrEvent.findOneAndUpdate,
  ndr: provider.ndrAction,
  track: provider.trackOrder,
};
let writes = 0,
  lookup: any;
const order: any = {
  _id: orderId,
  userId: sellerId,
  status: "ndr",
  awb: "TEST-NDR",
  serviceProvider: "ekart",
  deliveryAddress: { addressLine1: "Old address", addressLine2: "Old line 2", phone: "9000000000" },
  save: async () => {
    writes++;
  },
};
try {
  (Order as any).findOne = async (filter: any) => {
    lookup = filter;
    return order;
  };
  (NdrEvent as any).findOneAndUpdate = async () => {
    writes++;
  };
  provider.ndrAction = async () => ({
    success: false,
    error: "Courier rejected",
  });
  await assert.rejects(
    takeNdrAction({ orderId, userId: sellerId, action: "rto" }),
    /Courier rejected/,
  );
  assert.equal(lookup.userId, sellerId);
  assert.equal(writes, 0);
  assert.equal(order.status, "ndr");
  provider.ndrAction = async () => ({ success: true });
  await assert.rejects(
    takeNdrAction({ orderId, userId: sellerId, action: "reattempt" }),
    /date is required/,
  );
  await takeNdrAction({ orderId, userId: sellerId, action: "reattempt", rescheduledDate: tomorrowDate });
  assert.equal(writes, 2);
  assert.equal(order.status, "ndr");
  await takeNdrAction({
    orderId,
    userId: sellerId,
    action: "reattempt",
    rescheduledDate: tomorrowDate,
    updatedAddress: "New verified address",
    updatedPhone: "9111111111",
  });
  assert.equal(order.deliveryAddress.addressLine1, "New verified address");
  assert.equal(order.deliveryAddress.addressLine2, undefined);
  assert.equal(order.deliveryAddress.phone, "9111111111");
  (Order as any).findOne = async () => null;
  await assert.rejects(
    takeNdrAction({ orderId, userId: sellerId, action: "rto" }),
    /Order not found/,
  );
  (Order as any).findOne = async () => order;
  provider.trackOrder = async () => ({ status: "In Transit" });
  await assert.rejects(
    confirmNdrDelivery(orderId, sellerId),
    /not confirmed delivery/,
  );
  assert.equal(writes, 4);
  assert.equal(order.status, "ndr");
  const unsupported = await BaseProvider.prototype.ndrAction.call(
    provider,
    "test",
    { action: "rto" },
  );
  assert.equal(unsupported.success, false);
  let pipeline: any[] = [];
  (Order as any).aggregate = async (stages: any[]) => {
    pipeline = stages;
    return [
      {
        counts: [{ _id: "contact", count: 2 }],
        couriers: [{ _id: "ekart" }],
        orders: [],
        total: [{ count: 2 }],
      },
    ];
  };
  const result = await listSellerNdr(sellerId, {
    search: "a.*",
    dateFrom: "2026-09-08",
    dateTo: "2026-09-08",
    category: "contact",
    payment: "cod",
    pending: "true",
  });
  assert.equal(pipeline[0].$match.$and[0].userId.toString(), sellerId);
  const baseFilters = pipeline[0].$match.$and[1];
  const filters = pipeline[4].$facet.orders[0].$match;
  assert.equal(
    JSON.stringify(pipeline[4].$facet).slice(1).includes('"$facet"'),
    false,
  );
  assert.equal(baseFilters.$or[0].orderId.$regex, "a\\.\\*");
  assert.equal(baseFilters.paymentType, "cod");
  assert.equal(filters.ndrCategory, "contact");
  assert.equal(filters.ndrPending, true);
  assert.equal(
    filters.ndrLastUpdate.$gte.toISOString(),
    "2026-09-07T18:30:00.000Z",
  );
  assert.equal(result.counts.all, 2);
  for (const invalid of [
    { limit: 101 },
    { page: -1 },
    { category: "bad" },
    { dateFrom: "2026-02-30" },
    { dateFrom: "2026-09-09", dateTo: "2026-09-08" },
  ])
    await assert.rejects(listSellerNdr(sellerId, invalid));
  console.log(
    "PASS: ownership, rejected actions, accepted actions, unsupported courier, unconfirmed delivery, filters, escaped search, dates, pagination",
  );
} finally {
  Order.findOne = originals.findOne;
  Order.aggregate = originals.aggregate;
  NdrEvent.findOneAndUpdate = originals.update;
  provider.ndrAction = originals.ndr;
  provider.trackOrder = originals.track;
}
