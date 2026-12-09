import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { TransportBooking } from "../models/TransportBooking.js";
import { User } from "../models/User.js";
import { InternationalAccount } from "../models/AdminOperations.js";
import { requireAuth, requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { PERMISSIONS } from "../config/permissions.js";
import { AppError } from "../utils/AppError.js";
import { recordAudit } from "../utils/auditLog.js";
import {
  createTransportBooking,
  quoteTransportBooking,
  acceptTransportQuote,
  moveTransportBooking,
  VEHICLE_TYPES,
} from "../services/transportBooking.js";
import {
  id,
  list,
  text,
  fileType,
  number,
} from "../services/portalValidation.js";
import { uploadDocument, downloadDocument } from "../services/storage.js";
import { portalPdf, money } from "../services/portalDocuments.js";
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
});
const filename = (res: Response, name: string) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="' + name.replace(/[^a-zA-Z0-9._-]/g, "_") + '"',
  );
};
async function scoped(req: Request, bookingId: string, admin = false) {
  const row = await TransportBooking.findOne({
    _id: id(bookingId),
    ...(admin ? req.adminScope!.scopeFilter() : { userId: id(req.userId!) }),
  });
  if (!row) throw new AppError(404, "Booking not found");
  return row;
}
function permission(req: Request, kind: string) {
  req.adminScope!.requirePermission(
    kind === "international"
      ? PERMISSIONS.INTERNATIONAL_MANAGE
      : PERMISSIONS.ORDER_BOOK,
  );
}
function clean(row: any) {
  const result = row.toObject ? row.toObject() : { ...row };
  result.documents = result.documents?.map((d: any) => {
    const { _id, name, contentType, kind, uploadedAt } = d;
    return { _id, name, contentType, kind, uploadedAt };
  });
  return result;
}
async function saveFile(req: any, res: Response, admin = false) {
  const row = await scoped(req, req.params.id, admin);
  if (admin) permission(req, row.kind);
  if (!req.file) throw new AppError(400, "Choose a document");
  if (
    ![
      "commercial_invoice",
      "packing_list",
      "proof_of_delivery",
      "other",
    ].includes(req.body.kind)
  )
    throw new AppError(400, "Choose a document category");
  if (row.documents.length >= 20)
    throw new AppError(400, "A booking can contain up to 20 documents");
  const type = fileType(req.file),
    key = "transport/" + row._id + "/" + randomUUID() + "." + type.ext;
  await uploadDocument(key, req.file.buffer, type.mime);
  row.documents.push({
    name: req.file.originalname.slice(0, 180),
    key,
    contentType: type.mime,
    kind: req.body.kind,
    uploadedAt: new Date(),
  });
  await row.save();
  res.status(201).json({ row: clean(row) });
}
async function getFile(req: any, res: Response, admin = false) {
  const row = await scoped(req, req.params.id, admin);
  const file = row.documents.id(id(req.params.documentId));
  if (!file?.key) throw new AppError(404, "Document not found");
  const data = await downloadDocument(file.key);
  filename(res, file.name || "document.pdf");
  res.type(file.contentType || data.contentType).send(data.buffer);
}
async function pdf(req: any, res: Response, admin = false) {
  const row = await scoped(req, req.params.id, admin);
  if (!row.quote?.amountPaise)
    throw new AppError(409, "A quote has not been issued yet");
  const buffer = await portalPdf(
    row.kind === "ftl"
      ? "FTL booking statement"
      : "International booking statement",
    row.reference,
    [
      ["Status", row.status],
      [
        "Pickup",
        [
          row.origin.contactName,
          row.origin.address,
          row.origin.city,
          row.origin.state,
          row.origin.pincode,
        ].join(", "),
      ],
      [
        "Delivery",
        [
          row.destination.contactName,
          row.destination.address,
          row.destination.city,
          row.destination.country,
          row.destination.pincode,
        ].join(", "),
      ],
      [
        "Cargo",
        row.cargo!.description +
          " � " +
          row.cargo!.weightKg +
          " kg � " +
          row.cargo!.pieces +
          " packages",
      ],
      ["Freight", money(row.quote.amountPaise)],
      ["Tax", money(row.quote.taxPaise || 0)],
      ["Total", money(row.quote.amountPaise + (row.quote.taxPaise || 0))],
      ["Carrier / fleet", row.quote.carrier || "Pending"],
      [
        "Payment",
        row.billing?.status === "paid"
          ? "Paid � " + row.billing.reference
          : "Unpaid",
      ],
      [
        "Quote valid until",
        row.quote.validUntil?.toISOString().slice(0, 10) || "�",
      ],
    ],
  );
  filename(res, row.reference + ".pdf");
  res.type("application/pdf").send(buffer);
}
function uploadErrors(
  error: any,
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  if (error instanceof multer.MulterError) {
    res
      .status(400)
      .json({
        error:
          error.code === "LIMIT_FILE_SIZE"
            ? "Upload a file smaller than 8 MB"
            : "Invalid document upload",
      });
    return;
  }
  next(error);
}

export const sellerTransportRouter = Router();
sellerTransportRouter.use(requireAuth);
sellerTransportRouter.use(async (req, res, next) => {
  try {
    if (
      !(await User.exists({
        _id: id(req.userId!),
        isActive: true,
        isDeleted: { $ne: true },
      }))
    ) {
      res.status(403).json({ error: "Seller access is inactive" });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    next();
  } catch (error) {
    next(error);
  }
});
sellerTransportRouter.get(
  "/options",
  asyncHandler(async (req, res) => {
    const account = await InternationalAccount.findOne({
      userId: id(req.userId!),
    })
      .select("kyc.status carriers")
      .lean();
    res.json({
      vehicleTypes: VEHICLE_TYPES,
      internationalAccount: account
        ? { kycStatus: account.kyc?.status, carriers: account.carriers }
        : null,
    });
  }),
);
sellerTransportRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { page, limit, skip, search } = list(req.query),
      filter: any = { userId: id(req.userId!) };
    if (["international", "ftl"].includes(req.query.kind))
      filter.kind = req.query.kind;
    if (req.query.status) filter.status = text(req.query.status, "Status", 30);
    if (search)
      filter.$or = [
        { reference: new RegExp(search, "i") },
        { "destination.city": new RegExp(search, "i") },
        { carrierReference: new RegExp(search, "i") },
      ];
    const [rows, total] = await Promise.all([
      TransportBooking.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      TransportBooking.countDocuments(filter),
    ]);
    res.json({ rows: rows.map(clean), total, page, limit });
  }),
);
sellerTransportRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const row = await createTransportBooking(req.userId!, req.body, "Seller");
    res.status(201).json({ row: clean(row) });
  }),
);
sellerTransportRouter.get(
  "/:id",
  asyncHandler(async (req, res) =>
    res.json({ row: clean(await scoped(req, req.params.id)) }),
  ),
);
sellerTransportRouter.post(
  "/:id/accept",
  asyncHandler(async (req, res) => {
    const row = await acceptTransportQuote(
      req.params.id,
      req.userId!,
      number(req.body.version, "Quote version", 1, 100000),
    );
    res.json({ row: clean(row) });
  }),
);
sellerTransportRouter.post(
  "/:id/cancel",
  asyncHandler(async (req, res) => {
    const row = await scoped(req, req.params.id),
      reason = text(req.body.reason, "Cancellation reason", 1000);
    if (["delivered", "cancelled"].includes(row.status))
      throw new AppError(409, "This booking cannot be cancelled");
    const pending = ["confirmed", "in_transit"].includes(row.status);
    const result = await TransportBooking.findOneAndUpdate(
      {
        _id: row._id,
        status: row.status,
        ...(pending ? { cancellationRequestedAt: null } : {}),
      },
      {
        $set: pending
          ? { cancellationRequestedAt: new Date(), cancellationReason: reason }
          : { status: "cancelled", cancellationReason: reason },
        $push: {
          timeline: {
            status: pending ? row.status : "cancelled",
            message: pending ? "Cancellation requested: " + reason : reason,
            actor: "Seller",
            at: new Date(),
          },
        },
      },
      { returnDocument: "after" },
    );
    if (!result)
      throw new AppError(
        409,
        "The booking changed or a cancellation is already pending",
      );
    res.json({ row: clean(result) });
  }),
);
sellerTransportRouter.post(
  "/:id/documents",
  upload.single("file"),
  asyncHandler(async (req, res) => saveFile(req, res)),
);
sellerTransportRouter.get(
  "/:id/documents/:documentId",
  asyncHandler(async (req, res) => getFile(req, res)),
);
sellerTransportRouter.get(
  "/:id/statement",
  asyncHandler(async (req, res) => pdf(req, res)),
);
sellerTransportRouter.use(uploadErrors);

export const adminTransportRouter = Router();
adminTransportRouter.use(requireAdminAuth, attachAdminScope);
adminTransportRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { page, limit, skip, search } = list(req.query);
    const filter: any = { ...req.adminScope!.scopeFilter() };
    if (["international", "ftl"].includes(req.query.kind))
      filter.kind = req.query.kind;
    if (req.query.status) filter.status = text(req.query.status, "Status", 30);
    if (req.query.userId) {
      req.adminScope!.assertCanAccessSeller(id(req.query.userId));
      filter.userId = id(req.query.userId);
    }
    if (search)
      filter.$or = [
        { reference: new RegExp(search, "i") },
        { "destination.city": new RegExp(search, "i") },
        { carrierReference: new RegExp(search, "i") },
      ];
    const [rows, total] = await Promise.all([
      TransportBooking.find(filter)
        .populate("userId", "name businessName email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      TransportBooking.countDocuments(filter),
    ]);
    res.json({ rows: rows.map(clean), total, page, limit });
  }),
);
adminTransportRouter.get(
  "/:id",
  asyncHandler(async (req, res) =>
    res.json({ row: clean(await scoped(req, req.params.id, true)) }),
  ),
);
adminTransportRouter.post(
  "/:id/quote",
  asyncHandler(async (req, res) => {
    const original = await scoped(req, req.params.id, true);
    permission(req, original.kind);
    const row = await quoteTransportBooking(
      req.params.id,
      req.body,
      req.adminScope!.adminName,
    );
    recordAudit(req, {
      targetType: "TransportBooking",
      targetId: row._id,
      sellerId: row.userId,
      action: "transport.quote",
    });
    res.json({ row: clean(row) });
  }),
);
adminTransportRouter.post(
  "/:id/status",
  asyncHandler(async (req, res) => {
    const original = await scoped(req, req.params.id, true);
    permission(req, original.kind);
    const row = await moveTransportBooking(
      req.params.id,
      req.body,
      req.adminScope!.adminName,
    );
    recordAudit(req, {
      targetType: "TransportBooking",
      targetId: row._id,
      sellerId: row.userId,
      action: "transport.status",
      metadata: { status: row.status },
    });
    res.json({ row: clean(row) });
  }),
);
adminTransportRouter.post(
  "/:id/payment",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.TRANSPORT_SETTLE);
    const row = await scoped(req, req.params.id, true);
    if (!["confirmed", "in_transit", "delivered"].includes(row.status))
      throw new AppError(409, "A confirmed booking is required");
    const reference = text(req.body.reference, "Payment reference", 100);
    const result = await TransportBooking.findOneAndUpdate(
      { _id: row._id, "billing.status": "unpaid" },
      {
        $set: { billing: { status: "paid", reference, paidAt: new Date() } },
        $push: {
          timeline: {
            status: row.status,
            message: "Full payment recorded",
            actor: req.adminScope!.adminName,
            at: new Date(),
          },
        },
      },
      { returnDocument: "after" },
    );
    if (!result) throw new AppError(409, "Payment has already been recorded");
    recordAudit(req, {
      targetType: "TransportBooking",
      targetId: row._id,
      sellerId: row.userId,
      action: "transport.payment",
      metadata: { reference },
    });
    res.json({ row: clean(result) });
  }),
);
adminTransportRouter.post(
  "/:id/documents",
  upload.single("file"),
  asyncHandler(async (req, res) => saveFile(req, res, true)),
);
adminTransportRouter.get(
  "/:id/documents/:documentId",
  asyncHandler(async (req, res) => getFile(req, res, true)),
);
adminTransportRouter.get(
  "/:id/statement",
  asyncHandler(async (req, res) => pdf(req, res, true)),
);
adminTransportRouter.use(uploadErrors);
