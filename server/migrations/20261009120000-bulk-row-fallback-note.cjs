/**
 * Adds `note` to bulk upload rows, for courier fallback.
 *
 * When the courier a row was quoted for refuses the shipment, the booking is
 * now retried on the next couriers in the seller's Courier Priority order. A
 * row that ended up on a different courier records why in `note`, so the
 * seller can see that the shipment did not go out on their first choice.
 *
 * Structural impact of up():
 *   - Adds nothing to existing documents. `note` is optional, carries no
 *     index, and is only written on a fallback booking, so rows already in the
 *     collection stay exactly as they are and read back as before.
 *   - This file exists so the changelog records when the field was introduced;
 *     it is safe to run at any time, before or after the code is deployed.
 *
 * down() removes the field from every row, which only discards those notes —
 * the orders themselves and their couriers are unaffected.
 */

const COLLECTION = "demo_panel_bulk_order_batch_rows";

module.exports = {
  async up(db) {
    const exists = await db.listCollections({ name: COLLECTION }).hasNext();
    if (!exists) {
      // Nothing has been uploaded on this environment yet — the collection is
      // created on the first write, already carrying the new field.
      return;
    }
    const withNote = await db.collection(COLLECTION).countDocuments({ note: { $exists: true } });
    console.log(`[migration] ${COLLECTION}: "note" is optional, no backfill needed (${withNote} row(s) already have one)`);
  },

  async down(db) {
    const exists = await db.listCollections({ name: COLLECTION }).hasNext();
    if (!exists) return;
    const result = await db
      .collection(COLLECTION)
      .updateMany({ note: { $exists: true } }, { $unset: { note: "" } });
    console.log(`[migration] ${COLLECTION}: removed "note" from ${result.modifiedCount} row(s)`);
  },
};
