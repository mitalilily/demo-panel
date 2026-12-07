import { PickupAddress } from "../models/PickupAddress.js";
import { User } from "../models/User.js";
import { fetchAvailableCouriers, type AvailableCourier } from "./courierAvailability.js";
import {
  createOrder,
  CourierRejectionError,
  type CreateOrderInput,
  type CreateOrderOptions,
} from "./orderCreation.js";
import type { IOrder } from "../models/Order.js";
import logger from "../config/logger.js";

const TAG = "[CourierFallback]";

/** How many further couriers to try after the first rejection. */
const MAX_FALLBACK_ATTEMPTS = Math.max(0, Number(process.env.BULK_FALLBACK_MAX_ATTEMPTS ?? 2) || 0);

export interface CreateWithFallbackResult {
  order: IOrder;
  /** Set only when a courier other than the chosen one booked the shipment. */
  note?: string;
}

interface FallbackOptions extends CreateOrderOptions {
  /** The seller's pricing plan, resolved once by the caller for a whole batch. */
  plan?: string;
}

/**
 * Books an order, and if the chosen courier refuses it, tries the next
 * couriers in the seller's Courier Priority order instead.
 *
 * Only a `CourierRejectionError` is retried: a rejection happens after our own
 * validation and the balance check but before the wallet is debited or the
 * order is saved, so a refused attempt leaves nothing behind. Every other
 * failure — insufficient balance, a duplicate order number, a disabled courier,
 * bad data — is the seller's to fix and is rethrown untouched.
 *
 * B2C only. B2B rates come from `b2bRateCalculation`, so the B2C pricing this
 * uses would quote the wrong amount; a rejected B2B order is left to fail.
 */
export async function createOrderWithPriorityFallback(
  input: CreateOrderInput,
  options: FallbackOptions = {},
): Promise<CreateWithFallbackResult> {
  const { plan, ...createOptions } = options;
  try {
    return { order: await createOrder(input, createOptions) };
  } catch (err) {
    if (!(err instanceof CourierRejectionError) || input.orderType !== "B2C" || MAX_FALLBACK_ATTEMPTS === 0) {
      throw err;
    }

    const alternatives = await resolvePriorityFallbacks(input, new Set([err.courierId]), plan);
    if (alternatives.length === 0) throw err;

    const rejections = [`${err.serviceProvider}: ${err.message}`];
    for (const alt of alternatives) {
      try {
        const order = await createOrder(
          {
            ...input,
            courierId: alt.courierId,
            chargeableWeight: alt.chargeableWeight,
            rate: {
              forward: alt.rate.forward,
              rto: alt.rate.rto,
              codCharges: alt.rate.codCharges,
              otherCharges: alt.rate.otherCharges,
              taxCharges: alt.rate.taxCharges,
              freightCharge: alt.rate.freightCharge,
              totalCharge: alt.rate.totalCharge,
              zone: alt.zone.code,
            },
          },
          createOptions,
        );
        const note = `Booked with ${alt.name} — your higher-priority courier refused it (${err.message})`;
        logger.info(
          `${TAG} ${order.orderId} booked on fallback ${alt.name} after ${err.serviceProvider} refused` +
            ` (charged ₹${alt.rate.totalCharge} vs ₹${input.rate.totalCharge} quoted)`,
        );
        return { order, note };
      } catch (fallbackErr) {
        // Another refusal: note it and move down the priority list. Anything
        // else (no balance for this courier's price, bad data) stops the run.
        if (!(fallbackErr instanceof CourierRejectionError)) throw fallbackErr;
        rejections.push(`${fallbackErr.serviceProvider}: ${fallbackErr.message}`);
      }
    }

    // Every courier tried refused it — report them all so the seller can see
    // this was not one courier having a bad day.
    throw new CourierRejectionError(
      `No courier accepted this order. ${rejections.join(" | ")}`,
      err.courierId,
      err.serviceProvider,
    );
  }
}

/**
 * The next couriers to try, in the seller's priority order.
 *
 * `fetchAvailableCouriers` already ranks by the seller's Courier Priority
 * setting when given their userId, so this re-checks serviceability and
 * pricing for the row and keeps that ranking — dropping couriers already
 * tried. It runs only after a rejection, never on the happy path.
 */
async function resolvePriorityFallbacks(
  input: CreateOrderInput,
  tried: Set<string>,
  plan?: string,
): Promise<AvailableCourier[]> {
  const [pickup, resolvedPlan] = await Promise.all([
    PickupAddress.findById(input.pickupAddressId).select("pincode").lean(),
    plan ? Promise.resolve(plan) : resolvePlan(input.userId),
  ]);
  if (!pickup?.pincode) return [];

  try {
    const couriers = await fetchAvailableCouriers({
      origin: pickup.pincode,
      destination: input.pincode,
      weight: input.weight,
      length: input.length,
      breadth: input.breadth,
      height: input.height,
      paymentType: input.paymentType,
      orderAmount: input.paymentType === "cod" ? input.orderAmount : undefined,
      orderType: input.orderType,
      shipmentFlow: input.shipmentFlow,
      plan: resolvedPlan,
      userId: input.userId,
    });
    return couriers.filter((c) => !tried.has(c.courierId)).slice(0, MAX_FALLBACK_ATTEMPTS);
  } catch (err) {
    // No alternatives is a normal outcome, not a failure of the order.
    logger.debug(`${TAG} Could not list fallback couriers — ${(err as Error).message}`);
    return [];
  }
}

async function resolvePlan(userId: string): Promise<string> {
  const user = await User.findById(userId).select("plan").lean();
  return user?.plan ?? "basic";
}
