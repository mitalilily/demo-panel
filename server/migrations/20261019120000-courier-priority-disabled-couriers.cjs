/**
 * Adds `disabledCouriers` to courier priority settings — the couriers a seller
 * has switched off for their own account.
 *
 * `Courier.isEnabled` stays the global switch (superadmin, Couriers page). This
 * list sits on top of it: a courier is usable for a seller only when it is
 * globally enabled AND not in that seller's `disabledCouriers`. The seller edits
 * it from Settings → Courier Priority; admins edit it from the seller detail
 * page (Couriers tab).
 *
 * Structural impact of up():
 *   - Every document in `courier_priority_settings` that has no
 *     `disabledCouriers` gets `disabledCouriers: []` (array of Courier ObjectIds),
 *     matching the schema default. An empty list means "nothing switched off",
 *     so no seller loses access to any courier. No existing field is read,
 *     written or removed, and no index changes.
 *   - Sellers with no settings document are untouched — the document is created
 *     (already carrying the field) the first time they save or an admin toggles
 *     a courier for them. Code treats a missing document/field as an empty list.
 *
 * down() removes `disabledCouriers` from every document, which re-enables every
 * courier each seller had switched off (globally disabled couriers stay off).
 */

const COLLECTION = "demo_panel_courier_priority_settings";

module.exports = {
  async up(db) {
    const exists = await db.listCollections({ name: COLLECTION }).hasNext();
    if (!exists) return;

    const result = await db
      .collection(COLLECTION)
      .updateMany({ disabledCouriers: { $exists: false } }, { $set: { disabledCouriers: [] } });

    console.log(
      `[migration] ${COLLECTION}: added "disabledCouriers" to ${result.modifiedCount} record(s)`,
    );
  },

  async down(db) {
    const exists = await db.listCollections({ name: COLLECTION }).hasNext();
    if (!exists) return;

    const result = await db
      .collection(COLLECTION)
      .updateMany({ disabledCouriers: { $exists: true } }, { $unset: { disabledCouriers: "" } });

    console.log(
      `[migration] ${COLLECTION}: removed "disabledCouriers" from ${result.modifiedCount} record(s)`,
    );
  },
};
