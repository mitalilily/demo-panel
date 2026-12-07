import { registerCron } from "./index.js";
import { processNextBatchChunk } from "../services/bulkOrderBatch.js";
import logger from "../config/logger.js";

const TAG = "[BulkOrderCron]";

registerCron({
  name: "bulk-order-awb-processor",
  schedule: "* * * * *", // Runs every 1 minute
  handler: async () => {
    const result = await processNextBatchChunk();
    if (result.processed > 0) {
      logger.debug(
        `${TAG} Processed ${result.processed} orders in batch ${result.batchId}. Remaining: ${result.remainingInBatch}`,
      );
    }
  },
});
