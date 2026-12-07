/**
 * Adds label-build tracking to bulk upload batches.
 *
 * Bulk uploads now build label PDFs after booking finishes rather than during
 * it, and record that on the batch as labelsStatus ("pending" -> "building" ->
 * "done"), labelsBuilt and labelsTotal, so the upload page can show progress.
 *
 * Structural impact of up():
 *   - SETS labelsStatus "done", labelsBuilt and labelsTotal (= successCount) on
 *     every finished batch that has no labelsStatus. Those batches were booked
 *     by the old code, which built each label as its order was booked, so their
 *     labels are already done.
 *   - Leaves batches still queued/processing alone: they get these fields when
 *     they finish.
 *
 * The app already treats a missing labelsStatus as done, so this is for data
 * consistency rather than correctness — running it late is harmless.
 *
 * down() removes the three fields from every batch.
 */

const BATCHES = "demo_panel_bulk_order_batches";
const FINISHED = ["completed", "partial", "failed"];

module.exports = {
  async up(db) {
    const result = await db.collection(BATCHES).updateMany(
      { status: { $in: FINISHED }, labelsStatus: { $exists: false } },
      [
        {
          $set: {
            labelsStatus: "done",
            labelsBuilt: { $ifNull: ["$successCount", 0] },
            labelsTotal: { $ifNull: ["$successCount", 0] },
          },
        },
      ],
    );
    console.log(`[up] marked labels done on ${result.modifiedCount} finished batches`);
  },

  async down(db) {
    const result = await db.collection(BATCHES).updateMany(
      { labelsStatus: { $exists: true } },
      { $unset: { labelsStatus: "", labelsBuilt: "", labelsTotal: "" } },
    );
    console.log(`[down] removed label tracking from ${result.modifiedCount} batches`);
  },
};
