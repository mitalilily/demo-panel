import { User, UserRole } from "../models/User.js";
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import crypto from "node:crypto";
import bcrypt from "bcrypt";
import {
  FranchiseApplication,
  FranchisePartner,
  FranchiseDocument,
  FranchiseCommission,
  FranchiseSettlement,
  FranchiseEvent,
  FranchiseSession,
  FranchiseSupport,
} from "../models/Franchise.js";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { PERMISSIONS } from "../config/permissions.js";
import { AppError } from "../utils/AppError.js";
import { recordAudit } from "../utils/auditLog.js";
import { generateSeriesId } from "../services/idGenerator.js";
import {
  requireFranchise,
  franchiseLogin,
  franchiseRefresh,
  franchiseLogout,
  franchiseCookie,
  clearFranchiseCookie,
  FRANCHISE_COOKIE,
  safePartner,
} from "../services/franchiseAuth.js";
import {
  updateFranchiseTerms,
  activateFranchise,
  suspendFranchise,
  franchiseEvent,
  reconcileFranchiseCommissions,
  franchiseSummary,
  buildFranchiseSettlement,
  changeFranchiseSettlement,
} from "../services/franchise.js";
import {
  id,
  text,
  email,
  phone,
  date,
  list,
  fileType,
} from "../services/portalValidation.js";
import { uploadDocument, downloadDocument } from "../services/storage.js";
import { portalPdf, csv, money } from "../services/portalDocuments.js";
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
});
const actor = (req: Request) =>
  req.adminScope?.adminName || "Franchise partner";
function manage(req: Request) {
  req.adminScope!.requirePermission(PERMISSIONS.FRANCHISE_MANAGE);
}
function finance(req: Request) {
  req.adminScope!.requirePermission(PERMISSIONS.FRANCHISE_SETTLE);
}
function audit(
  req: Request,
  targetId: string,
  type: "FranchiseApplication" | "FranchisePartner" | "FranchiseSettlement",
  action: string,
) {
  recordAudit(req, {
    targetId,
    targetType: type,
    action: "franchise." + action,
  });
}
const attachment = (res: Response, name: string) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="' + name.replace(/[^a-zA-Z0-9._-]/g, "_") + '"',
  );
};
async function partnerOr404(partnerId: string, bank = false) {
  const row = await FranchisePartner.findById(id(partnerId)).select(
    bank ? "+bank.accountNumber" : "",
  );
  if (!row) throw new AppError(404, "Franchise not found");
  return row;
}
async function sendFile(documentId: string, res: Response, partnerId?: string) {
  const file = await FranchiseDocument.findOne({
    _id: id(documentId),
    ...(partnerId ? { partnerId: id(partnerId) } : {}),
  });
  if (!file) throw new AppError(404, "Document not found");
  const data = await downloadDocument(file.key);
  attachment(res, file.name);
  res.type(file.contentType).send(data.buffer);
}
async function settlementPdf(
  statementId: string,
  res: Response,
  partnerId?: string,
) {
  const statement = await FranchiseSettlement.findOne({
    _id: id(statementId),
    ...(partnerId ? { partnerId: id(partnerId) } : {}),
  }).lean();
  if (!statement) throw new AppError(404, "Statement not found");
  const lines = await FranchiseCommission.find({
    _id: { $in: statement.lineIds },
  })
    .sort({ bookedAt: 1 })
    .lean();
  const pdf = await portalPdf(
    "Franchise commission statement",
    statement.reference,
    [
      ["Franchise", statement.partnerName],
      [
        "Earning period",
        statement.from.toISOString().slice(0, 10) +
          " to " +
          statement.to.toISOString().slice(0, 10),
      ],
      ["Status", statement.status],
      ["Total commission", money(statement.amountPaise)],
      ["Payment reference", statement.paymentReference || "Not yet paid"],
    ],
    lines.map((line) => [
      line.orderReference,
      line.service,
      money(line.amountPaise),
    ]),
  );
  attachment(res, statement.reference + ".pdf");
  res.type("application/pdf").send(pdf);
}
async function bankUpdate(partnerId: string, body: any) {
  if (
    await FranchiseSettlement.exists({
      partnerId: id(partnerId),
      status: { $in: ["building", "ready", "approved"] },
    })
  )
    throw new AppError(
      409,
      "An unpaid statement is open. Contact admin before changing bank details.",
    );
  const accountNumber = text(body.accountNumber, "Account number", 24);
  if (!/^\d{6,24}$/.test(accountNumber))
    throw new AppError(400, "Account number must contain 6 to 24 digits");
  const ifsc = text(body.ifsc, "IFSC", 11).toUpperCase();
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc))
    throw new AppError(400, "Enter a valid IFSC code");
  const bank = {
    accountName: text(body.accountName, "Account holder", 150),
    bankName: text(body.bankName, "Bank name", 150),
    accountNumber,
    ifsc,
    status: "pending",
    verifiedAt: null,
  };
  await FranchisePartner.updateOne({ _id: id(partnerId) }, { $set: { bank } });
}

export const franchiseRouter = Router();
const publicLimit = rateLimit({
  windowMs: 15 * 60000,
  limit: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again in 15 minutes." },
});
const loginLimit = rateLimit({
  windowMs: 15 * 60000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Try again later." },
});
franchiseRouter.post(
  "/applications",
  publicLimit,
  asyncHandler(async (req, res) => {
    if (req.body.contactConsent !== true || req.body.fax)
      throw new AppError(
        400,
        "Confirm that we may contact you about this enquiry",
      );
    const row = await FranchiseApplication.create({
      reference: await generateSeriesId("franchiseApplication"),
      name: text(req.body.name, "Name", 100),
      email: email(req.body.email),
      phone: phone(req.body.phone),
      businessName: text(req.body.businessName, "Business name", 150),
      preferredTerritory: text(
        req.body.preferredTerritory,
        "Preferred territory",
        300,
      ),
      experience: text(req.body.experience, "Experience", 1000, false),
      message: text(req.body.message, "Message", 2000, false),
    });
    await franchiseEvent(
      undefined,
      "Applicant",
      "application.created",
      row.reference,
      row._id,
    );
    res
      .status(201)
      .json({
        reference: row.reference,
        message: "Enquiry received. Our team will contact you.",
      });
  }),
);
franchiseRouter.post(
  "/auth/login",
  loginLimit,
  asyncHandler(async (req, res) => {
    const pair = await franchiseLogin(
      email(req.body.email),
      text(req.body.password, "Password", 128),
    );
    franchiseCookie(res, pair.refreshToken);
    res.setHeader("Cache-Control", "no-store");
    res.json({ accessToken: pair.accessToken, partner: pair.partner });
  }),
);
franchiseRouter.post(
  "/auth/refresh",
  asyncHandler(async (req, res) => {
    const pair = await franchiseRefresh(req.cookies?.[FRANCHISE_COOKIE] || "");
    franchiseCookie(res, pair.refreshToken);
    res.setHeader("Cache-Control", "no-store");
    res.json({ accessToken: pair.accessToken, partner: pair.partner });
  }),
);
franchiseRouter.post(
  "/auth/logout",
  asyncHandler(async (req, res) => {
    await franchiseLogout(req.cookies?.[FRANCHISE_COOKIE] || "");
    clearFranchiseCookie(res);
    res.json({ ok: true });
  }),
);
franchiseRouter.use(requireFranchise);
franchiseRouter.get(
  "/auth/me",
  asyncHandler(async (req, res) =>
    res.json({
      partner: safePartner(await partnerOr404(req.franchiseId!), false),
    }),
  ),
);
franchiseRouter.post(
  "/auth/change-password",
  loginLimit,
  asyncHandler(async (req, res) => {
    const partner = await FranchisePartner.findById(req.franchiseId).select(
      "+passwordHash",
    );
    if (
      !partner ||
      !(await bcrypt.compare(
        text(req.body.currentPassword, "Current password", 128),
        partner.passwordHash || "",
      ))
    )
      throw new AppError(400, "Current password is incorrect");
    const password = text(req.body.newPassword, "New password", 128);
    if (password.length < 12)
      throw new AppError(400, "Use at least 12 characters");
    partner.passwordHash = await bcrypt.hash(password, 12);
    partner.tokenVersion += 1;
    await partner.save();
    await FranchiseSession.deleteMany({ partnerId: partner._id });
    clearFranchiseCookie(res);
    await franchiseEvent(partner._id, partner.name, "password.changed");
    res.json({ ok: true });
  }),
);
franchiseRouter.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const partner = await partnerOr404(req.franchiseId!);
    const [summary, documents, recent, statements, tickets] = await Promise.all(
      [
        franchiseSummary(partner._id),
        FranchiseDocument.find({ partnerId: partner._id })
          .select("-key")
          .sort({ createdAt: -1 })
          .lean(),
        FranchiseCommission.find({
          partnerId: partner._id,
          service: { $ne: "adjustment" },
        })
          .sort({ bookedAt: -1 })
          .limit(5)
          .lean(),
        FranchiseSettlement.find({ partnerId: partner._id })
          .sort({ createdAt: -1 })
          .limit(3)
          .lean(),
        FranchiseSupport.countDocuments({
          partnerId: partner._id,
          status: "open",
        }),
      ],
    );
    res.json({
      partner: safePartner(partner),
      summary,
      documents,
      recent,
      statements,
      openTickets: tickets,
    });
  }),
);
franchiseRouter.get(
  "/shipments",
  asyncHandler(async (req, res) => {
    const { page, limit, skip, search } = list(req.query);
    const filter: any = { partnerId: id(req.franchiseId!) };
    if (search)
      filter.$or = [
        { orderReference: new RegExp(search, "i") },
        { awb: new RegExp(search, "i") },
        { sellerName: new RegExp(search, "i") },
      ];
    if (
      ["parcel", "international", "ftl", "adjustment"].includes(
        req.query.service,
      )
    )
      filter.service = req.query.service;
    if (["pending", "eligible", "reversed"].includes(req.query.state))
      filter.state = req.query.state;
    const [rows, total] = await Promise.all([
      FranchiseCommission.find(filter)
        .populate("settlementId", "reference status")
        .sort({ bookedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      FranchiseCommission.countDocuments(filter),
    ]);
    res.json({ rows, total, page, limit });
  }),
);
franchiseRouter.get(
  "/shipments/export",
  asyncHandler(async (req, res) => {
    const rows = await FranchiseCommission.find({
      partnerId: id(req.franchiseId!),
    })
      .sort({ bookedAt: -1 })
      .limit(50000)
      .lean();
    attachment(res, "searchcraft-franchise-earnings.csv");
    res
      .type("text/csv")
      .send(
        csv([
          [
            "Shipment",
            "Service",
            "Seller",
            "Booked",
            "Status",
            "Commission INR",
          ],
          ...rows.map((row) => [
            row.orderReference,
            row.service,
            row.sellerName,
            row.bookedAt.toISOString(),
            row.state,
            row.amountPaise / 100,
          ]),
        ]),
      );
  }),
);
franchiseRouter.get(
  "/settlements",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = list(req.query),
      filter = { partnerId: id(req.franchiseId!) };
    const [rows, total] = await Promise.all([
      FranchiseSettlement.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      FranchiseSettlement.countDocuments(filter),
    ]);
    res.json({ rows, total, page, limit });
  }),
);
franchiseRouter.get(
  "/settlements/:id/pdf",
  asyncHandler(async (req, res) =>
    settlementPdf(req.params.id, res, req.franchiseId),
  ),
);
franchiseRouter.get(
  "/documents/:id",
  asyncHandler(async (req, res) =>
    sendFile(req.params.id, res, req.franchiseId),
  ),
);
franchiseRouter.get(
  "/profile",
  asyncHandler(async (req, res) =>
    res.json({
      partner: safePartner(await partnerOr404(req.franchiseId!, true), true),
    }),
  ),
);
franchiseRouter.put(
  "/profile",
  asyncHandler(async (req, res) => {
    const fields = {
      name: text(req.body.name, "Contact name", 100),
      phone: phone(req.body.phone),
      address: text(req.body.address, "Address", 500, false),
      taxId: text(req.body.taxId, "Tax ID", 50, false),
    };
    await FranchisePartner.updateOne(
      { _id: id(req.franchiseId!) },
      { $set: fields },
    );
    await franchiseEvent(req.franchiseId!, fields.name, "profile.updated");
    res.json({ ok: true });
  }),
);
franchiseRouter.put(
  "/profile/bank",
  asyncHandler(async (req, res) => {
    await bankUpdate(req.franchiseId!, req.body);
    await franchiseEvent(req.franchiseId!, "Partner", "bank.submitted");
    res.json({ ok: true });
  }),
);
franchiseRouter.get(
  "/support",
  asyncHandler(async (req, res) => {
    const rows = await FranchiseSupport.find({
      partnerId: id(req.franchiseId!),
    })
      .sort({ updatedAt: -1 })
      .limit(100)
      .lean();
    res.json({ rows });
  }),
);
franchiseRouter.post(
  "/support",
  publicLimit,
  asyncHandler(async (req, res) => {
    const row = await FranchiseSupport.create({
      partnerId: id(req.franchiseId!),
      reference: await generateSeriesId("ticket"),
      subject: text(req.body.subject, "Subject", 150),
      messages: [
        {
          body: text(req.body.body, "Message", 5000),
          actor: "Partner",
          from: "partner",
          at: new Date(),
        },
      ],
    });
    res.status(201).json(row);
  }),
);
franchiseRouter.post(
  "/support/:id/reply",
  asyncHandler(async (req, res) => {
    const row = await FranchiseSupport.findOneAndUpdate(
      {
        _id: id(req.params.id),
        partnerId: id(req.franchiseId!),
        status: "open",
      },
      {
        $push: {
          messages: {
            body: text(req.body.body, "Message", 5000),
            actor: "Partner",
            from: "partner",
            at: new Date(),
          },
        },
      },
      { returnDocument: "after" },
    );
    if (!row) throw new AppError(404, "Open support request not found");
    res.json(row);
  }),
);

export const adminFranchiseRouter = Router();
adminFranchiseRouter.use(
  requireAdminAuth,
  attachAdminScope,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      req.adminScope!.requirePermission(PERMISSIONS.FRANCHISE_VIEW);
      res.setHeader("Cache-Control", "no-store");
      next();
    } catch (error) {
      const err = error as AppError;
      res.status(err.status || 403).json({ error: err.message });
    }
  },
);
adminFranchiseRouter.get(
  "/options",
  asyncHandler(async (_req, res) => {
    const sellers = await User.find({
      role: UserRole.USER,
      parentUserId: null,
      isDeleted: { $ne: true },
      isActive: true,
    })
      .select("businessName name email")
      .sort({ businessName: 1 })
      .limit(2000)
      .lean();
    res.json({ sellers });
  }),
);
adminFranchiseRouter.get(
  "/summary",
  asyncHandler(async (_req, res) => {
    const [summary, applications, partners, active, openTickets] =
      await Promise.all([
        franchiseSummary(),
        FranchiseApplication.countDocuments({
          status: { $nin: ["approved", "rejected"] },
        }),
        FranchisePartner.countDocuments({}),
        FranchisePartner.countDocuments({ status: "active" }),
        FranchiseSupport.countDocuments({ status: "open" }),
      ]);
    res.json({ ...summary, applications, partners, active, openTickets });
  }),
);
adminFranchiseRouter.get(
  "/applications",
  asyncHandler(async (req, res) => {
    const { page, limit, skip, search } = list(req.query);
    const filter: any = {};
    if (search)
      filter.$or = [
        { name: new RegExp(search, "i") },
        { businessName: new RegExp(search, "i") },
        { email: new RegExp(search, "i") },
      ];
    if (req.query.status) filter.status = text(req.query.status, "Status", 30);
    const [rows, total] = await Promise.all([
      FranchiseApplication.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      FranchiseApplication.countDocuments(filter),
    ]);
    res.json({ rows, total, page, limit });
  }),
);
adminFranchiseRouter.patch(
  "/applications/:id",
  asyncHandler(async (req, res) => {
    manage(req);
    const fields: any = {};
    if (req.body.status) {
      if (
        ![
          "contacted",
          "under_review",
          "agreement_pending",
          "rejected",
        ].includes(req.body.status)
      )
        throw new AppError(400, "Choose a valid review status");
      fields.status = req.body.status;
    }
    if (req.body.notes !== undefined)
      fields.notes = text(req.body.notes, "Review notes", 5000, false);
    const row = await FranchiseApplication.findOneAndUpdate(
      { _id: id(req.params.id), status: { $ne: "approved" } },
      { $set: fields },
      { returnDocument: "after" },
    );
    if (!row)
      throw new AppError(
        409,
        "This application is unavailable or already approved",
      );
    await franchiseEvent(
      row.partnerId,
      actor(req),
      "application.reviewed",
      fields.status || "Notes updated",
      row._id,
    );
    audit(req, String(row._id), "FranchiseApplication", "application.reviewed");
    res.json(row);
  }),
);
adminFranchiseRouter.post(
  "/applications/:id/onboard",
  asyncHandler(async (req, res) => {
    manage(req);
    const application = await FranchiseApplication.findById(id(req.params.id));
    if (!application || application.status === "rejected")
      throw new AppError(404, "Open application not found");
    let partner = await FranchisePartner.findOne({
      applicationId: application._id,
    });
    if (!partner)
      partner = await FranchisePartner.create({
        applicationId: application._id,
        code: await generateSeriesId("franchise"),
        name: application.name,
        email: application.email,
        phone: application.phone,
        businessName: application.businessName,
        isDemoData: application.isDemoData,
      });
    application.partnerId = partner._id;
    if (application.status !== "approved")
      application.status = "agreement_pending";
    await application.save();
    await franchiseEvent(
      partner._id,
      actor(req),
      "onboarding.started",
      application.reference,
      application._id,
    );
    audit(req, String(partner._id), "FranchisePartner", "onboarding.started");
    res.json({ partner: safePartner(partner) });
  }),
);
adminFranchiseRouter.get(
  "/partners",
  asyncHandler(async (req, res) => {
    const { page, limit, skip, search } = list(req.query);
    const filter: any = {};
    if (search)
      filter.$or = [
        { businessName: new RegExp(search, "i") },
        { email: new RegExp(search, "i") },
        { code: new RegExp(search, "i") },
      ];
    if (["draft", "active", "suspended"].includes(req.query.status))
      filter.status = req.query.status;
    const [rows, total] = await Promise.all([
      FranchisePartner.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      FranchisePartner.countDocuments(filter),
    ]);
    res.json({ rows: rows.map((row) => safePartner(row)), total, page, limit });
  }),
);
adminFranchiseRouter.get(
  "/partners/:id",
  asyncHandler(async (req, res) => {
    const partner = await partnerOr404(req.params.id, true);
    const [documents, events, summary, support] = await Promise.all([
      FranchiseDocument.find({ partnerId: partner._id })
        .select("-key")
        .sort({ createdAt: -1 })
        .lean(),
      FranchiseEvent.find({ partnerId: partner._id })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      franchiseSummary(partner._id),
      FranchiseSupport.find({ partnerId: partner._id })
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean(),
    ]);
    res.json({
      partner: {
        ...safePartner(
          partner,
          req.adminScope!.has(PERMISSIONS.FRANCHISE_SETTLE),
        ),
        notes: partner.notes,
      },
      documents,
      events,
      summary,
      support,
    });
  }),
);
adminFranchiseRouter.patch(
  "/partners/:id",
  asyncHandler(async (req, res) => {
    manage(req);
    const partner = await partnerOr404(req.params.id);
    partner.name = text(req.body.name, "Contact name", 100);
    partner.businessName = text(req.body.businessName, "Business name", 150);
    partner.phone = phone(req.body.phone);
    partner.address = text(req.body.address, "Address", 500, false);
    partner.taxId = text(req.body.taxId, "Tax ID", 50, false);
    partner.notes = text(req.body.notes, "Internal notes", 5000, false);
    await partner.save();
    await franchiseEvent(partner._id, actor(req), "profile.updated");
    audit(req, String(partner._id), "FranchisePartner", "profile.updated");
    res.json({ partner: safePartner(partner) });
  }),
);
adminFranchiseRouter.put(
  "/partners/:id/terms",
  asyncHandler(async (req, res) => {
    manage(req);
    const partner = await updateFranchiseTerms(
      req.params.id,
      req.body,
      actor(req),
    );
    audit(req, req.params.id, "FranchisePartner", "terms.updated");
    res.json({ partner: safePartner(partner) });
  }),
);
adminFranchiseRouter.post(
  "/partners/:id/activate",
  asyncHandler(async (req, res) => {
    manage(req);
    const result = await activateFranchise(req.params.id, actor(req));
    audit(req, req.params.id, "FranchisePartner", "activated");
    res.json({
      partner: safePartner(result.partner),
      oneTimePassword: result.password,
    });
  }),
);
adminFranchiseRouter.post(
  "/partners/:id/reset-login",
  asyncHandler(async (req, res) => {
    manage(req);
    const partner = await partnerOr404(req.params.id);
    const password = crypto.randomBytes(18).toString("base64url");
    partner.passwordHash = await bcrypt.hash(password, 12);
    partner.tokenVersion += 1;
    await partner.save();
    await FranchiseSession.deleteMany({ partnerId: partner._id });
    await franchiseEvent(partner._id, actor(req), "login.reset");
    audit(req, req.params.id, "FranchisePartner", "login.reset");
    res.json({ partner: safePartner(partner), oneTimePassword: password });
  }),
);
adminFranchiseRouter.post(
  "/partners/:id/suspend",
  asyncHandler(async (req, res) => {
    manage(req);
    const partner = await suspendFranchise(req.params.id, actor(req));
    audit(req, req.params.id, "FranchisePartner", "suspended");
    res.json({ partner: safePartner(partner) });
  }),
);
adminFranchiseRouter.put(
  "/partners/:id/bank",
  asyncHandler(async (req, res) => {
    finance(req);
    await partnerOr404(req.params.id);
    await bankUpdate(req.params.id, req.body);
    await franchiseEvent(req.params.id, actor(req), "bank.updated");
    audit(req, req.params.id, "FranchisePartner", "bank.updated");
    res.json({ ok: true });
  }),
);
adminFranchiseRouter.post(
  "/partners/:id/bank/verify",
  asyncHandler(async (req, res) => {
    finance(req);
    const partner = await partnerOr404(req.params.id, true);
    if (!partner.bank?.accountNumber || !partner.bank.ifsc)
      throw new AppError(400, "Add complete bank details first");
    partner.bank.status = "verified";
    partner.bank.verifiedAt = new Date();
    await partner.save();
    await franchiseEvent(partner._id, actor(req), "bank.verified");
    audit(req, req.params.id, "FranchisePartner", "bank.verified");
    res.json({ ok: true });
  }),
);
adminFranchiseRouter.post(
  "/partners/:id/documents",
  upload.single("file"),
  asyncHandler(async (req, res) => {
    manage(req);
    await partnerOr404(req.params.id);
    if (!req.file) throw new AppError(400, "Choose a document");
    if (
      !["identity", "agreement", "signed_agreement", "other"].includes(
        req.body.kind,
      )
    )
      throw new AppError(400, "Choose a document category");
    const type = fileType(req.file),
      key =
        "franchise/" +
        req.params.id +
        "/" +
        crypto.randomUUID() +
        "." +
        type.ext;
    await uploadDocument(key, req.file.buffer, type.mime);
    const row = await FranchiseDocument.create({
      partnerId: id(req.params.id),
      kind: req.body.kind,
      name: req.file.originalname.slice(0, 180),
      key,
      contentType: type.mime,
      version:
        1 +
        (await FranchiseDocument.countDocuments({
          partnerId: id(req.params.id),
          kind: req.body.kind,
        })),
    });
    await franchiseEvent(
      req.params.id,
      actor(req),
      "document.uploaded",
      row.name,
    );
    res.status(201).json({ _id: row._id, name: row.name, kind: row.kind });
  }),
);
adminFranchiseRouter.post(
  "/documents/:id/verify",
  asyncHandler(async (req, res) => {
    manage(req);
    const row = await FranchiseDocument.findByIdAndUpdate(
      id(req.params.id),
      {
        $set: { verifiedAt: new Date(), verifiedBy: req.actorId || req.userId },
      },
      { returnDocument: "after" },
    );
    if (!row) throw new AppError(404, "Document not found");
    await franchiseEvent(
      row.partnerId,
      actor(req),
      "document.verified",
      row.name,
    );
    audit(req, String(row.partnerId), "FranchisePartner", "document.verified");
    res.json({ ok: true });
  }),
);
adminFranchiseRouter.get(
  "/documents/:id",
  asyncHandler(async (req, res) => sendFile(req.params.id, res)),
);
adminFranchiseRouter.post(
  "/reconcile",
  asyncHandler(async (req, res) => {
    finance(req);
    res.json(await reconcileFranchiseCommissions());
  }),
);
adminFranchiseRouter.get(
  "/commissions",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = list(req.query);
    const filter = req.query.partnerId
      ? { partnerId: id(req.query.partnerId) }
      : {};
    const [rows, total] = await Promise.all([
      FranchiseCommission.find(filter)
        .populate("settlementId", "reference status")
        .sort({ bookedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      FranchiseCommission.countDocuments(filter),
    ]);
    res.json({ rows, total, page, limit });
  }),
);
adminFranchiseRouter.get(
  "/settlements",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = list(req.query);
    const filter: any = {};
    if (req.query.partnerId) filter.partnerId = id(req.query.partnerId);
    if (["ready", "approved", "paid", "void"].includes(req.query.status))
      filter.status = req.query.status;
    const [rows, total] = await Promise.all([
      FranchiseSettlement.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      FranchiseSettlement.countDocuments(filter),
    ]);
    res.json({ rows, total, page, limit });
  }),
);
adminFranchiseRouter.post(
  "/partners/:id/settlements",
  asyncHandler(async (req, res) => {
    finance(req);
    const row = await buildFranchiseSettlement(
      req.params.id,
      date(req.body.from, "Period start"),
      date(req.body.to, "Period end"),
      actor(req),
    );
    audit(req, String(row._id), "FranchiseSettlement", "statement.created");
    res.status(201).json(row);
  }),
);
adminFranchiseRouter.post(
  "/settlements/:id/action",
  asyncHandler(async (req, res) => {
    finance(req);
    const row = await changeFranchiseSettlement(
      req.params.id,
      text(req.body.action, "Action", 20),
      req.body.paymentReference || "",
      actor(req),
    );
    audit(
      req,
      req.params.id,
      "FranchiseSettlement",
      "statement." + req.body.action,
    );
    res.json(row);
  }),
);
adminFranchiseRouter.get(
  "/settlements/:id/pdf",
  asyncHandler(async (req, res) => settlementPdf(req.params.id, res)),
);
adminFranchiseRouter.post(
  "/support/:id/reply",
  asyncHandler(async (req, res) => {
    manage(req);
    const fields: any = {};
    if (req.body.close === true) fields.status = "closed";
    const update: any = { $set: fields };
    if (req.body.body)
      update.$push = {
        messages: {
          body: text(req.body.body, "Reply", 5000),
          actor: actor(req),
          from: "admin",
          at: new Date(),
        },
      };
    if (!req.body.body && req.body.close !== true)
      throw new AppError(400, "Write a reply");
    const row = await FranchiseSupport.findByIdAndUpdate(
      id(req.params.id),
      update,
      { returnDocument: "after" },
    );
    if (!row) throw new AppError(404, "Support request not found");
    await franchiseEvent(
      row.partnerId,
      actor(req),
      "support.replied",
      row.reference,
    );
    res.json(row);
  }),
);
adminFranchiseRouter.use(
  (error: any, _req: Request, res: Response, next: NextFunction) => {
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
  },
);
