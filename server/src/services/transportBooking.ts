import {
  TransportBooking,
  TRANSPORT_STATUSES,
} from "../models/TransportBooking.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { User, UserRole } from "../models/User.js";
import { InternationalAccount } from "../models/AdminOperations.js";
import { AppError } from "../utils/AppError.js";
import { generateSeriesId } from "./idGenerator.js";
import { id, text, number, phone, paise, date } from "./portalValidation.js";
export const VEHICLE_TYPES = [
  "Pickup (1 tonne)",
  "14 ft truck",
  "17 ft truck",
  "19 ft truck",
  "22 ft truck",
  "32 ft SXL",
  "32 ft MXL",
  "40 ft trailer",
  "Special vehicle",
];
const indiaToday = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
function country(value: unknown) {
  const code = text(value, "Destination country", 2).toUpperCase();
  if (
    !/^[A-Z]{2}$/.test(code) ||
    ["ZZ", "XA", "XB", "EU", "UN", "QO", "EZ"].includes(code) ||
    new Intl.DisplayNames(["en"], { type: "region" }).of(code) === code
  )
    throw new AppError(400, "Choose a valid country");
  return code;
}
export async function createTransportBooking(
  userId: string,
  body: any,
  actor: string,
) {
  const requestKey = text(body.requestKey, "Request key", 36);
  if (!/^[a-f0-9-]{36}$/i.test(requestKey))
    throw new AppError(400, "Invalid booking request key");
  const existing = await TransportBooking.findOne({
    userId: id(userId),
    requestKey,
  });
  if (existing) return existing;
  const seller = await User.findOne({
    _id: id(userId),
    role: UserRole.USER,
    isActive: true,
    isDeleted: { $ne: true },
  });
  if (!seller) throw new AppError(404, "Seller not found");
  if (!["international", "ftl"].includes(body.kind))
    throw new AppError(400, "Choose international or FTL booking");
  const pickup = await PickupAddress.findOne({
    _id: id(body.pickupAddressId),
    userId: seller._id,
    isActive: true,
  });
  if (!pickup) throw new AppError(400, "Choose an active pickup warehouse");
  const pickupDate = text(body.pickupDate, "Pickup date", 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(pickupDate) ||
    Number.isNaN(Date.parse(pickupDate)) ||
    pickupDate < indiaToday() ||
    Date.parse(pickupDate) > Date.now() + 91 * 86400000
  )
    throw new AppError(400, "Choose a pickup date within the next 90 days");
  const input = body.destination || {},
    iso = country(input.country);
  if (body.kind === "international" && iso === "IN")
    throw new AppError(
      400,
      "Choose a destination outside India for international shipping",
    );
  if (body.kind === "ftl" && iso !== "IN")
    throw new AppError(
      400,
      "FTL booking currently supports routes within India",
    );
  const postal = text(input.pincode, "Destination postal code", 20);
  if (iso === "IN" && !/^\d{6}$/.test(postal))
    throw new AppError(400, "Indian delivery pincodes need 6 digits");
  const destination = {
    contactName: text(input.contactName, "Recipient name", 100),
    phone: phone(input.phone),
    email: text(input.email, "Recipient email", 254, false),
    address: text(input.address, "Delivery address", 500),
    city: text(input.city, "Delivery city", 100),
    state: text(input.state, "Delivery state", 100, iso === "IN"),
    country: iso,
    pincode: postal,
  };
  const item = body.cargo || {};
  const pieces = number(item.pieces, "Package count", 1, 10000);
  if (!Number.isInteger(pieces))
    throw new AppError(400, "Package count must be a whole number");
  const cargo: any = {
    description: text(item.description, "Cargo description", 1000),
    pieces,
    weightKg: number(item.weightKg, "Cargo weight", 0.001, 100000),
    declaredValue: number(item.declaredValue, "Declared value", 0, 100000000),
    insurance: Boolean(item.insurance),
  };
  if (body.kind === "international") {
    cargo.lengthCm = number(item.lengthCm, "Package length", 0.1, 1000);
    cargo.widthCm = number(item.widthCm, "Package width", 0.1, 1000);
    cargo.heightCm = number(item.heightCm, "Package height", 0.1, 1000);
    cargo.currency = text(
      item.currency,
      "Declared value currency",
      3,
    ).toUpperCase();
    if (
      ![
        "INR",
        "USD",
        "EUR",
        "GBP",
        "AED",
        "AUD",
        "CAD",
        "SGD",
        "JPY",
        "CHF",
        "CNY",
      ].includes(cargo.currency)
    )
      throw new AppError(400, "Choose a supported declared value currency");
    if (!["commercial", "gift", "sample", "personal"].includes(item.purpose))
      throw new AppError(400, "Choose a shipment purpose");
    cargo.purpose = item.purpose;
    cargo.hsCode = text(
      item.hsCode,
      "HS code",
      12,
      item.purpose === "commercial",
    );
    if (cargo.hsCode && !/^\d{4,12}$/.test(cargo.hsCode))
      throw new AppError(400, "HS code must contain 4 to 12 digits");
    cargo.invoiceNumber = text(
      item.invoiceNumber,
      "Commercial invoice number",
      100,
      item.purpose === "commercial",
    );
    cargo.incoterm = ["DAP", "DDP", "EXW", "FCA"].includes(item.incoterm)
      ? item.incoterm
      : "DAP";
  } else {
    if (!VEHICLE_TYPES.includes(item.vehicleType))
      throw new AppError(400, "Choose a vehicle type");
    cargo.vehicleType = item.vehicleType;
    if (
      !["general", "fragile", "temperature_controlled", "hazardous"].includes(
        item.loadType,
      )
    )
      throw new AppError(400, "Choose a cargo category");
    cargo.loadType = item.loadType;
    cargo.currency = "INR";
  }
  try {
    return await TransportBooking.create({
      requestKey,
      reference: await generateSeriesId("transport"),
      userId: seller._id,
      kind: body.kind,
      pickupDate,
      origin: {
        contactName: pickup.contactName,
        phone: pickup.phone,
        email: pickup.email,
        address: [pickup.addressLine1, pickup.addressLine2]
          .filter(Boolean)
          .join(", "),
        city: pickup.city,
        state: pickup.state,
        country: "IN",
        pincode: pickup.pincode,
      },
      destination,
      cargo,
      notes: text(body.notes, "Booking notes", 3000, false),
      timeline: [
        {
          status: "requested",
          message: "Booking request submitted",
          actor,
          at: new Date(),
        },
      ],
      isDemoData: Boolean(seller.isDemoData),
    });
  } catch (error) {
    if ((error as any).code === 11000) {
      const same = await TransportBooking.findOne({
        userId: seller._id,
        requestKey,
      });
      if (same) return same;
    }
    throw error;
  }
}
export async function quoteTransportBooking(
  bookingId: string,
  body: any,
  actor: string,
) {
  const booking = await TransportBooking.findById(id(bookingId));
  if (!booking) throw new AppError(404, "Booking not found");
  if (!["requested", "reviewing", "quoted"].includes(booking.status))
    throw new AppError(409, "This booking can no longer be quoted");
  if (body.version !== (booking.quote?.version || 0))
    throw new AppError(409, "This quote changed. Refresh before editing.");
  const validUntil = date(body.validUntil, "Quote expiry");
  if (
    validUntil <= new Date() ||
    validUntil.getTime() > Date.now() + 31 * 86400000
  )
    throw new AppError(400, "Quote expiry must be within the next 30 days");
  const quote = {
    amountPaise: paise(body.amount, "Freight amount", 0.01),
    taxPaise: paise(body.tax || 0, "Tax amount"),
    validUntil,
    transitDays: number(body.transitDays, "Transit days", 1, 120),
    carrier: text(body.carrier, "Carrier or fleet provider", 150),
    notes: text(body.notes, "Quote notes", 3000, false),
    version: (booking.quote?.version || 0) + 1,
  };
  const changed = await TransportBooking.findOneAndUpdate(
    {
      _id: booking._id,
      status: booking.status,
      "quote.version": booking.quote?.version || 0,
    },
    {
      $set: { quote, status: "quoted" },
      $push: {
        timeline: {
          status: "quoted",
          message:
            "Quote issued: INR " +
            ((quote.amountPaise + quote.taxPaise) / 100).toFixed(2),
          actor,
          at: new Date(),
        },
      },
    },
    { returnDocument: "after" },
  );
  if (!changed)
    throw new AppError(409, "The booking changed. Refresh and try again.");
  return changed;
}
export async function acceptTransportQuote(
  bookingId: string,
  userId: string,
  version: number,
) {
  const row = await TransportBooking.findOneAndUpdate(
    {
      _id: id(bookingId),
      userId: id(userId),
      status: "quoted",
      "quote.version": version,
      "quote.validUntil": { $gt: new Date() },
    },
    {
      $set: {
        status: "confirmed",
        quoteAcceptedAt: new Date(),
        bookedAt: new Date(),
      },
      $push: {
        timeline: {
          status: "confirmed",
          message: "Quote accepted by seller; awaiting operations assignment",
          actor: "Seller",
          at: new Date(),
        },
      },
    },
    { returnDocument: "after" },
  );
  if (!row)
    throw new AppError(
      409,
      "The quote expired or changed. Refresh or request a new quote.",
    );
  return row;
}
export async function moveTransportBooking(
  bookingId: string,
  body: any,
  actor: string,
) {
  const row = await TransportBooking.findById(id(bookingId));
  if (!row) throw new AppError(404, "Booking not found");
  const next = text(body.status, "Booking status", 30);
  if (!(TRANSPORT_STATUSES as readonly string[]).includes(next))
    throw new AppError(400, "Unknown booking status");
  const allowed: Record<string, string[]> = {
    requested: ["reviewing", "cancelled"],
    reviewing: ["cancelled"],
    quoted: ["cancelled"],
    confirmed: ["in_transit", "cancelled"],
    in_transit: ["delivered", "cancelled"],
    delivered: [],
    cancelled: [],
  };
  if (!allowed[row.status]?.includes(next))
    throw new AppError(409, "This status transition is not available");
  const message = text(body.message, "Operations update", 1000);
  const fields: any = { status: next };
  if (next === "in_transit") {
    fields.carrierReference = text(
      body.carrierReference,
      "Carrier booking reference",
      100,
    );
    if (row.kind === "international") {
      const account = await InternationalAccount.findOne({
        userId: row.userId,
      });
      if (!row.isDemoData && account?.kyc?.status !== "approved")
        throw new AppError(
          409,
          "Approve the seller international export profile before dispatch",
        );
      if (
        row.cargo!.purpose === "commercial" &&
        !row.documents.some((d) => d.kind === "commercial_invoice")
      )
        throw new AppError(
          409,
          "Upload the commercial invoice before dispatch",
        );
    } else {
      fields.vehicleNumber = text(
        body.vehicleNumber,
        "Vehicle registration",
        30,
      );
      fields.driverName = text(body.driverName, "Driver name", 100);
      fields.driverPhone = phone(body.driverPhone);
    }
  }
  if (next === "delivered") fields.deliveredAt = new Date();
  const result = await TransportBooking.findOneAndUpdate(
    { _id: row._id, status: row.status },
    {
      $set: fields,
      $push: { timeline: { status: next, message, actor, at: new Date() } },
    },
    { returnDocument: "after" },
  );
  if (!result)
    throw new AppError(409, "The booking changed. Refresh and try again.");
  return result;
}
