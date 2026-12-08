import mongoose from "mongoose";
import { Order, type IOrder } from "../models/Order.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { Courier } from "../models/Courier.js";
import { getProviderForOrder, type OrderCreationParams } from "./providers/index.js";
import { createOrder as createManualOrder } from "./manualCourierService.js";
import { getWalletByUserId, createWalletTransaction } from "./wallet.js";
import { getCreditSummary, notifyCreditUsageIfNeeded } from "./creditBilling.js";
import { TransactionType } from "../models/WalletTransaction.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { notifyAsync, notifyAdmins } from "./notificationService.js";
import { User } from "../models/User.js";
import { getOrderLabel } from "./documents/index.js";
import { generateOrderId } from "./idGenerator.js";
import { isCourierDisabledForSeller } from "./courierPriority.js";
import { notifyShopifyFulfillment, syncOrderToShopify } from "./shopifyAppWebhook.service.js";
import logger from "../config/logger.js";
import { AppError } from "../utils/AppError.js";
import { verifyActiveGst, type GstVerificationSummary } from "./gstVerification.js";

const TAG = "[OrderCreation]";
let transactionSupportCache: Promise<boolean> | null = null;

export class OrderCreationError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "OrderCreationError";
  }
}

/**
 * The courier itself refused the shipment — everything on our side was fine.
 * Thrown only after the local document validated and the balance check passed,
 * and always before the wallet is touched or the order is saved, so nothing
 * needs undoing. Its own type lets callers retry on another courier without
 * matching on message text (see `services/courierFallback.ts`).
 */
export class CourierRejectionError extends OrderCreationError {
  constructor(
    message: string,
    readonly courierId: string,
    readonly serviceProvider: string,
  ) {
    super(502, message);
    this.name = "CourierRejectionError";
  }
}

export interface CreateOrderInput {
  userId: string;
  existingOrderId?: string;
  orderId?: string;
  channel?: string;
  shopDomain?: string;
  channelOrderId?: string;
  channelOrderName?: string;
  channelOrderStatus?: string;
  orderDate: string;
  orderType: "B2B" | "B2C";
  shipmentFlow?: "forward" | "reverse";
  paymentType: "prepaid" | "cod";

  // Delivery
  buyerName: string;
  buyerPhone: string;
  buyerEmail?: string;
  address: string;
  address2?: string;
  city: string;
  state: string;
  pincode: string;

  // Package (used for B2C single-package; for B2B these hold aggregate/primary values)
  weight: number; // grams
  length: number; // cm
  breadth: number; // cm
  height: number; // cm
  chargeableWeight: number; // grams (client-provided, will be recalculated)

  // Products & value
  products: Array<{
    name: string;
    unitPrice: number;
    quantity: number;
    sku?: string;
    hsn?: string;
    taxRate?: number;
  }>;
  orderAmount: number;
  codAmount: number;
  discount?: number;

  // Selected courier
  courierId: string;

  // Pickup
  pickupAddressId: string;
  preferredPickupDate: string;
  preferredPickupTime: string;

  // Rate snapshot from courier selection step
  rate: {
    forward: number;
    rto: number;
    codCharges: number;
    otherCharges: number;
    taxCharges?: number;
    freightCharge: number;
    totalCharge: number;
    zone: string;
  };

  // ── B2B-specific fields (optional, only for orderType === "B2B") ──
  companyName?: string;
  companyGst?: string;

  /** Multi-box packages for B2B */
  packages?: Array<{
    boxId: string;
    quantity?: number; // identical-box count, defaults to 1
    weight: number; // kg per box
    length: number; // cm
    breadth: number; // cm
    height: number; // cm
  }>;

  /** Invoice details for B2B */
  invoices?: Array<{
    invoiceNumber: string;
    invoiceDate: string;
    invoiceValue: number;
    ebn?: string;
    ebnExpiry?: string; // YYYY-MM-DD
    fileUrl?: string;
  }>;

  /** Detailed B2B charges breakdown */
  chargesBreakdown?: {
    baseFreight: number;
    overheads: Array<{
      code: string;
      name: string;
      type: string;
      amount: number;
    }>;
    total: number;
  };
}

// ── Helpers ──

function calculateChargeableWeight(
  weightG: number,
  length: number,
  breadth: number,
  height: number,
): number {
  const volumetricG = (length * breadth * height) / 5; // dimensions in cm → grams
  return Math.ceil(Math.max(weightG, volumetricG));
}

/** B2B chargeable weight: sum of per-box max(dead, volumetric) in kg × box quantity, then convert to grams */
export function calculateB2bChargeableWeight(
  packages: Array<{ quantity?: number; weight: number; length: number; breadth: number; height: number }>,
  volumetricDivisor = 5000,
): number {
  let totalKg = 0;
  for (const pkg of packages) {
    const qty = Math.max(1, Math.floor(pkg.quantity ?? 1));
    const volumetricKg = (pkg.length * pkg.breadth * pkg.height) / volumetricDivisor;
    totalKg += Math.max(pkg.weight, volumetricKg) * qty;
  }
  return Math.ceil(totalKg * 1000); // return in grams for consistency with Order model
}

async function supportsMongoTransactions(): Promise<boolean> {
  if (!transactionSupportCache) {
    transactionSupportCache = (async () => {
      try {
        const adminDb = mongoose.connection.db?.admin();
        if (!adminDb) return false;
        const status = await adminDb.command({ replSetGetStatus: 1 });
        return Boolean(status?.ok);
      } catch {
        logger.warn(`${TAG} MongoDB replica set not detected; using non-transactional order persistence`);
        return false;
      }
    })();
  }
  return transactionSupportCache;
}

// ── Main ──

export interface CreateOrderOptions {
  /**
   * Booked as part of a bulk upload. The per-order seller, admin and credit
   * notifications and the eager label build are skipped: the batch sends one
   * summary when it finishes and builds labels once booking is done. Merchant
   * webhooks and Shopify sync still run per order — integrations rely on them.
   */
  bulk?: boolean;
}

export async function createOrder(input: CreateOrderInput, options: CreateOrderOptions = {}): Promise<IOrder> {
  const start = Date.now();
  if (await User.exists({ _id: input.userId, isDemoData: true })) throw new OrderCreationError(409, "Sample seller accounts cannot create live courier shipments. Use a real seller account for live bookings.");

  // The rate comes from the client; a quote fetched for COD must not be charged on a prepaid order.
  if (input.paymentType === "prepaid" && input.rate.codCharges > 0) {
    throw new OrderCreationError(400, "COD charges cannot apply to a prepaid order. Refresh the courier rates and try again.");
  }

  const clientOrderId = input.orderId?.trim() || undefined;
  const orderId = await generateOrderId(input.orderDate ? new Date(`${input.orderDate}T00:00:00`) : new Date());
  logger.debug(`${TAG} Starting order creation — ${orderId} (clientOrderId: ${clientOrderId ?? "none"}, courier: ${input.courierId})`);

  // ── 1. Validate courier exists and is enabled ──
  const courier = await Courier.findById(input.courierId).lean();
  if (!courier) {
    throw new OrderCreationError(400, `Courier ${input.courierId} not found`);
  }
  if (!courier.isEnabled) {
    throw new OrderCreationError(400, `Courier ${courier.name} is currently disabled`);
  }
  if (await isCourierDisabledForSeller(input.userId, String(courier._id))) {
    throw new OrderCreationError(
      400,
      `Courier ${courier.name} is disabled for this account. Enable it in Settings → Courier Priority or choose another courier.`,
    );
  }

  // ── 2. Duplicate seller order reference check (per-seller uniqueness) ──
  if (clientOrderId) {
    const existingOrder = await Order.exists({
      userId: input.userId,
      status: { $ne: "cancelled" },
      ...(input.existingOrderId ? { _id: { $ne: input.existingOrderId } } : {}),
      $or: [{ clientOrderId }, { orderId: clientOrderId }],
    });
    if (existingOrder) {
      throw new OrderCreationError(400, `Order number "${clientOrderId}" already exists`);
    }
  }

  let companyGstVerification: GstVerificationSummary | undefined;
  if (input.orderType === "B2B" && input.companyGst) {
    const normalizedGstin = input.companyGst.trim().toUpperCase();
    const verified = await verifyActiveGst(normalizedGstin);
    input.companyGst = normalizedGstin;
    companyGstVerification = verified.verification;
  }
  if (input.orderType === "B2B") {
    const allowedPrefix = `order-invoices/${input.userId}/`;
    const invalidFile = input.invoices?.find(
      (invoice) => invoice.fileUrl && !invoice.fileUrl.startsWith(allowedPrefix),
    );
    if (invalidFile) throw new OrderCreationError(400, "Invalid invoice file reference");
  }
  // ── 3. Fetch pickup address ──
  const pickupAddr = await PickupAddress.findOne({
    _id: input.pickupAddressId,
    userId: input.userId,
    isActive: true,
  }).lean();

  if (!pickupAddr) {
    throw new OrderCreationError(400, "Pickup address not found or inactive");
  }

  // ── 4. Server-side chargeable weight calculation ──
  // Serviceability is already verified upstream by the rate-card / courier-availability
  // step — the user can only reach this point with a courier the rate-card flow declared
  // serviceable, so re-checking here just adds latency and unnecessary external API calls
  // (including to unrelated providers).

  const chargeableWeight =
    input.orderType === "B2B" && input.packages && input.packages.length > 0
      ? calculateB2bChargeableWeight(input.packages)
      : calculateChargeableWeight(input.weight, input.length, input.breadth, input.height);
  logger.debug(`${TAG} Chargeable weight: ${chargeableWeight}g (actual: ${input.weight}g, client sent: ${input.chargeableWeight}g)`);
  const shipmentFlow = input.orderType === "B2C" && input.shipmentFlow === "reverse" ? "reverse" : "forward";

  // ── 6. Build RTO address ──
  const rtoAddr = pickupAddr.isSameAsRto
    ? {
      contactName: pickupAddr.contactName,
      phone: pickupAddr.phone,
      addressLine1: pickupAddr.addressLine1,
      addressLine2: pickupAddr.addressLine2,
      city: pickupAddr.city,
      state: pickupAddr.state,
      country: pickupAddr.country,
      pincode: pickupAddr.pincode,
    }
    : pickupAddr.rtoAddress
      ? {
        contactName: pickupAddr.rtoAddress.contactName,
        phone: pickupAddr.rtoAddress.phone,
        addressLine1: pickupAddr.rtoAddress.addressLine1,
        addressLine2: pickupAddr.rtoAddress.addressLine2,
        city: pickupAddr.rtoAddress.city,
        state: pickupAddr.rtoAddress.state,
        country: pickupAddr.rtoAddress.country,
        pincode: pickupAddr.rtoAddress.pincode,
      }
      : undefined;

  // ── 7. Build provider params ──
  const providerParams: OrderCreationParams = {
    orderId,
    orderType: input.orderType,
    shipmentFlow: shipmentFlow as "forward" | "reverse",
    paymentType: input.paymentType,
    orderDate: input.orderDate,
    pickup: {
      contactName: pickupAddr.contactName,
      phone: pickupAddr.phone,
      addressLine1: pickupAddr.addressLine1,
      addressLine2: pickupAddr.addressLine2,
      city: pickupAddr.city,
      state: pickupAddr.state,
      country: pickupAddr.country,
      pincode: pickupAddr.pincode,
    },
    delivery: {
      name: input.buyerName,
      phone: input.buyerPhone,
      email: input.buyerEmail,
      addressLine1: input.address,
      addressLine2: input.address2,
      city: input.city,
      state: input.state,
      country: "India",
      pincode: input.pincode,
    },
    weight: input.weight,
    length: input.length,
    breadth: input.breadth,
    height: input.height,
    products: input.products,
    orderAmount: input.orderAmount,
    codAmount: input.codAmount,
    shippingCharges: input.rate.freightCharge,
    codCharges: input.rate.codCharges,
    discount: input.discount,
    rtoAddress: rtoAddr,
    metaData: {
      ...courier.metaData,
      courierName: courier.name,
      pickupLocationName: pickupAddr.delhiveryWarehouseName || pickupAddr.nickname,
      warehouseName: pickupAddr.delhiveryWarehouseName || pickupAddr.nickname,
      ...(shipmentFlow === "reverse" ? { paymentMode: "Pickup", returnReason: "Reverse pickup" } : {}),
    },
    preferredPickupDate: input.preferredPickupDate,
    preferredPickupTime: input.preferredPickupTime,

    // B2B-specific fields
    ...(input.orderType === "B2B" && {
      packages: input.packages,
      companyName: input.companyName,
      companyGst: input.companyGst,
      invoices: input.invoices?.map((inv) => ({
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        invoiceValue: inv.invoiceValue,
        ebn: inv.ebn,
        ebnExpiry: inv.ebnExpiry,
      })),
    }),
  };

  // ── 8. Pre-flight wallet balance check ──
  // Done BEFORE the provider API call so we don't book an AWB at the courier
  // for an order we then can't debit. The atomic debit in step 9 (via $gte filter
  // in createWalletTransaction) is still the source of truth and protects against
  // TOCTOU races from concurrent orders, but this fast-path stops the common
  // "insufficient balance" case from creating orphaned shipments at the courier.
  const buildOrderDocument = (provider: { awb: string; providerOrderId?: string; provider?: string }) => ({
    userId: input.userId,
    orderId,
    clientOrderId,
    orderDate: input.orderDate,
    orderType: input.orderType,
    shipmentFlow,
    paymentType: input.paymentType,
    status: "booked" as const,
    courierId: input.courierId,
    serviceProvider: provider.provider || courier.serviceProvider,
    awb: provider.awb,
    providerOrderId: provider.providerOrderId,
    channel: input.channel,
    shopDomain: input.shopDomain,
    channelOrderId: input.channelOrderId,
    channelOrderName: input.channelOrderName,
    channelOrderStatus: input.channelOrderStatus,
    pickupAddressId: input.pickupAddressId,
    deliveryAddress: {
      contactName: input.buyerName,
      phone: input.buyerPhone,
      email: input.buyerEmail,
      addressLine1: input.address,
      addressLine2: input.address2,
      city: input.city,
      state: input.state,
      country: "India",
      pincode: input.pincode,
    },
    rtoAddress: rtoAddr
      ? {
        contactName: rtoAddr.contactName,
        phone: rtoAddr.phone,
        addressLine1: rtoAddr.addressLine1,
        addressLine2: rtoAddr.addressLine2,
        city: rtoAddr.city,
        state: rtoAddr.state,
        country: rtoAddr.country,
        pincode: rtoAddr.pincode,
      }
      : undefined,
    weight: input.weight,
    length: input.length,
    breadth: input.breadth,
    height: input.height,
    chargeableWeight,
    products: input.products,
    orderAmount: input.orderAmount,
    codAmount: input.codAmount,
    rate: input.rate,
    preferredPickupDate: input.preferredPickupDate,
    preferredPickupTime: input.preferredPickupTime,

    ...(input.orderType === "B2B" && {
      companyName: input.companyName,
      companyGst: input.companyGst,
      companyGstVerification: companyGstVerification
        ? {
          ...companyGstVerification,
          verifiedAt: new Date(companyGstVerification.verifiedAt),
        }
        : undefined,
      packages: input.packages,
      invoices: input.invoices,
      chargesBreakdown: input.chargesBreakdown,
    }),
  });

  // Validate the local order document before the external courier call. If a
  // required SearchCraft field is missing, we fail before creating an AWB.
  await new Order(buildOrderDocument({ awb: `PENDING-${orderId}`, provider: courier.serviceProvider })).validate();

  if (input.rate.totalCharge > 0) {
    const creditSummary = await getCreditSummary(input.userId);
    if (creditSummary.availableBalance < input.rate.totalCharge) {
      throw new OrderCreationError(400, "Insufficient wallet balance or approved credit limit");
    }
  }

  // ── 9. Call provider API ──
  let providerResult;

  if (courier.courierType === "manual") {
    logger.debug(`${TAG} Creating manual order for ${orderId}`);
    providerResult = await createManualOrder(providerParams);
  } else {
    // For B2B orders, prefer a *_b2b provider variant if one exists (e.g.
    // Delhivery has a separate LTL API). Falls back to the base slug otherwise.
    const provider = getProviderForOrder(courier.serviceProvider, input.orderType);
    if (!provider) {
      throw new OrderCreationError(400, `No integration available for provider ${courier.serviceProvider}`);
    }
    logger.debug(`${TAG} Calling ${provider.slug} API to create ${input.orderType} shipment for ${orderId}`);
    providerResult = await provider.createOrder(providerParams);
  }

  if (!providerResult.success || !providerResult.awb) {
    logger.error(`${TAG} Provider ${courier.serviceProvider} rejected order ${orderId} — ${providerResult.error}`);
    throw new CourierRejectionError(
      `Courier partner (${courier.serviceProvider}) rejected the order: ${providerResult.error || "Unknown error"}`,
      input.courierId,
      courier.serviceProvider,
    );
  }

  logger.debug(`${TAG} Provider confirmed — AWB: ${providerResult.awb}`);

  // ── 9. Atomic: wallet debit + order save in a single MongoDB session ──
  const session = (await supportsMongoTransactions()) ? await mongoose.startSession() : undefined;
  let order: IOrder;

  try {
    session?.startTransaction();

    // 9a. Wallet debit
    const walletDebit = input.rate.totalCharge;
    if (walletDebit > 0) {
      const wallet = await getWalletByUserId(input.userId);
      const creditSummary = await getCreditSummary(input.userId);
      const creditUsedForOrder = Math.max(0, walletDebit - Math.max(0, wallet.balance));
      const reason =
        input.paymentType === "cod"
          ? "B2C COD Service Charges"
          : `${input.orderType} Prepaid Order Payment`;

      await createWalletTransaction({
        walletId: wallet._id.toString(),
        amount: walletDebit,
        type: TransactionType.DEBIT,
        reason,
        ref: orderId,
        meta: {
          order_number: orderId,
          client_order_id: clientOrderId,
          courier_name: courier.name,
          service_provider: courier.serviceProvider,
          freight_charges: input.rate.freightCharge,
          cod_charges: input.rate.codCharges,
          other_charges: input.rate.otherCharges,
          zone: input.rate.zone,
          credit_limit: creditSummary.creditLimit,
          credit_used: creditUsedForOrder,
          available_credit_before: creditSummary.availableCredit,
        },
        overdraftLimit: creditSummary.creditLimit,
        session,
      });
      logger.debug(`${TAG} Wallet debited ₹${walletDebit} for order ${orderId}`);
    }

    // 9b. Save order
    const confirmedOrderDocument = buildOrderDocument({
      awb: providerResult.awb,
      providerOrderId: providerResult.providerOrderId,
      provider: providerResult.provider,
    });

    if (input.existingOrderId) {
      const updatedOrder = await Order.findOneAndUpdate(
        { _id: input.existingOrderId, userId: input.userId, status: "created" },
        {
          $set: confirmedOrderDocument,
          $unset: {
            cancellationError: "",
            cancellationStatus: "",
            cancellationRequestedAt: "",
            cancellationReason: "",
          },
        },
        { returnDocument: "after", session },
      );
      if (!updatedOrder) throw new OrderCreationError(404, "Pending order not found");
      order = updatedOrder;
    } else {
      const createdOrder = new Order(confirmedOrderDocument);
      await createdOrder.save({ session });
      order = createdOrder;
    }

    if (session?.inTransaction()) await session.commitTransaction();
    logger[options.bulk ? "debug" : "info"](
      `${TAG} Order saved — _id: ${order._id}, AWB: ${providerResult.awb}, provider: ${courier.serviceProvider} (${Date.now() - start}ms)`,
    );
  } catch (err) {
    if (session?.inTransaction()) await session.abortTransaction();
    logger.error(`${TAG} Persistence FAILED for order ${orderId} — ${(err as Error).message}`);
    throw err;
  } finally {
    await session?.endSession();
  }

  // ── 10. Post-creation: fire-and-forget tasks ──

  // 10a. Dispatch webhook event (non-blocking)
  dispatchWebhookEvent(input.userId, "order.booked", {
    order_id: order._id.toString(),
    order_number: order.orderId,
    awb_number: order.awb,
    status: order.status,
    courier_partner: courier.name,
    service_provider: courier.serviceProvider,
    courier_id: order.courierId.toString(),
    payment_type: order.paymentType,
    order_amount: order.orderAmount,
    created_at: order.createdAt.toISOString(),
  });

  // 10a-bis. In-app / email / whatsapp notifications (config-driven, non-blocking)
  if (!options.bulk) notifyAsync({
    userId: input.userId,
    event: "order.booked",
    data: {
      orderId: order.orderId,
      orderObjectId: order._id.toString(),
      awb: order.awb,
      amount: order.orderAmount,
      courier: courier.name,
    },
  });

  if (!options.bulk && input.rate.totalCharge > 0) {
    notifyCreditUsageIfNeeded(input.userId, orderId, input.rate.totalCharge).catch(() => { });
  }

  // Also notify admins about the new order.
  if (!options.bulk) (async () => {
    const seller = await User.findById(input.userId).select("name firstName email").lean();
    notifyAdmins("admin.new_order", {
      orderId: order.orderId,
      orderObjectId: order._id.toString(),
      amount: order.orderAmount,
      courier: courier.name,
      sellerName: seller?.name ?? seller?.firstName ?? "a seller",
    });
  })().catch(() => { });

  // 10b. Pre-fetch and cache label (non-blocking)
  if (!options.bulk) {
    getOrderLabel(order).catch((err) => {
      logger.warn(`${TAG} Background label fetch failed for ${order.awb} — ${(err as Error).message}`);
    });
  }

  // 10c. Mark Shopify orders fulfilled in the Shopify App (orders created in SearchCraft are skipped)
  syncOrderToShopify(order)
    .then(({ success }) => {
      if (success) return notifyShopifyFulfillment(order);
    })
    .catch((err) => {
      logger.warn(`${TAG} Background Shopify order sync failed for ${order.orderId} — ${(err as Error).message}`);
    });


  return order;
}
