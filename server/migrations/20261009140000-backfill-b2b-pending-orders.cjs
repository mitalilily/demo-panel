/**
 * Restores the B2B details on Pending orders saved by the old bulk code.
 *
 * When a bulk row was rejected by its courier it was kept as a Pending order so
 * the seller could reassign one, but the helper that wrote it never copied the
 * B2B fields. A B2B Pending order therefore lost its boxes, its invoices and
 * its company details, and its chargeable weight was computed with the B2C
 * aggregate formula instead of the sum of its boxes — understating the charge.
 *
 * The original upload row is still held in bulk_order_batch_rows.orderData, so
 * the lost values are recovered from there.
 *
 * Structural impact of up():
 *   - For B2B orders that are still status "created" (never booked, no AWB) and
 *     whose bulk row carries packages: SETS packages, invoices, companyName,
 *     companyGst and chargesBreakdown from that row, and RECOMPUTES
 *     chargeableWeight as the sum over boxes of max(dead, volumetric) × qty.
 *   - Only fields that are currently missing are filled. An order that already
 *     has packages is left alone, so this is safe to run after the code fix and
 *     safe to run twice.
 *   - Touches no booked order, no B2C order, and no wallet or invoice record.
 *     Pending orders are uncharged, so correcting the weight moves no money by
 *     itself — the seller is charged the courier's rate when they reassign.
 *
 * down() cannot restore the previous wrong values and does not try: it reports
 * what up() changed and leaves the corrected data in place. Re-running up() is
 * harmless, so there is nothing to undo.
 */

const ORDERS = "demo_panel_orders";
const ROWS = "demo_panel_bulk_order_batch_rows";

/** Same rule as calculateB2bChargeableWeight in services/orderCreation.ts. */
function b2bChargeableWeightG(packages) {
  let totalKg = 0;
  for (const pkg of packages) {
    const qty = Math.max(1, Math.floor(pkg.quantity ?? 1));
    const volumetricKg = (pkg.length * pkg.breadth * pkg.height) / 5000;
    totalKg += Math.max(pkg.weight, volumetricKg) * qty;
  }
  return Math.ceil(totalKg * 1000);
}

module.exports = {
  async up(db) {
    for (const name of [ORDERS, ROWS]) {
      if (!(await db.listCollections({ name }).hasNext())) {
        console.log(`[migration] ${name} does not exist yet — nothing to backfill`);
        return;
      }
    }

    // B2B Pending orders that are missing their boxes.
    const broken = await db
      .collection(ORDERS)
      .find({
        orderType: "B2B",
        status: "created",
        awb: { $in: [null, undefined] },
        $or: [{ packages: { $exists: false } }, { packages: { $size: 0 } }],
      })
      .project({ _id: 1, orderId: 1, clientOrderId: 1, chargeableWeight: 1 })
      .toArray();

    if (broken.length === 0) {
      console.log("[migration] no B2B Pending orders need their details restored");
      return;
    }

    let restored = 0;
    let noSource = 0;
    const ops = [];

    for (const order of broken) {
      const ref = order.clientOrderId || order.orderId;
      // The bulk row keeps the seller's own order reference in orderData.orderId.
      const row = ref
        ? await db.collection(ROWS).findOne({ "orderData.orderId": ref }, { projection: { orderData: 1 } })
        : null;
      const data = row?.orderData;
      if (!data?.packages?.length) {
        noSource += 1;
        continue;
      }

      const set = {
        packages: data.packages,
        chargeableWeight: b2bChargeableWeightG(data.packages),
      };
      if (data.invoices?.length) set.invoices = data.invoices;
      if (data.companyName) set.companyName = data.companyName;
      if (data.companyGst) set.companyGst = data.companyGst;
      if (data.chargesBreakdown) set.chargesBreakdown = data.chargesBreakdown;

      ops.push({ updateOne: { filter: { _id: order._id }, update: { $set: set } } });
      console.log(
        `[migration]   ${order.orderId}: ${data.packages.length} box(es) restored, ` +
          `chargeableWeight ${order.chargeableWeight} -> ${set.chargeableWeight}g`,
      );
      restored += 1;
    }

    if (ops.length > 0) await db.collection(ORDERS).bulkWrite(ops, { ordered: false });

    console.log(
      `[migration] B2B Pending orders: ${restored} restored, ${noSource} had no recoverable upload row ` +
        `(of ${broken.length} found)`,
    );
  },

  async down() {
    // The previous values were incomplete, not merely different — reinstating
    // them would re-break the orders. up() is idempotent, so this is a no-op.
    console.log("[migration] down(): leaving restored B2B details in place (the old values were incomplete)");
  },
};
