import { Order } from "../models/Order.js";
import { manifestOrders, type ManifestResult } from "./manifestService.js";
import { AppError } from "../utils/AppError.js";

export const BULK_MANIFEST_MAX = 500;

/**
 * Bulk manifest guard — all orders must belong to the same service provider.
 * Grouping by provider is enforced at the API boundary so each call produces a
 * single, coherent manifest PDF and pickup request.
 */
export async function bulkManifestB2COrders(
  orderIds: string[],
  userId: string,
): Promise<ManifestResult> {
  if (orderIds.length === 0) {
    throw new AppError(400, "No order IDs provided");
  }
  if (orderIds.length > BULK_MANIFEST_MAX) {
    throw new AppError(400, `Bulk manifest is limited to ${BULK_MANIFEST_MAX} orders per request`);
  }

  const orders = await Order.find({ _id: { $in: orderIds }, userId })
    .select("_id serviceProvider orderType")
    .lean();

  if (orders.length !== orderIds.length) {
    throw new AppError(404, "One or more orders were not found");
  }

  const nonB2C = orders.find((o) => o.orderType !== "B2C");
  if (nonB2C) {
    throw new AppError(400, "Bulk manifest currently supports B2C orders only");
  }

  const providers = new Set(orders.map((o) => o.serviceProvider));
  if (providers.size > 1) {
    throw new AppError(
      400,
      `All orders must use the same service provider — found: ${[...providers].join(", ")}`,
    );
  }

  return manifestOrders(orderIds, userId);
}
