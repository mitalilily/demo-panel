/**
 * Adds `aadhaarBack` to KYC records — the reverse side of the Aadhaar card.
 *
 * The Aadhaar card carries the address on its back, so a single photo of the
 * front was never a complete record. `aadhaar` keeps its meaning (front side)
 * and `aadhaarBack` is a second document field of exactly the same shape:
 * { url, status, rejectionReason, mime }.
 *
 * Structural impact of up():
 *   - Every document in `kyc_documents` that has no `aadhaarBack` gets
 *     `aadhaarBack: { status: "not_uploaded" }`, matching the schema default
 *     for a document that was never uploaded. No existing field is read,
 *     written or removed, and no index changes.
 *   - Sellers whose KYC is already `verified` or `pending` keep that status —
 *     the required-document check runs only when a seller submits, so adding
 *     the field does not retroactively invalidate anyone. New submissions (and
 *     re-submissions after a rejection) must upload both sides.
 *
 * down() removes `aadhaarBack` from every record. Any back-side image already
 * uploaded stays in S3/R2 under kyc/<userId>/aadhaarBack.<ext> but is no
 * longer referenced, so the rollback loses the pointer, not the file.
 */

const COLLECTION = "demo_panel_kyc_documents";

module.exports = {
  async up(db) {
    const exists = await db.listCollections({ name: COLLECTION }).hasNext();
    if (!exists) {
      // No seller has started KYC on this environment yet — the collection is
      // created on the first write, already carrying the new field.
      return;
    }

    const result = await db
      .collection(COLLECTION)
      .updateMany(
        { aadhaarBack: { $exists: false } },
        { $set: { aadhaarBack: { status: "not_uploaded" } } },
      );

    console.log(
      `[migration] ${COLLECTION}: added "aadhaarBack" to ${result.modifiedCount} record(s)`,
    );
  },

  async down(db) {
    const exists = await db.listCollections({ name: COLLECTION }).hasNext();
    if (!exists) return;

    const result = await db
      .collection(COLLECTION)
      .updateMany({ aadhaarBack: { $exists: true } }, { $unset: { aadhaarBack: "" } });

    console.log(
      `[migration] ${COLLECTION}: removed "aadhaarBack" from ${result.modifiedCount} record(s)`,
    );
  },
};
