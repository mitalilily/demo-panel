import crypto from "node:crypto";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import {
  FranchiseApplication,
  FranchisePartner,
  FranchiseDocument,
  FranchiseCommission,
  FranchiseSettlement,
  FranchiseEvent,
  FranchiseLock,
  type FranchiseTerms,
  type FranchiseTerritory,
} from "../models/Franchise.js";
import { Order } from "../models/Order.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { TransportBooking } from "../models/TransportBooking.js";
import { User, UserRole } from "../models/User.js";
import { generateSeriesId } from "./idGenerator.js";
import { AppError } from "../utils/AppError.js";
import { id, text, number, date, normalize } from "./portalValidation.js";
import logger from "../config/logger.js";

export async function withFranchiseLock<T>(
  name: string,
  work: () => Promise<T>,
): Promise<T> {
  const owner = crypto.randomUUID();
  try {
    await FranchiseLock.findOneAndUpdate(
      { _id: name, expiresAt: { $lte: new Date() } },
      { $set: { owner, expiresAt: new Date(Date.now() + 300000) } },
      { upsert: true },
    );
  } catch (error) {
    if ((error as any).code === 11000)
      throw new AppError(
        409,
        "Another update is in progress. Try again shortly.",
      );
    throw error;
  }
  try {
    return await work();
  } finally {
    await FranchiseLock.updateOne(
      { _id: name, owner },
      { $set: { expiresAt: new Date(0) } },
    );
  }
}
export async function franchiseEvent(
  partnerId: unknown,
  actor: string,
  action: string,
  detail = "",
  applicationId?: unknown,
) {
  await FranchiseEvent.create({
    partnerId: partnerId ? id(String(partnerId)) : undefined,
    applicationId: applicationId ? id(String(applicationId)) : undefined,
    actor,
    action,
    detail,
  });
}
export function parseTerms(
  body: any,
  version: number,
  startsAt = new Date(),
): FranchiseTerms {
  if (
    !Array.isArray(body.territories) ||
    !body.territories.length ||
    body.territories.length > 30
  )
    throw new AppError(400, "Add at least one territory (maximum 30)");
  const territories: FranchiseTerritory[] = body.territories.map((t: any) => {
    if (!["pincode", "district", "state"].includes(t.kind))
      throw new AppError(400, "Choose a territory level");
    const pins = Array.isArray(t.pincodes)
      ? ([
          ...new Set(t.pincodes.map((p: any) => text(p, "Pincode", 6))),
        ] as string[])
      : [];
    if (pins.length > 2000 || pins.some((p) => !/^\d{6}$/.test(p)))
      throw new AppError(400, "Territory pincodes must contain 6 digits");
    if (t.kind !== "state" && !pins.length)
      throw new AppError(
        400,
        "Pincode and district territories need their covered pincodes",
      );
    return {
      kind: t.kind,
      name: text(t.name, "Territory name", 100),
      state: text(t.state, "State", 100),
      pincodes: pins,
    };
  });
  if (!["territory", "introduced"].includes(body.attribution))
    throw new AppError(400, "Choose how orders qualify for commission");
  const sellerIds = Array.isArray(body.sellerIds) ? body.sellerIds.map(id) : [];
  if (
    sellerIds.length > 500 ||
    (body.attribution === "introduced" && !sellerIds.length)
  )
    throw new AppError(400, "Choose the introduced sellers for this partner");
  const rates = Object.fromEntries(
    ["parcel", "international", "ftl"].map((kind) => {
      const rate = body.rates?.[kind];
      if (!rate || !["flat", "percentage"].includes(rate.type))
        throw new AppError(400, "Set all three commission rates");
      const value = number(
        rate.value,
        kind + " commission",
        0,
        rate.type === "percentage" ? 10000 : 100000000,
      );
      if (!Number.isInteger(value))
        throw new AppError(
          400,
          "Commission must be in whole paise or basis points",
        );
      return [kind, { type: rate.type, value }];
    }),
  ) as FranchiseTerms["rates"];
  return {
    version,
    startsAt,
    endsAt: null,
    territories,
    attribution: body.attribution,
    sellerIds,
    rates,
    holdDays: number(body.holdDays, "Hold period", 0, 90),
  };
}
export function territoryPriority(
  territory: FranchiseTerritory,
  origin: { pincode?: string; state?: string },
) {
  if (territory.kind === "state")
    return normalize(territory.state) === normalize(origin.state || "") ? 1 : 0;
  return territory.pincodes.includes(origin.pincode || "")
    ? territory.kind === "pincode"
      ? 3
      : 2
    : 0;
}
function termsAt(partner: any, bookedAt: Date): FranchiseTerms | undefined {
  return (partner.termsHistory as unknown as FranchiseTerms[])
    .filter((t) => t.startsAt <= bookedAt && (!t.endsAt || t.endsAt > bookedAt))
    .sort((a, b) => b.version - a.version)[0];
}
export function franchiseOwner(
  partners: any[],
  origin: { pincode?: string; state?: string },
  sellerId: string,
  bookedAt: Date,
  isDemoData: boolean,
) {
  const matches = partners
    .flatMap((partner) => {
      if (Boolean(partner.isDemoData) !== isDemoData) return [];
      const terms = termsAt(partner, bookedAt);
      if (!terms) return [];
      const priority =
        terms.attribution === "introduced"
          ? terms.sellerIds.some((s) => String(s) === sellerId)
            ? 4
            : 0
          : Math.max(
              0,
              ...terms.territories.map((t) => territoryPriority(t, origin)),
            );
      return priority ? [{ partner, terms, priority }] : [];
    })
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        String(a.partner._id).localeCompare(String(b.partner._id)),
    );
  return matches[0];
}
async function ensureTermsAvailable(
  partnerId: string,
  terms: FranchiseTerms,
  isDemoData: boolean,
) {
  const peers = await FranchisePartner.find({
    _id: { $ne: id(partnerId) },
    isDemoData,
  }).lean();
  for (const peer of peers) {
    const current = termsAt(peer, new Date());
    if (!current) continue;
    if (
      terms.attribution === "introduced" &&
      current.attribution === "introduced" &&
      terms.sellerIds.some((s) =>
        current.sellerIds.some((x) => String(s) === String(x)),
      )
    )
      throw new AppError(
        409,
        "A selected seller is already assigned to another franchise",
      );
    if (
      terms.attribution !== "territory" ||
      current.attribution !== "territory"
    )
      continue;
    for (const a of terms.territories)
      for (const b of current.territories) {
        if (
          a.kind === b.kind &&
          ((a.kind === "state" && normalize(a.state) === normalize(b.state)) ||
            (a.kind !== "state" &&
              a.pincodes.some((p) => b.pincodes.includes(p))))
        )
          throw new AppError(
            409,
            "This territory already belongs to " + peer.businessName,
          );
      }
  }
  if (terms.sellerIds.length) {
    const count = await User.countDocuments({
      _id: { $in: terms.sellerIds },
      role: UserRole.USER,
      parentUserId: null,
      isDeleted: { $ne: true },
    });
    if (count !== terms.sellerIds.length)
      throw new AppError(400, "One or more sellers are unavailable");
  }
}
export async function updateFranchiseTerms(
  partnerId: string,
  body: any,
  actor: string,
) {
  return withFranchiseLock("territories", async () => {
    const partner = await FranchisePartner.findById(id(partnerId));
    if (!partner) throw new AppError(404, "Franchise not found");
    const version =
      Math.max(0, ...partner.termsHistory.map((t) => t.version)) + 1;
    const terms = parseTerms(body, version);
    await ensureTermsAvailable(partnerId, terms, partner.isDemoData);
    // Draft terms are previewed until activation; no earnings accrue before login approval.
    const previous = partner.termsHistory.filter((t) => !t.endsAt);
    for (const t of previous) t.endsAt = new Date();
    if (partner.status !== "active") terms.endsAt = new Date(terms.startsAt);
    partner.termsHistory.push(terms as any);
    await partner.save();
    await franchiseEvent(
      partner._id,
      actor,
      "terms.updated",
      "Commission and territory version " + version,
    );
    return partner;
  });
}
export async function activateFranchise(partnerId: string, actor: string) {
  return withFranchiseLock("territories", async () => {
    const partner = await FranchisePartner.findById(id(partnerId)).select(
      "+passwordHash",
    );
    if (!partner) throw new AppError(404, "Franchise not found");
    if (partner.status === "active")
      throw new AppError(409, "This franchise is already active");
    const docs = await FranchiseDocument.find({
      partnerId: partner._id,
      verifiedAt: { $ne: null },
    }).lean();
    if (
      !docs.some((d) => d.kind === "identity") ||
      !docs.some((d) => d.kind === "signed_agreement")
    )
      throw new AppError(
        409,
        "Verify an identity document and signed agreement before activation",
      );
    const previous = partner.termsHistory[partner.termsHistory.length - 1];
    if (!previous)
      throw new AppError(409, "Set territory and commission terms first");
    const terms = {
      ...previous.toObject(),
      version: Math.max(...partner.termsHistory.map((t) => t.version)) + 1,
      startsAt: new Date(),
      endsAt: null,
    } as unknown as FranchiseTerms;
    await ensureTermsAvailable(partnerId, terms, partner.isDemoData);
    partner.termsHistory.push(terms as any);
    let password: string | undefined;
    if (!partner.passwordHash) {
      password = crypto.randomBytes(18).toString("base64url");
      partner.passwordHash = await bcrypt.hash(password, 12);
    }
    partner.status = "active";
    partner.activatedAt = new Date();
    await partner.save();
    await FranchiseApplication.updateOne(
      { _id: partner.applicationId },
      { $set: { status: "approved" } },
    );
    await franchiseEvent(partner._id, actor, "partner.activated");
    return { partner, password };
  });
}
export async function suspendFranchise(partnerId: string, actor: string) {
  return withFranchiseLock("territories", async () => {
    const partner = await FranchisePartner.findById(id(partnerId));
    if (!partner) throw new AppError(404, "Franchise not found");
    if (partner.status !== "active")
      throw new AppError(409, "Only an active franchise can be suspended");
    partner.status = "suspended";
    partner.tokenVersion += 1;
    for (const t of partner.termsHistory) if (!t.endsAt) t.endsAt = new Date();
    await partner.save();
    await franchiseEvent(partner._id, actor, "partner.suspended");
    return partner;
  });
}
interface CommissionSource {
  sourceId: mongoose.Types.ObjectId;
  service: "parcel" | "international" | "ftl";
  orderReference: string;
  sellerId: mongoose.Types.ObjectId;
  sellerName: string;
  awb: string;
  origin: { pincode: string; city: string; state: string };
  destination: { city: string; state: string; country: string };
  bookedAt: Date;
  shipmentStatus: string;
  freightPaise: number;
  deliveredAt?: Date | null;
  isDemoData: boolean;
  refunded?: boolean;
}
const reversed = new Set([
  "cancelled",
  "lost",
  "rto_initiated",
  "rto_in_transit",
  "rto_delivered",
]);
async function reconcileSource(source: CommissionSource, partners: any[]) {
  const reference = source.service + ":" + source.sourceId;
  let row = await FranchiseCommission.findOne({ reference });
  if (!row) {
    const owner = franchiseOwner(
      partners,
      source.origin,
      String(source.sellerId),
      source.bookedAt,
      source.isDemoData,
    );
    if (!owner) return false;
    const rate = owner.terms.rates[source.service];
    const amountPaise =
      rate.type === "flat"
        ? rate.value
        : Math.round((source.freightPaise * rate.value) / 10000);
    row = await FranchiseCommission.findOneAndUpdate(
      { reference },
      {
        $setOnInsert: {
          ...source,
          reference,
          partnerId: owner.partner._id,
          termsVersion: owner.terms.version,
          rate,
          amountPaise,
          state: "pending",
        },
      },
      { upsert: true, returnDocument: "after" },
    );
  }
  if (!row) return false;
  const invalid = reversed.has(source.shipmentStatus) || source.refunded;
  const settlement = row.settlementId
    ? await FranchiseSettlement.findById(row.settlementId).lean()
    : null;
  if (invalid && settlement?.status === "paid") {
    await FranchiseCommission.updateOne(
      { reference: "reversal:" + row._id },
      {
        $setOnInsert: {
          reference: "reversal:" + row._id,
          partnerId: row.partnerId,
          sourceId: row.sourceId,
          service: "adjustment",
          orderReference: row.orderReference,
          sellerId: row.sellerId,
          sellerName: row.sellerName,
          awb: row.awb,
          bookedAt: new Date(),
          shipmentStatus: source.shipmentStatus,
          termsVersion: row.termsVersion,
          rate: row.rate,
          freightPaise: 0,
          amountPaise: -row.amountPaise,
          eligibleAt: new Date(),
          state: "eligible",
          reversalOf: row._id,
          isDemoData: row.isDemoData,
        },
      },
      { upsert: true },
    );
  } else if (settlement?.status !== "paid") {
    const partner = partners.find(
      (p) => String(p._id) === String(row!.partnerId),
    );
    const terms = partner?.termsHistory.find(
      (t: any) => t.version === row!.termsVersion,
    );
    const holdDays = terms?.holdDays ?? 7;
    const eligibleAt =
      source.shipmentStatus === "delivered"
        ? new Date(
            (source.deliveredAt || source.bookedAt).getTime() +
              holdDays * 86400000,
          )
        : null;
    row.state = invalid
      ? "reversed"
      : eligibleAt && eligibleAt <= new Date()
        ? "eligible"
        : "pending";
    row.eligibleAt = eligibleAt || undefined;
  }
  row.shipmentStatus = source.shipmentStatus;
  await row.save();
  return true;
}
export async function reconcileFranchiseCommissions() {
  return withFranchiseLock("reconcile", async () => {
    const partners = await FranchisePartner.find({
      "termsHistory.0": { $exists: true },
    }).lean();
    if (!partners.length) return { processed: 0 };
    const earliest = new Date(
      Math.min(
        ...partners.flatMap((p) =>
          p.termsHistory.map((t) => t.startsAt.getTime()),
        ),
      ),
    );
    let processed = 0;
    const orders = Order.find({
      createdAt: { $gte: earliest },
      isDeleted: { $ne: true },
    })
      .populate("pickupAddressId", "pincode city state")
      .populate("userId", "businessName name")
      .lean()
      .cursor();
    for await (const order of orders) {
      const seller = order.userId as any,
        pickup = order.pickupSnapshot || (order.pickupAddressId as any);
      if (!pickup?.pincode || !seller?._id) continue;
      if (
        await reconcileSource(
          {
            sourceId: order._id,
            service: "parcel",
            orderReference: order.orderId,
            sellerId: seller._id,
            sellerName: seller.businessName || seller.name || "Seller",
            awb: order.awb || "",
            origin: {
              pincode: pickup.pincode,
              city: pickup.city,
              state: pickup.state,
            },
            destination: {
              city: order.deliveryAddress.city,
              state: order.deliveryAddress.state,
              country: order.deliveryAddress.country,
            },
            bookedAt: order.createdAt,
            shipmentStatus: order.status,
            freightPaise: Math.round((order.rate?.freightCharge || 0) * 100),
            deliveredAt: order.deliveredAt || order.updatedAt,
            isDemoData: Boolean(order.isDemoData),
            refunded: order.isRefunded,
          },
          partners,
        )
      )
        processed++;
    }
    const bookings = TransportBooking.find({ bookedAt: { $gte: earliest } })
      .populate("userId", "businessName name")
      .lean()
      .cursor();
    for await (const booking of bookings) {
      const seller = booking.userId as any;
      if (!seller?._id || !booking.bookedAt) continue;
      if (
        await reconcileSource(
          {
            sourceId: booking._id,
            service: booking.kind as "international" | "ftl",
            orderReference: booking.reference,
            sellerId: seller._id,
            sellerName: seller.businessName || seller.name || "Seller",
            awb: booking.carrierReference || "",
            origin: booking.origin,
            destination: booking.destination,
            bookedAt: booking.bookedAt,
            shipmentStatus: booking.status,
            freightPaise: booking.quote?.amountPaise || 0,
            deliveredAt: booking.deliveredAt,
            isDemoData: Boolean(booking.isDemoData),
          },
          partners,
        )
      )
        processed++;
    }
    return { processed };
  });
}
export async function buildFranchiseSettlement(
  partnerId: string,
  from: Date,
  to: Date,
  actor: string,
) {
  return withFranchiseLock("settlement:" + partnerId, async () => {
    if (from > to || to.getTime() - from.getTime() > 366 * 86400000)
      throw new AppError(400, "Choose an earning period of up to one year");
    const partner = await FranchisePartner.findById(id(partnerId));
    if (!partner) throw new AppError(404, "Franchise not found");
    if (partner.bank?.status !== "verified")
      throw new AppError(409, "Verify the partner bank account first");
    const stale = await FranchiseSettlement.find({
      partnerId: partner._id,
      status: "building",
      createdAt: { $lt: new Date(Date.now() - 300000) },
    });
    for (const item of stale) {
      await FranchiseCommission.updateMany(
        { settlementId: item._id },
        { $set: { settlementId: null } },
      );
      item.status = "void";
      item.notes = "Interrupted statement recovered";
      await item.save();
    }
    if (
      await FranchiseSettlement.exists({
        partnerId: partner._id,
        status: { $in: ["building", "ready", "approved"] },
      })
    )
      throw new AppError(409, "Pay or void the existing open statement first");
    const statement = await FranchiseSettlement.create({
      reference: await generateSeriesId("franchiseSettlement"),
      partnerId: partner._id,
      partnerName: partner.businessName,
      from,
      to,
      bankVerifiedAt: partner.bank?.verifiedAt,
      bankSnapshot: {
        accountName: partner.bank?.accountName,
        bankName: partner.bank?.bankName,
        ifsc: partner.bank?.ifsc,
      },
      isDemoData: partner.isDemoData,
    });
    try {
      await FranchiseCommission.updateMany(
        {
          partnerId: partner._id,
          state: "eligible",
          settlementId: null,
          eligibleAt: { $lte: new Date() },
          $or: [
            { amountPaise: { $lt: 0 } },
            { eligibleAt: { $gte: from, $lte: to } },
          ],
        },
        { $set: { settlementId: statement._id } },
      );
      const lines = await FranchiseCommission.find({
        settlementId: statement._id,
      }).lean();
      const amount = lines.reduce((sum, line) => sum + line.amountPaise, 0);
      if (!lines.length || amount <= 0)
        throw new AppError(
          409,
          "There is no positive payable balance for this period. Any debit carries forward.",
        );
      statement.lineIds = lines.map((line) => line._id);
      statement.amountPaise = amount;
      statement.status = "ready";
      await statement.save();
      await franchiseEvent(
        partner._id,
        actor,
        "statement.created",
        statement.reference,
      );
      return statement;
    } catch (error) {
      await FranchiseCommission.updateMany(
        { settlementId: statement._id },
        { $set: { settlementId: null } },
      );
      statement.status = "void";
      await statement.save();
      throw error;
    }
  });
}
export async function changeFranchiseSettlement(
  settlementId: string,
  action: string,
  paymentReference: string,
  actor: string,
) {
  const statement = await FranchiseSettlement.findById(id(settlementId));
  if (!statement) throw new AppError(404, "Statement not found");
  return withFranchiseLock("settlement:" + statement.partnerId, async () => {
    const fresh = await FranchiseSettlement.findById(statement._id);
    if (!fresh) throw new AppError(404, "Statement not found");
    if (action === "void") {
      if (!["ready", "approved"].includes(fresh.status))
        throw new AppError(409, "Only unpaid statements can be voided");
      fresh.status = "void";
      await fresh.save();
      await FranchiseCommission.updateMany(
        { settlementId: fresh._id },
        { $set: { settlementId: null } },
      );
    } else {
      if (action !== "approve" && action !== "paid")
        throw new AppError(400, "Unknown statement action");
      if (
        action === "paid" &&
        fresh.status === "paid" &&
        fresh.paymentReference === paymentReference
      )
        return fresh;
      if (fresh.status !== (action === "approve" ? "ready" : "approved"))
        throw new AppError(
          409,
          "The statement changed. Refresh and try again.",
        );
      const partner = await FranchisePartner.findById(fresh.partnerId);
      if (
        partner?.bank?.status !== "verified" ||
        String(partner.bank.verifiedAt) !== String(fresh.bankVerifiedAt)
      )
        throw new AppError(
          409,
          "The bank details changed. Void and regenerate this statement.",
        );
      const lines = await FranchiseCommission.find({
        settlementId: fresh._id,
      }).lean();
      if (
        lines.length !== fresh.lineIds.length ||
        lines.some((l) => l.state !== "eligible") ||
        lines.reduce((sum, l) => sum + l.amountPaise, 0) !== fresh.amountPaise
      )
        throw new AppError(
          409,
          "Commission entries changed. Void and regenerate this statement.",
        );
      fresh.status = action === "approve" ? "approved" : "paid";
      if (action === "approve") fresh.approvedAt = new Date();
      else {
        fresh.paymentReference = text(
          paymentReference,
          "Bank payment reference",
          100,
        );
        fresh.paidAt = new Date();
      }
      await fresh.save();
    }
    await franchiseEvent(
      fresh.partnerId,
      actor,
      "statement." + action,
      fresh.reference,
    );
    return fresh;
  });
}
export async function franchiseSummary(partnerId?: mongoose.Types.ObjectId) {
  const filter = partnerId ? { partnerId } : {};
  const [totals, paid, open] = await Promise.all([
    FranchiseCommission.aggregate([
      { $match: filter },
      {
        $group: {
          _id: "$state",
          amount: { $sum: "$amountPaise" },
          count: {
            $sum: { $cond: [{ $ne: ["$service", "adjustment"] }, 1, 0] },
          },
        },
      },
    ]),
    FranchiseSettlement.aggregate([
      { $match: { ...filter, status: "paid" } },
      { $group: { _id: null, amount: { $sum: "$amountPaise" } } },
    ]),
    FranchiseCommission.aggregate([
      { $match: { ...filter, state: "eligible", settlementId: null } },
      { $group: { _id: null, amount: { $sum: "$amountPaise" } } },
    ]),
  ]);
  const get = (state: string) => totals.find((t) => t._id === state);
  return {
    earnedPaise: get("eligible")?.amount || 0,
    pendingPaise: get("pending")?.amount || 0,
    payablePaise: open[0]?.amount || 0,
    paidPaise: paid[0]?.amount || 0,
    shipments: totals.reduce((sum, t) => sum + t.count, 0),
  };
}
export function startFranchiseWorker() {
  if (process.env.RUN_FRANCHISE_CRON !== "true") return;
  let running = false;
  const sync = async () => {
    if (running) return;
    running = true;
    try {
      await reconcileFranchiseCommissions();
    } catch (error) {
      logger.warn("Franchise reconciliation deferred", {
        message: (error as Error).message,
      });
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void sync(), 10 * 60000);
  timer.unref();
  void sync();
}
