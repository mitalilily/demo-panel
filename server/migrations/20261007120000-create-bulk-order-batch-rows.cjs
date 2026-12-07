/**
 * Moves bulk-upload rows out of the embedded `bulk_order_batches.rows` array
 * into a standalone `bulk_order_batch_rows` collection, and switches the batch
 * selection index over to the round-robin ordering.
 *
 * Why: a 5000-row upload embedded in one document approaches MongoDB's 16MB
 * document ceiling, and every chunk rewrote the whole document. Standalone rows
 * also allow a row to be claimed atomically, which is what lets more than one
 * worker process a batch safely.
 *
 * Structural impact of up():
 *   - CREATES collection `bulk_order_batch_rows`
 *   - CREATES 3 indexes on it:
 *       { batchId, status, rowNumber }        chunk selection
 *       { claimToken }                        reading back a claim
 *       { batchId, rowNumber } UNIQUE         one row per position per batch
 *   - MOVES every `bulk_order_batches.rows[]` entry into that collection
 *   - UNSETS `rows` on each migrated batch document
 *   - CREATES index { status, lastChunkAt, createdAt } on `bulk_order_batches`
 *   - DROPS the superseded index { status, createdAt } on `bulk_order_batches`
 *   - DROPS the embedded-row index { "rows.status" } on `bulk_order_batches`
 *   - CLOSES OUT as failed any pending row of a batch already marked finished,
 *     so the app never resumes and books orders from an old upload
 *
 * down() reverses all of the above. Note it rebuilds the embedded `rows` array,
 * so it reinstates the 16MB-per-batch limit; a batch large enough to exceed it
 * will fail to roll back and is reported rather than silently truncated.
 */

const ROWS = "demo_panel_bulk_order_batch_rows";
const BATCHES = "demo_panel_bulk_order_batches";

const TERMINAL_BATCH_STATUSES = ["completed", "partial", "failed"];
const ABANDONED_ROW_ERROR = "Not processed before the bulk-upload storage migration";

const NEW_BATCH_INDEX = { status: 1, lastChunkAt: 1, createdAt: 1 };
const NEW_BATCH_INDEX_NAME = "status_1_lastChunkAt_1_createdAt_1";
const OLD_BATCH_INDEX = { status: 1, createdAt: 1 };
const OLD_BATCH_INDEX_NAME = "status_1_createdAt_1";
const EMBEDDED_ROW_INDEX = { "rows.status": 1 };
const EMBEDDED_ROW_INDEX_NAME = "rows.status_1";

async function collectionExists(db, name) {
  const found = await db.listCollections({ name }).toArray();
  return found.length > 0;
}

async function dropIndexIfExists(db, collection, indexName) {
  try {
    const indexes = await db.collection(collection).indexes();
    if (indexes.some((i) => i.name === indexName)) {
      await db.collection(collection).dropIndex(indexName);
      return true;
    }
  } catch (err) {
    // A missing collection has no indexes to drop — anything else is real.
    if (err.codeName !== "NamespaceNotFound") throw err;
  }
  return false;
}

module.exports = {
  async up(db) {
    const summary = { rowsMoved: 0, rowsAbandoned: 0, batchesCleared: 0, batchesKept: [] };

    // 1. Collection + indexes. Created explicitly so a failed unique-index build
    // surfaces here instead of being swallowed by Mongoose autoIndex at boot.
    if (!(await collectionExists(db, ROWS))) {
      await db.createCollection(ROWS);
    }

    await db.collection(ROWS).createIndexes([
      { key: { batchId: 1, status: 1, rowNumber: 1 }, name: "batchId_1_status_1_rowNumber_1" },
      { key: { claimToken: 1 }, name: "claimToken_1" },
      { key: { batchId: 1, rowNumber: 1 }, name: "batchId_1_rowNumber_1", unique: true },
    ]);

    // 2. Move the embedded rows across. Upserted on (batchId, rowNumber) so a
    // re-run after a partial failure converges instead of duplicating.
    const cursor = db
      .collection(BATCHES)
      .find({ rows: { $exists: true, $ne: [] } }, { projection: { batchId: 1, status: 1, rows: 1 } });

    while (await cursor.hasNext()) {
      const batch = await cursor.next();
      const batchId = batch.batchId;
      const rows = Array.isArray(batch.rows) ? batch.rows : [];
      if (!batchId || rows.length === 0) continue;

      // The app resumes any batch that still has unfinished rows. For a batch the
      // seller was already told is finished, that would book orders from an old
      // upload and debit their wallet today — so leftover rows there are closed
      // out as failed instead of being carried across as queued.
      const batchFinished = TERMINAL_BATCH_STATUSES.includes(batch.status);
      let abandoned = 0;

      const now = new Date();
      await db.collection(ROWS).bulkWrite(
        rows.map((row) => {
          const pending = !row.status || row.status === "queued" || row.status === "processing";
          const close = batchFinished && pending;
          if (close) abandoned++;
          return {
            updateOne: {
              filter: { batchId, rowNumber: row.rowNumber },
              update: {
                $set: {
                  orderData: row.orderData,
                  status: close ? "failed" : row.status || "queued",
                  orderId: row.orderId,
                  clientOrderId: row.clientOrderId,
                  awb: row.awb,
                  error: close ? ABANDONED_ROW_ERROR : row.error,
                  attempts: row.attempts == null ? 0 : row.attempts,
                  updatedAt: now,
                },
                $setOnInsert: { batchId, rowNumber: row.rowNumber, createdAt: now },
              },
              upsert: true,
            },
          };
        }),
        { ordered: false },
      );
      summary.rowsMoved += rows.length;

      if (abandoned > 0) {
        // Keep counters consistent with the rows: every row now has an outcome.
        await db.collection(BATCHES).updateOne(
          { batchId },
          { $inc: { processedCount: abandoned, failedCount: abandoned } },
        );
        summary.rowsAbandoned += abandoned;
      }

      // Only drop the embedded copy once every row is verifiably across.
      const moved = await db.collection(ROWS).countDocuments({ batchId });
      if (moved >= rows.length) {
        await db.collection(BATCHES).updateOne({ batchId }, { $unset: { rows: "" } });
        summary.batchesCleared++;
      } else {
        summary.batchesKept.push(batchId);
      }
    }

    // 3. Swap the batch-selection index over to the round-robin ordering.
    await db.collection(BATCHES).createIndex(NEW_BATCH_INDEX, { name: NEW_BATCH_INDEX_NAME });
    await dropIndexIfExists(db, BATCHES, OLD_BATCH_INDEX_NAME);
    // The old embedded-row index now points at a field that no longer exists.
    await dropIndexIfExists(db, BATCHES, EMBEDDED_ROW_INDEX_NAME);

    if (summary.batchesKept.length > 0) {
      throw new Error(
        `Rows were not fully moved for batches: ${summary.batchesKept.join(", ")}. ` +
          `Embedded rows were kept for those batches — investigate before re-running.`,
      );
    }

    console.log(`[up] moved ${summary.rowsMoved} rows (${summary.rowsAbandoned} abandoned), cleared ${summary.batchesCleared} batches`);
  },

  async down(db) {
    const summary = { batchesRestored: 0, rowsRestored: 0, oversized: [] };

    if (await collectionExists(db, ROWS)) {
      const batchIds = await db.collection(ROWS).distinct("batchId");

      for (const batchId of batchIds) {
        const rows = await db
          .collection(ROWS)
          .find({ batchId }, { projection: { _id: 0, batchId: 0, claimToken: 0, createdAt: 0, updatedAt: 0 } })
          .sort({ rowNumber: 1 })
          .toArray();
        if (rows.length === 0) continue;

        try {
          await db.collection(BATCHES).updateOne({ batchId }, { $set: { rows } });
          summary.batchesRestored++;
          summary.rowsRestored += rows.length;
        } catch (err) {
          // Most likely BSONObjectTooLarge: this batch is exactly why the rows
          // were split out. Report it rather than losing the data.
          summary.oversized.push(`${batchId} (${rows.length} rows): ${err.message}`);
        }
      }

      if (summary.oversized.length === 0) {
        await db.collection(ROWS).drop();
      }
    }

    // Restore the original batch-selection index.
    await db.collection(BATCHES).createIndex(OLD_BATCH_INDEX, { name: OLD_BATCH_INDEX_NAME });
    await db.collection(BATCHES).createIndex(EMBEDDED_ROW_INDEX, { name: EMBEDDED_ROW_INDEX_NAME });
    await dropIndexIfExists(db, BATCHES, NEW_BATCH_INDEX_NAME);

    if (summary.oversized.length > 0) {
      throw new Error(
        `Could not re-embed rows for: ${summary.oversized.join("; ")}. ` +
          `${ROWS} was left in place so nothing is lost — these batches exceed the 16MB document limit.`,
      );
    }

    console.log(`[down] restored ${summary.rowsRestored} rows into ${summary.batchesRestored} batches`);
  },
};
