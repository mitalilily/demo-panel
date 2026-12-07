import mongoose from "mongoose";
import { BulkOrderBatch } from "../models/BulkOrderBatch.js";
import { BulkOrderBatchRow } from "../models/BulkOrderBatchRow.js";
import { Order } from "../models/Order.js";
import { generateBatchId } from "./idGenerator.js";
import { type CreateOrderInput } from "./orderCreation.js";
import { createOrderWithPriorityFallback } from "./courierFallback.js";
import { persistPendingBulkOrder, createReferralPendingOrder } from "./bulkOrderCreation.js";
import logger from "../config/logger.js";
import { AppError } from "../utils/AppError.js";
import { runWithConcurrency } from "../utils/concurrency.js";
import { toCsv } from "../utils/csv.js";
import { emitToUser } from "./realtime.js";
import { notifyAsync, notifyAdmins } from "./notificationService.js";
import { notifyCreditUsageIfNeeded } from "./creditBilling.js";
import { cancelOrdersBulk } from "./orderCancellation.js";
import { User } from "../models/User.js";

const TAG = "[BulkOrderBatchService]";

// In-memory cancel signal — set the instant a cancel request arrives so that
// row workers already mid-chunk stop booking new orders without waiting for the
// next DB check. Entries expire after 30 min to avoid unbounded growth.
const cancelledBatches = new Set<string>();

// How many chunks may run in parallel. Each chunk books ORDER_CONCURRENCY orders
// concurrently, so total live courier calls = MAX_PARALLEL_CHUNKS × ORDER_CONCURRENCY.
// Raise carefully — couriers may rate-limit above ~30 concurrent requests.
const MAX_PARALLEL_CHUNKS = Math.max(1, Number(process.env.BULK_MAX_PARALLEL_CHUNKS) || 3);
let activeChunks = 0;

// Orders booked in parallel within one chunk. Each order is dominated by a slow
// courier HTTP call, so this is idle-socket headroom rather than CPU work.
// Lower it if a courier starts rate-limiting us.
const ORDER_CONCURRENCY = Math.max(1, Number(process.env.BULK_ORDER_CONCURRENCY) || 10);

// Total attempts allowed per row before a transient failure becomes permanent.
const MAX_ROW_ATTEMPTS = Math.max(1, Number(process.env.BULK_ORDER_MAX_ATTEMPTS) || 3);

// Rows are inserted in slices so one upload never builds a single huge payload.
const ROW_INSERT_SLICE = 1000;

// Rows claimed per chunk. Smaller chunks rotate between sellers more often, so
// every active upload keeps making visible progress.
const CHUNK_SIZE = Math.max(1, Number(process.env.BULK_ORDER_CHUNK_SIZE) || 100);

// A claim older than this belonged to a run that died mid-chunk. Must stay well
// above the slowest courier booking, or we would reclaim rows still in flight.
const STALE_CLAIM_MS = 15 * 60 * 1000;

// Only failures matching these are retried. Everything else keeps the previous
// behaviour of failing the row immediately, so a retry can never mask a genuine
// rejection (bad pincode, insufficient balance, duplicate order).
const TRANSIENT_ERROR_PATTERNS = [
  /HTTP (?:429|5\d\d)/i,
  /too many requests/i,
  /ECONNRESET|ETIMEDOUT|ECONNABORTED|EAI_AGAIN|ENETUNREACH|EPIPE/i,
  /socket hang up/i,
  /timeout of \d+ms exceeded/i,
  /network error/i,
];

// ── Live progress ──
// Pushed to the batch owner's socket room (team members on the account share
// it). Payloads carry absolute totals, never increments: socket messages are
// not replayed after a disconnect, so the next message must be enough on its own
// to put the progress bar right.

const PROGRESS_EMIT_INTERVAL_MS = 500;
/** Failures carried per message; anything beyond is picked up by the REST resync. */
const MAX_FAILURES_PER_EMIT = 25;
const PROGRESS_FIELDS = "batchId status totalOrders processedCount successCount failedCount labelsStatus labelsBuilt labelsTotal";

export interface BulkBatchProgress {
  batchId: string;
  status: string;
  totalOrders: number;
  processedCount: number;
  successCount: number;
  failedCount: number;
  labelsStatus?: string;
  labelsBuilt?: number;
  labelsTotal?: number;
}

interface FailureNote {
  rowNumber: number;
  orderId?: string;
  error?: string;
  /** Set when the rejected order was kept as a Pending order to reassign. */
  pendingOrderId?: string;
}

interface ProgressState {
  userId: string;
  latest: BulkBatchProgress;
  failures: FailureNote[];
  lastEmitAt: number;
  timer?: NodeJS.Timeout;
}

const progressStates = new Map<string, ProgressState>();

function toProgressSnapshot(doc: Partial<BulkBatchProgress>): BulkBatchProgress {
  return {
    batchId: doc.batchId ?? "",
    status: doc.status ?? "processing",
    totalOrders: doc.totalOrders ?? 0,
    processedCount: doc.processedCount ?? 0,
    successCount: doc.successCount ?? 0,
    failedCount: doc.failedCount ?? 0,
    labelsStatus: doc.labelsStatus,
    labelsBuilt: doc.labelsBuilt,
    labelsTotal: doc.labelsTotal,
  };
}

/**
 * Records progress and pushes it at most every PROGRESS_EMIT_INTERVAL_MS — the
 * first update straight away, later ones coalesced, the last never dropped.
 */
function reportProgress(userId: string, snapshot: BulkBatchProgress, failure?: FailureNote): void {
  let state = progressStates.get(snapshot.batchId);
  if (!state) {
    state = { userId, latest: snapshot, failures: [], lastEmitAt: 0 };
    progressStates.set(snapshot.batchId, state);
  }

  // Concurrent counter updates can resolve out of order. The counters only ever
  // grow, so the snapshot with the highest processed count is the newest.
  if (snapshot.processedCount >= state.latest.processedCount) state.latest = snapshot;
  if (failure && state.failures.length < MAX_FAILURES_PER_EMIT) state.failures.push(failure);

  const sinceLast = Date.now() - state.lastEmitAt;
  if (sinceLast >= PROGRESS_EMIT_INTERVAL_MS) {
    flushProgress(snapshot.batchId);
  } else if (!state.timer) {
    state.timer = setTimeout(() => flushProgress(snapshot.batchId), PROGRESS_EMIT_INTERVAL_MS - sinceLast);
  }
}

function flushProgress(batchId: string, final = false): void {
  const state = progressStates.get(batchId);
  if (!state) return;
  if (state.timer) clearTimeout(state.timer);
  state.timer = undefined;

  emitToUser(state.userId, "bulk:progress", { ...state.latest, newFailures: state.failures });
  state.failures = [];
  state.lastEmitAt = Date.now();

  if (final) progressStates.delete(batchId);
}

function isTransientFailure(message: string): boolean {
  return TRANSIENT_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}


export async function createBulkOrderBatch(opts: {
  userId: string;
  flow: "B2C" | "B2B";
  fileName?: string;
  rows: Array<Record<string, any>>;
  isReferral?: boolean;
}): Promise<{ batchId: string; totalOrders: number; status: string }> {
  if (!opts.rows || opts.rows.length === 0) {
    throw new AppError(400, "No orders provided for bulk batch");
  }

  const batchId = await generateBatchId();
  const userObjectId = new mongoose.Types.ObjectId(opts.userId);

  const rowDocs = opts.rows.map((orderData, index) => ({
    batchId,
    rowNumber: index + 1,
    orderData,
    status: "queued" as const,
    attempts: 0,
    clientOrderId: typeof orderData.orderId === "string" ? orderData.orderId.trim() : undefined,
  }));

  // Rows go in before the batch document, so a batch is never visible to the
  // processor without its rows. If the batch insert fails we drop the orphans.
  for (let i = 0; i < rowDocs.length; i += ROW_INSERT_SLICE) {
    await BulkOrderBatchRow.insertMany(rowDocs.slice(i, i + ROW_INSERT_SLICE));
  }

  let batch;
  try {
    batch = await BulkOrderBatch.create({
      batchId,
      userId: userObjectId,
      flow: opts.flow,
      fileName: opts.fileName,
      isReferral: opts.isReferral ?? false,
      status: "queued",
      totalOrders: rowDocs.length,
      processedCount: 0,
      successCount: 0,
      failedCount: 0,
    });
  } catch (err) {
    await BulkOrderBatchRow.deleteMany({ batchId }).catch(() => {});
    throw err;
  }

  logger.info(`${TAG} Created batch ${batchId} for userId=${opts.userId} with ${rowDocs.length} orders`);

  // Trigger all parallel chunk slots immediately
  for (let i = 0; i < MAX_PARALLEL_CHUNKS; i++) {
    setImmediate(() => {
      processNextBatchChunk().catch((err) => {
        logger.error(`${TAG} Error in background trigger for batch ${batchId}:`, err);
      });
    });
  }

  return {
    batchId: batch.batchId,
    totalOrders: batch.totalOrders,
    status: batch.status,
  };
}

export async function processNextBatchChunk(batchSize = CHUNK_SIZE): Promise<{
  processed: number;
  batchId?: string;
  remainingInBatch?: number;
}> {
  if (activeChunks >= MAX_PARALLEL_CHUNKS) {
    logger.debug(`${TAG} All ${MAX_PARALLEL_CHUNKS} chunk slots busy, skipping this run`);
    return { processed: 0 };
  }

  activeChunks++;
  try {
    // 1. Take the least-recently-served active batch. Batches never served yet
    // sort first (a missing lastChunkAt sorts lowest), so a fresh upload gets a
    // chunk immediately instead of queueing behind a large one. Marking it
    // processing and stamping the rotation happen in the same atomic update.
    const batch = await BulkOrderBatch.findOneAndUpdate(
      { status: { $in: ["queued", "processing"] } },
      { $set: { status: "processing", lastChunkAt: new Date() } },
      { sort: { lastChunkAt: 1, createdAt: 1 }, returnDocument: "after" },
    );

    if (!batch) {
      return { processed: 0 };
    }

    // 2. Release rows stranded in "processing" by a run that died mid-chunk.
    // Without this they would block the batch from ever finishing.
    const reclaimed = await BulkOrderBatchRow.updateMany(
      {
        batchId: batch.batchId,
        status: "processing",
        updatedAt: { $lt: new Date(Date.now() - STALE_CLAIM_MS) },
      },
      { $set: { status: "queued" }, $unset: { claimToken: "" } },
    );
    if (reclaimed.modifiedCount > 0) {
      logger.warn(`${TAG} Reclaimed ${reclaimed.modifiedCount} stale rows for batch ${batch.batchId}`);
    }

    // 3. Claim a chunk. The claim is a conditional update, so a second worker
    // can never process the same row, and the token tells us what we won.
    const claimToken = new mongoose.Types.ObjectId().toString();
    const candidates = await BulkOrderBatchRow.find({ batchId: batch.batchId, status: "queued" })
      .sort({ rowNumber: 1 })
      .limit(batchSize)
      .select("_id")
      .lean();

    if (candidates.length > 0) {
      await BulkOrderBatchRow.updateMany(
        { _id: { $in: candidates.map((c) => c._id) }, status: "queued" },
        { $set: { status: "processing", claimToken }, $inc: { attempts: 1 } },
      );
    }

    const claimed = await BulkOrderBatchRow.find({ batchId: batch.batchId, claimToken })
      .sort({ rowNumber: 1 })
      .lean();

    // If the batch was cancelled between our claim and now, abort this chunk.
    const freshStatus = await BulkOrderBatch.findOne({ batchId: batch.batchId }).select("status").lean();
    if (freshStatus?.status === "cancelled") {
      if (claimed.length > 0) {
        await BulkOrderBatchRow.updateMany(
          { batchId: batch.batchId, claimToken },
          { $set: { status: "cancelled" }, $unset: { claimToken: "" } },
        );
      }
      return { processed: 0 };
    }

    if (claimed.length === 0) {
      const result = await finalizeIfComplete(batch.batchId, batch.totalOrders);
      await scheduleAfterEmptyClaim(batch.batchId, result.remainingInBatch ?? 0, batchSize);
      return result;
    }

    // 4. Hold back rows that reuse a clientOrderId claimed by an earlier row in
    // this chunk. The duplicate guard inside createOrder is a check-then-act, so
    // two rows sharing an id could both pass it concurrently and double-charge
    // the seller. The first occurrence proceeds; later ones fail as duplicates,
    // as the synchronous bulk path already does.
    let chunkSuccess = 0;
    let chunkFailed = 0;
    let chunkDeferred = 0;
    const userId = batch.userId.toString();

    // Each outcome is written the moment the order finishes, not at the end of
    // the chunk. That keeps progress live, and means a crash mid-chunk loses
    // nothing already booked — those rows are no longer "processing", so
    // recovery cannot book them a second time.
    const resolveRow = async (
      row: (typeof claimed)[number],
      outcome: "success" | "failed" | "deferred",
      set: Record<string, unknown>,
    ): Promise<void> => {
      // Matching on claimToken means only the run that owns the row can resolve
      // it, so a row reclaimed by another run is never counted twice.
      const written = await BulkOrderBatchRow.updateOne(
        { _id: row._id, claimToken },
        { $set: { ...set, status: outcome === "deferred" ? "queued" : outcome }, $unset: { claimToken: "" } },
      );
      if (written.modifiedCount === 0) return;

      if (outcome === "deferred") {
        chunkDeferred++;
        return;
      }
      if (outcome === "success") chunkSuccess++;
      else chunkFailed++;

      // Deferred rows stay queued, so only final outcomes advance the counters.
      const counts = await BulkOrderBatch.findOneAndUpdate(
        { _id: batch._id },
        {
          $inc: {
            processedCount: 1,
            successCount: outcome === "success" ? 1 : 0,
            failedCount: outcome === "failed" ? 1 : 0,
          },
        },
        { returnDocument: "after", projection: PROGRESS_FIELDS },
      ).lean();

      if (counts) {
        reportProgress(
          userId,
          toProgressSnapshot(counts),
          outcome === "failed"
            ? {
              rowNumber: row.rowNumber,
              orderId: row.clientOrderId,
              error: set.error as string | undefined,
              pendingOrderId: set.orderId as string | undefined,
            }
            : undefined,
        );
      }
    };

    /**
     * Keeps a row the courier rejected as a Pending order, exactly as uploads
     * under 100 rows already do, so the seller can reassign a courier from the
     * Orders page instead of fixing and re-uploading the file. Duplicates and
     * rows missing a courier, pickup or rate are not saved. If a crashed run
     * already saved this row, that earlier pending order is reused.
     */
    const savePendingOrder = async (row: (typeof claimed)[number], error: string): Promise<string | undefined> => {
      const saved = await persistPendingBulkOrder(row.orderData as Omit<CreateOrderInput, "userId">, userId, error)
        .catch((err) => {
          logger.warn(`${TAG} Could not save row ${row.rowNumber} as pending — ${(err as Error).message}`);
          return undefined;
        });
      if (saved) return saved.orderId;
      // Only this row's own earlier attempt counts — not another row's order.
      if (!row.clientOrderId || row.attempts <= 1) return undefined;

      const earlier = await Order.findOne({
        userId: batch.userId,
        clientOrderId: row.clientOrderId,
        status: "created",
        createdAt: { $gte: batch.createdAt },
      }).select("orderId").lean();
      return earlier?.orderId;
    };

    const eligible: typeof claimed = [];
    const claimedBy = new Map<string, number>();

    for (const row of claimed) {
      const key = (row.clientOrderId || "").trim().toLowerCase();
      if (key && claimedBy.has(key)) {
        await resolveRow(row, "failed", { error: `Duplicate of row ${claimedBy.get(key)} in this upload` });
        continue;
      }
      if (key) claimedBy.set(key, row.rowNumber);
      eligible.push(row);
    }

    logger.debug(
      `${TAG} Processing chunk of ${eligible.length} orders for batch ${batch.batchId} ` +
        `at concurrency ${ORDER_CONCURRENCY} (Total: ${batch.totalOrders}, Processed so far: ${batch.processedCount})`,
    );

    // Resolved once for the chunk: every row shares it, and courier fallback
    // needs it to re-price. One query instead of one per rejected row.
    const seller = await User.findById(batch.userId).select("plan").lean();
    const plan = seller?.plan ?? "basic";

    await runWithConcurrency(eligible, ORDER_CONCURRENCY, async (row) => {
      // Stop booking the moment a cancel arrives — mark this row cancelled and
      // skip the courier call entirely.
      if (cancelledBatches.has(batch.batchId)) {
        await BulkOrderBatchRow.updateOne(
          { _id: row._id, claimToken },
          { $set: { status: "cancelled" }, $unset: { claimToken: "" } },
        ).catch(() => {});
        return;
      }

      let outcome: "success" | "failed" | "deferred";
      let set: Record<string, unknown>;

      try {
        if (batch.isReferral) {
          // Referral orders go to Pending (status: "created") without courier booking.
          // The seller assigns couriers from the Orders page.
          const alreadyPending = row.clientOrderId && row.attempts > 1
            ? await Order.findOne({
              userId: batch.userId,
              status: { $ne: "cancelled" },
              $or: [{ clientOrderId: row.clientOrderId }, { orderId: row.clientOrderId }],
              createdAt: { $gte: batch.createdAt },
            }).select("orderId").lean()
            : null;

          if (alreadyPending) {
            outcome = "success";
            set = { orderId: alreadyPending.orderId };
          } else {
            const order = await createReferralPendingOrder(
              row.orderData as Omit<CreateOrderInput, "userId">,
              userId,
            );
            if (order) {
              outcome = "success";
              set = { orderId: order.orderId };
            } else {
              outcome = "failed";
              set = { error: "Missing required fields (courier, pickup address, or rate)" };
            }
          }
        } else {
          // Normal B2C / B2B flow — book with courier.
          const alreadyCreated = row.clientOrderId && row.attempts > 1
            ? await Order.findOne({
              userId: batch.userId,
              status: { $ne: "cancelled" },
              $or: [{ clientOrderId: row.clientOrderId }, { orderId: row.clientOrderId }],
              createdAt: { $gte: batch.createdAt },
            }).select("orderId awb").lean()
            : null;

          if (alreadyCreated?.awb) {
            outcome = "success";
            set = { orderId: alreadyCreated.orderId, awb: alreadyCreated.awb };
          } else {
            const { order, note } = await createOrderWithPriorityFallback(
              { ...row.orderData, userId } as CreateOrderInput,
              { bulk: true, plan },
            );
            outcome = "success";
            set = { orderId: order.orderId, awb: order.awb, ...(note ? { note } : {}) };
          }
        }
      } catch (err: any) {
        const message = err instanceof AppError ? err.message : err.message || "Order creation failed";
        outcome = isTransientFailure(message) && row.attempts < MAX_ROW_ATTEMPTS ? "deferred" : "failed";
        set = { error: message };
        if (outcome === "deferred") {
          logger.warn(
            `${TAG} Row ${row.rowNumber} deferred (attempt ${row.attempts}/${MAX_ROW_ATTEMPTS}) — ${message}`,
          );
        }
      }

      if (outcome === "failed" && !batch.isReferral) {
        const pendingOrderId = await savePendingOrder(row, set.error as string);
        if (pendingOrderId) {
          set = { error: `${set.error}. Saved under Pending so a courier can be reassigned.`, orderId: pendingOrderId };
        }
      }

      // Kept apart from the booking above: if recording a successful booking
      // fails, the row must not be marked failed — the order exists, and a
      // seller re-uploading it would ship it twice. Left as "processing", it is
      // reclaimed later and the idempotency check above recovers it.
      try {
        await resolveRow(row, outcome, set);
      } catch (err) {
        logger.error(
          `${TAG} Could not record ${outcome} for row ${row.rowNumber} of ${batch.batchId} — ${(err as Error).message}`,
        );
      }
    });

    const remaining = await BulkOrderBatchRow.countDocuments({
      batchId: batch.batchId,
      status: { $in: ["queued", "processing"] },
    });

    logger.debug(
      `${TAG} Completed chunk for batch ${batch.batchId}: +${chunkSuccess} success, +${chunkFailed} failed, ` +
        `${chunkDeferred} deferred. Remaining: ${remaining}`,
    );

    if (remaining === 0) {
      await finalizeIfComplete(batch.batchId, batch.totalOrders);
    }

    // Keep the single processing chain alive while ANY batch still has work.
    // Without this, finishing one seller batch would stall every other active
    // batch until the next cron tick. Only reachable after real work was done,
    // so a batch that can never progress cannot spin here.
    const moreWork = remaining > 0
      || (await BulkOrderBatch.countDocuments({ status: { $in: ["queued", "processing"] } })) > 0;

    if (moreWork) {
      // Deferred rows mean a courier is likely throttling us, so back off harder
      // than the usual breather before the next chunk.
      const nextDelayMs = chunkDeferred > 0 ? 5000 : 500;
      // Spin up as many parallel chains as there are free slots, so all capacity
      // is used immediately rather than waiting for this chain's next tick.
      const freeSlots = MAX_PARALLEL_CHUNKS - activeChunks;
      for (let i = 0; i < freeSlots; i++) {
        setTimeout(() => {
          processNextBatchChunk(batchSize).catch((err) => {
            logger.error(`${TAG} Error continuing batch ${batch.batchId}:`, err);
          });
        }, nextDelayMs + i * 100);
      }
    }

    return {
      processed: chunkSuccess + chunkFailed,
      batchId: batch.batchId,
      remainingInBatch: remaining,
    };
  } finally {
    activeChunks--;
  }
}

/** How long to wait before re-checking a batch whose remaining rows are all in flight. */
const IN_FLIGHT_RECHECK_MS = 60_000;

/**
 * Keeps the processing chain alive after a pass that claimed nothing.
 *
 * Without this the chain simply ends. That strands two cases: another seller's
 * batch that still has queued rows (served next, quickly), and this batch's own
 * rows left in "processing" by a run that died mid-chunk — those only become
 * claimable once stale, so they are re-checked on a slow timer rather than in a
 * tight loop.
 */
async function scheduleAfterEmptyClaim(batchId: string, inFlight: number, batchSize: number): Promise<void> {
  const otherActive = await BulkOrderBatch.distinct("batchId", {
    status: { $in: ["queued", "processing"] },
    batchId: { $ne: batchId },
  });
  const othersHaveWork = otherActive.length > 0
    && (await BulkOrderBatchRow.exists({ batchId: { $in: otherActive }, status: "queued" })) !== null;

  let delayMs: number | undefined;
  if (othersHaveWork) delayMs = 500;
  else if (inFlight > 0) delayMs = IN_FLIGHT_RECHECK_MS;
  if (delayMs === undefined) return;

  if (inFlight > 0 && !othersHaveWork) {
    logger.debug(`${TAG} Batch ${batchId} has ${inFlight} row(s) in flight — re-checking in ${delayMs / 1000}s`);
  }

  setTimeout(() => {
    processNextBatchChunk(batchSize).catch((err) => {
      logger.error(`${TAG} Error re-checking batches:`, err);
    });
  }, delayMs);
}

/**
 * Closes out a batch with no claimable rows left. Refuses to finalize a batch
 * whose rows are missing from `bulk_order_batch_rows` — that means the legacy
 * embedded rows were never moved across, and silently completing it would lose
 * the seller's orders.
 */
async function finalizeIfComplete(
  batchId: string,
  totalOrders: number,
): Promise<{ processed: number; batchId: string; remainingInBatch?: number }> {
  const rowCount = await BulkOrderBatchRow.countDocuments({ batchId });

  if (rowCount < totalOrders) {
    logger.error(
      `${TAG} Batch ${batchId} has ${rowCount} of ${totalOrders} rows in bulk_order_batch_rows — ` +
        `refusing to finalize. Run "npm run migrate:up" to move legacy embedded rows.`,
    );
    return { processed: 0, batchId };
  }

  const remaining = await BulkOrderBatchRow.countDocuments({
    batchId,
    status: { $in: ["queued", "processing"] },
  });
  if (remaining > 0) {
    return { processed: 0, batchId, remainingInBatch: remaining };
  }

  // The rows are the record of truth. The running counters are updated in a
  // separate write per order, so a crash between the two can leave them short;
  // settling them from the rows here means a finished batch always adds up.
  const [successCount, failedCount] = await Promise.all([
    BulkOrderBatchRow.countDocuments({ batchId, status: "success" }),
    BulkOrderBatchRow.countDocuments({ batchId, status: "failed" }),
  ]);
  const status = failedCount === 0 ? "completed" : successCount === 0 ? "failed" : "partial";

  // Conditional on the batch still being open, so finishing happens exactly
  // once — the summary notification must never go out twice.
  const finished = await BulkOrderBatch.findOneAndUpdate(
    { batchId, status: { $in: ["queued", "processing"] } },
    {
      $set: {
        status,
        successCount,
        failedCount,
        processedCount: successCount + failedCount,
        // Labels are no longer pre-built after an upload — each is rendered
        // when first opened or printed — so there is nothing to wait for.
        labelsStatus: "done",
        labelsBuilt: 0,
        labelsTotal: successCount,
      },
    },
    { returnDocument: "after", projection: `${PROGRESS_FIELDS} userId flow fileName` },
  ).lean();

  if (!finished) return { processed: 0, batchId, remainingInBatch: 0 };

  logger.info(`${TAG} Batch ${batchId} finished — status=${status} success=${successCount} failed=${failedCount}`);

  reportProgress(finished.userId.toString(), toProgressSnapshot(finished));
  flushProgress(batchId, true);

  onBatchFinished({
    batchId,
    userId: finished.userId.toString(),
    flow: finished.flow,
    fileName: finished.fileName,
    totalOrders: finished.totalOrders,
    successCount,
    failedCount,
  }).catch((err) => {
    logger.error(`${TAG} Post-finish tasks failed for ${batchId} — ${(err as Error).message}`);
  });

  return { processed: 0, batchId, remainingInBatch: 0 };
}

interface FinishedBatch {
  batchId: string;
  userId: string;
  flow: string;
  fileName?: string;
  totalOrders: number;
  successCount: number;
  failedCount: number;
}

/**
 * Everything a single order would have done for itself, done once for the
 * whole upload: one summary to the seller, one to admins, one credit-usage
 * check. Bulk orders skip these while booking (see CreateOrderOptions.bulk) —
 * per order, a 1,600-row upload meant 1,600 notifications and emails. Labels
 * are not pre-built: each is rendered when the seller opens or prints it.
 */
async function onBatchFinished(batch: FinishedBatch): Promise<void> {
  const uploadPath = `/orders/${batch.flow === "B2B" ? "b2b" : "b2c"}/bulk-upload?batch=${encodeURIComponent(batch.batchId)}`;
  const summary = {
    batchId: batch.batchId,
    fileName: batch.fileName || batch.batchId,
    totalOrders: batch.totalOrders,
    successCount: batch.successCount,
    failedCount: batch.failedCount,
    uploadPath,
    pendingCount: await BulkOrderBatchRow.countDocuments({
      batchId: batch.batchId,
      status: "failed",
      orderId: { $exists: true, $ne: null },
    }),
  };

  notifyAsync({ userId: batch.userId, event: "bulk.completed", data: summary });

  const seller = await User.findById(batch.userId).select("name firstName businessName").lean();
  notifyAdmins("admin.bulk_completed", {
    ...summary,
    sellerName: seller?.businessName ?? seller?.name ?? seller?.firstName ?? "A seller",
  });

  if (batch.successCount > 0) {
    const [charged] = await BulkOrderBatchRow.aggregate<{ total: number }>([
      { $match: { batchId: batch.batchId, status: "success" } },
      { $group: { _id: null, total: { $sum: "$orderData.rate.totalCharge" } } },
    ]);
    if (charged?.total > 0) {
      await notifyCreditUsageIfNeeded(batch.userId, `Bulk upload ${summary.fileName}`, charged.total);
    }
  }

}

export async function cancelBulkOrderBatch(
  batchId: string,
  userId: string,
): Promise<{ cancelledQueued: number; cancelledOrders: number }> {
  const batch = await BulkOrderBatch.findOneAndUpdate(
    { batchId, userId: new mongoose.Types.ObjectId(userId), status: { $in: ["queued", "processing"] } },
    { $set: { status: "cancelled" } },
    { returnDocument: "after" },
  );

  if (!batch) {
    throw new AppError(404, "Batch not found or already finished");
  }

  // Signal all running chunk workers to stop booking immediately.
  cancelledBatches.add(batchId);
  setTimeout(() => cancelledBatches.delete(batchId), 30 * 60 * 1000);

  const cancelledRows = await BulkOrderBatchRow.updateMany(
    { batchId, status: "queued" },
    { $set: { status: "cancelled" } },
  );

  const rowsWithOrders = await BulkOrderBatchRow.find(
    { batchId, status: { $in: ["success", "processing"] }, orderId: { $exists: true, $ne: "" } },
  ).select("orderId").lean();

  const orderIds = [...new Set(rowsWithOrders.map((r) => r.orderId as string).filter(Boolean))];

  if (orderIds.length > 0) {
    cancelOrdersBulk(orderIds, userId, "Bulk upload cancelled by seller").catch((err) => {
      logger.error(`${TAG} Background cancel for batch ${batchId} failed — ${(err as Error).message}`);
    });
  }

  emitToUser(userId, "bulk:progress", toProgressSnapshot({
    batchId,
    status: "cancelled",
    totalOrders: batch.totalOrders,
    processedCount: batch.processedCount,
    successCount: batch.successCount,
    failedCount: batch.failedCount,
  }));

  logger.info(
    `${TAG} Batch ${batchId} cancelled — ${cancelledRows.modifiedCount} queued rows stopped, ${orderIds.length} orders queued for cancellation`,
  );

  return { cancelledQueued: cancelledRows.modifiedCount, cancelledOrders: orderIds.length };
}

export async function getBulkBatchStatus(batchId: string, userId: string): Promise<{
  batchId: string;
  flow: string;
  fileName?: string;
  status: string;
  totalOrders: number;
  processedCount: number;
  successCount: number;
  failedCount: number;
  progressPercent: number;
  /** Only present when status is "cancelled" — how many created orders are now cancelled. */
  cancelledOrderCount?: number;
  labelsStatus?: string;
  labelsBuilt?: number;
  labelsTotal?: number;
  createdAt: Date;
  updatedAt: Date;
  errors?: Array<{ rowNumber: number; orderId?: string; error?: string; pendingOrderId?: string }>;
  /** Rows booked on a lower-priority courier because the first one refused. */
  reassigned?: Array<{ rowNumber: number; orderId?: string; awb?: string; note: string }>;
}> {
  const batch = await BulkOrderBatch.findOne({
    batchId,
    userId: new mongoose.Types.ObjectId(userId),
  }).lean();

  if (!batch) {
    throw new AppError(404, "Bulk order batch not found");
  }

  // First 100 errors for quick inspection
  const failedRows = await BulkOrderBatchRow.find({ batchId, status: "failed" })
    .sort({ rowNumber: 1 })
    .limit(100)
    .select("rowNumber orderId clientOrderId error")
    .lean();

  // Successful rows that did not go out on the courier they were quoted for.
  const reassignedRows = await BulkOrderBatchRow.find({ batchId, status: "success", note: { $exists: true } })
    .sort({ rowNumber: 1 })
    .limit(100)
    .select("rowNumber orderId awb note")
    .lean();

  const progressPercent = batch.totalOrders > 0
    ? Math.min(100, Math.round((batch.processedCount / batch.totalOrders) * 100))
    : 0;

  let cancelledOrderCount: number | undefined;
  if (batch.status === "cancelled" && batch.successCount > 0) {
    const successRows = await BulkOrderBatchRow.find(
      { batchId, status: "success", orderId: { $exists: true, $ne: "" } },
    ).select("orderId").lean();
    const orderIds = successRows.map((r) => r.orderId as string).filter(Boolean);
    // Count any order where cancellation was attempted: confirmed/pending covers
    // success and courier-queued cases; failed means we tried but courier rejected;
    // status "cancelled" catches orders that were directly marked without the
    // cancellationStatus field (e.g. no-AWB orders). Including "failed" ensures
    // the bar reaches 100% even when some courier API calls are rejected.
    cancelledOrderCount = orderIds.length > 0
      ? await Order.countDocuments({
          orderId: { $in: orderIds },
          $or: [
            { status: "cancelled" },
            { cancellationStatus: { $in: ["pending", "confirmed", "failed"] } },
          ],
        })
      : 0;
  }

  return {
    batchId: batch.batchId,
    flow: batch.flow,
    fileName: batch.fileName,
    status: batch.status,
    totalOrders: batch.totalOrders,
    processedCount: batch.processedCount,
    successCount: batch.successCount,
    failedCount: batch.failedCount,
    progressPercent,
    cancelledOrderCount,
    labelsStatus: batch.labelsStatus,
    labelsBuilt: batch.labelsBuilt,
    labelsTotal: batch.labelsTotal,
    createdAt: batch.createdAt,
    updatedAt: batch.updatedAt,
    errors: failedRows.map((r) => ({
      rowNumber: r.rowNumber,
      orderId: r.clientOrderId || r.orderId,
      // A failed row only carries an orderId when it was kept as a Pending order.
      pendingOrderId: r.orderId,
      error: r.error,
    })),
    reassigned: reassignedRows.map((r) => ({
      rowNumber: r.rowNumber,
      orderId: r.orderId,
      awb: r.awb,
      note: r.note as string,
    })),
  };
}

/**
 * Picks up bulk batches left unfinished and restarts the processing chain.
 *
 * Processing is driven by an in-process timer, so a restart or crash mid-batch
 * leaves rows queued with nothing to claim them. In production the cron would
 * eventually notice; in development crons are disabled entirely, so without this
 * the rows wait forever.
 *
 * Rows are the source of truth: if any remain unfinished the batch is still
 * live, whatever its status says. That also repairs a batch wrongly marked
 * terminal, which is otherwise unreachable because chunk selection only ever
 * looks at queued and processing batches.
 */
export async function resumeInterruptedBatches(): Promise<{ resumed: number; repaired: number; labels: number }> {
  const labels = await resumeLabelBuilds();

  const unfinished = await BulkOrderBatchRow.distinct("batchId", {
    status: { $in: ["queued", "processing"] },
  });

  if (unfinished.length === 0) return { resumed: 0, repaired: 0, labels };

  const repaired = await BulkOrderBatch.updateMany(
    { batchId: { $in: unfinished }, status: { $in: ["completed", "partial", "failed"] } },
    { $set: { status: "processing" } },
  );

  if (repaired.modifiedCount > 0) {
    logger.warn(
      `${TAG} ${repaired.modifiedCount} batch(es) were marked finished while rows were still pending — reopened`,
    );
  }
  logger.info(`${TAG} Resuming ${unfinished.length} unfinished batch(es): ${unfinished.join(", ")}`);

  for (let i = 0; i < MAX_PARALLEL_CHUNKS; i++) {
    setImmediate(() => {
      processNextBatchChunk().catch((err) => {
        logger.error(`${TAG} Error resuming batches on startup:`, err);
      });
    });
  }

  return { resumed: unfinished.length, repaired: repaired.modifiedCount, labels };
}

/**
 * Releases batches left at "pending"/"building" by the old label pre-build, so
 * their upload page stops waiting on labels. Nothing is rendered here — labels
 * are built when opened.
 */
async function resumeLabelBuilds(): Promise<number> {
  const released = await BulkOrderBatch.updateMany(
    { labelsStatus: { $in: ["pending", "building"] } },
    { $set: { labelsStatus: "done" } },
  );
  if (released.modifiedCount > 0) {
    logger.info(`${TAG} Released ${released.modifiedCount} batch(es) waiting on the old label pre-build`);
  }
  return released.modifiedCount;
}

export interface ActiveBulkBatch extends BulkBatchProgress {
  flow: string;
  fileName?: string;
  createdAt: Date;
}

/**
 * The seller's uploads still being processed, newest first. Lets the upload page
 * and the header pick a batch back up after a refresh or navigation — without
 * it the seller loses sight of an upload that is still booking, and may upload
 * the same file again.
 */
export async function listActiveBulkBatches(userId: string): Promise<ActiveBulkBatch[]> {
  const batches = await BulkOrderBatch.find({
    userId: new mongoose.Types.ObjectId(userId),
    status: { $in: ["queued", "processing"] },
  })
    .sort({ createdAt: -1 })
    .limit(10)
    .select(`${PROGRESS_FIELDS} flow fileName createdAt`)
    .lean();

  return batches.map((b) => ({
    ...toProgressSnapshot(b),
    flow: b.flow,
    fileName: b.fileName,
    createdAt: b.createdAt,
  }));
}

/**
 * Every failed row of one of the seller's uploads, as CSV — with enough of the
 * original order to find and fix the row, and the reason it failed. The status
 * endpoint only returns the first 100 failures; this has all of them.
 */
export async function exportFailedRowsCsv(
  batchId: string,
  userId: string,
): Promise<{ fileName: string; csv: string }> {
  const batch = await BulkOrderBatch.findOne({ batchId, userId: new mongoose.Types.ObjectId(userId) })
    .select("batchId fileName")
    .lean();
  if (!batch) throw new AppError(404, "Bulk order batch not found");

  const rows = await BulkOrderBatchRow.find({ batchId, status: "failed" })
    .sort({ rowNumber: 1 })
    .select("rowNumber clientOrderId orderId error orderData")
    .lean();

  const field = (data: Record<string, unknown> | undefined, key: string) => data?.[key] ?? "";
  const csv = toCsv([
    ["Row", "Order ID", "Buyer name", "Buyer phone", "Pincode", "City", "State", "Payment", "Order amount", "Reason", "Pending order (reassign courier)"],
    ...rows.map((r) => {
      const d = r.orderData as Record<string, unknown> | undefined;
      return [
        r.rowNumber,
        r.clientOrderId ?? field(d, "orderId"),
        field(d, "buyerName"),
        field(d, "buyerPhone"),
        field(d, "pincode"),
        field(d, "city"),
        field(d, "state"),
        field(d, "paymentType"),
        field(d, "orderAmount"),
        r.error ?? "",
        r.orderId ?? "",
      ];
    }),
  ]);

  const base = (batch.fileName || batch.batchId).replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "_");
  return { fileName: `${base}-failed-rows.csv`, csv };
}
