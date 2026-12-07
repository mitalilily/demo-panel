import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import path from "path";
import Referral, { type ReferralStatus } from "../models/Referral.js";
import { ReferralOrderUpload } from "../models/ReferralOrderUpload.js";
import { User, UserRole } from "../models/User.js";
import { RefreshToken } from "../models/RefreshToken.js";
import { BCRYPT_ROUNDS } from "../config/constants.js";
import { generateReferralId, generateMerchantId } from "../services/idGenerator.js";
import { createWallet } from "../services/wallet.js";
import { uploadDocument, downloadDocument } from "../services/storage.js";
import { sendReferralApprovalEmail, sendReferralSubmissionEmail } from "../services/referralEmailService.js";
import { emitToUser } from "../services/realtime.js";
import { createBulkOrderBatch } from "../services/bulkOrderBatch.js";
import logger from "../config/logger.js";

const TAG = "[ReferralController]";

const CSV_HEADER_ALIASES: Record<string, string> = {
  "order id": "orderId",
  "pickup address id": "pickupAddressId",
  "preferred pickup date": "preferredPickupDate",
  "pickup date": "preferredPickupDate",
  "preferred pickup time": "preferredPickupTime",
  "pickup time": "preferredPickupTime",
  "buyer phone": "buyerPhone",
  "buyer phone number": "buyerPhone",
  "buyer mobile": "buyerPhone",
  "buyer mobile no": "buyerPhone",
  "buyer's mobile no.": "buyerPhone",
  "buyer's mobile no": "buyerPhone",
  "buyer's mobile number": "buyerPhone",
  "buyer's phone": "buyerPhone",
  "buyer's phone number": "buyerPhone",
  "buyer mobile no.": "buyerPhone",
  "buyer's first name": "buyerName",
  "buyer first name": "buyerName",
  "buyer's last name": "buyerLastName",
  "buyer last name": "buyerLastName",
  "email": "buyerEmail",
  "shipping complete address": "address",
  "shipping address landmark": "address2",
  "shipping address pincode": "pincode",
  "shipping address city": "city",
  "shipping address state": "state",
  "shipping address country": "country",
  "product name": "product_1_name",
  "per unit price in inr": "product_1_price",
  "per unit price in inr inclusive of tax": "product_1_price",
  "product quantity": "product_1_quantity",
  "master sku": "masterSku",
  "payment method": "paymentType",
  "payment method cod prepaid": "paymentType",
  "partial cod": "partialCod",
  "partial cod yes no": "partialCod",
  "paid amount": "paidAmount",
  "paid amount rs.": "paidAmount",
  "paid amount rs": "paidAmount",
  "weight of shipment": "weight_kg",
  "weight of shipment kg": "weight_kg",
  "length": "length_cm",
  "length cm": "length_cm",
  "breadth": "breadth_cm",
  "breadth cm": "breadth_cm",
  "height": "height_cm",
  "height cm": "height_cm",
  "courier id": "courierIdPreference",
};

function normalizeCsvHeader(label: string): string {
  return label
    .trim()
    .replace(/^\*/, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-zA-Z0-9']+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function mapRawCsvRow(row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(row)) {
    const canonical = CSV_HEADER_ALIASES[normalizeCsvHeader(key)] ?? key;
    out[canonical] = value;
  }
  return out;
}

function sanitizeFileName(filename: string): string {
  return filename.replace(/[^a-zA-Z0-9._-]/g, "_");
}

export async function handleApplyReferral(req: Request, res: Response) {
  const files = (req.files as { [fieldname: string]: Express.Multer.File[] }) || {};

  const panCardFile = files.panCard?.[0];
  const aadhaarFrontFile = files.aadhaarFront?.[0];
  const aadhaarBackFile = files.aadhaarBack?.[0];
  const bankProofFile = files.bankProof?.[0];
  const gstCertificateFile = files.gstCertificate?.[0];

  if (!panCardFile) {
    res.status(400).json({ success: false, error: "PAN Card document is required" });
    return;
  }
  if (!aadhaarFrontFile) {
    res.status(400).json({ success: false, error: "Aadhaar Card (front) document is required" });
    return;
  }
  if (!bankProofFile) {
    res.status(400).json({ success: false, error: "Bank Proof document (cancelled cheque or passbook) is required" });
    return;
  }

  // Reject duplicate applications — one email can only apply once
  const normalizedApplicantEmail = String(req.body.email || "").toLowerCase().trim();
  const existingApplication = await Referral.findOne({
    email: normalizedApplicantEmail,
    isDeleted: { $ne: true },
  }).lean();
  if (existingApplication) {
    res.status(400).json({ success: false, error: "An application with this email address already exists. Each email can only apply once." });
    return;
  }

  // Parse and validate seller list
  let rawSellers: Array<{ sellerCode: string; sellerName: string }> = [];
  try {
    const parsed = typeof req.body.sellers === "string" ? JSON.parse(req.body.sellers) : req.body.sellers;
    if (Array.isArray(parsed)) rawSellers = parsed;
  } catch { /* ignore */ }

  if (rawSellers.length === 0) {
    res.status(400).json({ success: false, error: "At least one seller referral code is required." });
    return;
  }

  const validatedSellers: Array<{ sellerCode: string; sellerName: string; sellerUserId: any; isVerified: boolean; verifiedAt: Date }> = [];
  for (const entry of rawSellers) {
    const code = String(entry.sellerCode || "").trim().toUpperCase();
    if (!code) continue;
    const seller = await User.findOne({ sellerReferralCode: code, isDeleted: { $ne: true }, isActive: true }).lean();
    if (!seller) {
      res.status(400).json({ success: false, error: `Invalid referral code: ${code}. Please verify with that seller.` });
      return;
    }
    validatedSellers.push({
      sellerCode: code,
      sellerName: String(entry.sellerName || "").trim() || (seller.name as string) || "",
      sellerUserId: seller._id,
      isVerified: true,
      verifiedAt: new Date(),
    });
  }

  if (validatedSellers.length === 0) {
    res.status(400).json({ success: false, error: "At least one valid seller referral code is required." });
    return;
  }

  // Keep legacy fields for backward compat (first seller)
  const referredByCode = validatedSellers[0].sellerCode;
  const referredByName = validatedSellers[0].sellerName;
  const referredByUserId = validatedSellers[0].sellerUserId;

  const referralId = await generateReferralId();

  // Upload files to storage
  const uploadFile = async (file: Express.Multer.File, docName: string) => {
    const ext = path.extname(file.originalname).toLowerCase() || ".pdf";
    const key = `referrals/${referralId}/${docName}_${Date.now()}${ext}`;
    await uploadDocument(key, file.buffer, file.mimetype);
    return {
      url: key,
      mime: file.mimetype,
      originalName: sanitizeFileName(file.originalname),
    };
  };

  const [panCard, aadhaarFront, aadhaarBack, bankProof, gstCertificate] = await Promise.all([
    uploadFile(panCardFile, "pan_card"),
    uploadFile(aadhaarFrontFile, "aadhaar_front"),
    aadhaarBackFile ? uploadFile(aadhaarBackFile, "aadhaar_back") : Promise.resolve(undefined),
    uploadFile(bankProofFile, "bank_proof"),
    gstCertificateFile ? uploadFile(gstCertificateFile, "gst_certificate") : Promise.resolve(undefined),
  ]);

  const cleanName = (req.body.name || "PARTNER").replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase();
  let codeCandidate = `REF-${cleanName || "DEMO"}-${Math.floor(1000 + Math.random() * 9000)}`;
  let codeExists = await Referral.exists({ referralCode: codeCandidate });
  while (codeExists) {
    codeCandidate = `REF-${cleanName || "DEMO"}-${Math.floor(1000 + Math.random() * 9000)}`;
    codeExists = await Referral.exists({ referralCode: codeCandidate });
  }

  const referral = await Referral.create({
    referralId,
    name: req.body.name,
    email: req.body.email,
    phone: req.body.phone,
    businessName: req.body.businessName || undefined,
    promotionChannel: req.body.promotionChannel || "Other",
    channelUrl: req.body.channelUrl || undefined,
    promotionPlan: req.body.promotionPlan || undefined,
    address: {
      street: req.body.street || "",
      city: req.body.city || "",
      state: req.body.state || "",
      pincode: req.body.pincode || "",
    },
    bankDetails: {
      accountHolderName: req.body.accountHolderName,
      accountNumber: req.body.accountNumber,
      bankName: req.body.bankName,
      ifsc: req.body.ifsc,
    },
    panNumber: req.body.panNumber,
    panCard,
    aadhaarNumber: req.body.aadhaarNumber,
    aadhaarFront,
    aadhaarBack: aadhaarBack || undefined,
    bankProof,
    gstin: req.body.gstin || undefined,
    gstCertificate: gstCertificate || undefined,
    referralCode: codeCandidate,
    status: "pending",
    commissionRate: 10,
    isActive: true,
    referredByCode,
    referredByName,
    referredByUserId,
    sellers: validatedSellers,
  });

  logger.info(`${TAG} New referral application submitted: ${referral.referralId} (${referral.name})`);

  // Create partner account immediately so they can log in and track their application status
  setImmediate(async () => {
    try {
      const normalizedEmail = referral.email.toLowerCase().trim();
      const tempPassword = randomBytes(24).toString("base64url");
      const passwordHash = await bcrypt.hash(tempPassword, BCRYPT_ROUNDS);

      let user = await User.findOne({ email: normalizedEmail });
      if (!user) {
        const merchantId = await generateMerchantId();
        user = await User.create({
          email: normalizedEmail,
          name: referral.name,
          phone: referral.phone,
          merchantId,
          passwordHash,
          role: UserRole.USER,
          isReferralPartner: true,
          isReferralOnly: true,
          isVerified: true,
          isActive: true,
          onboardingComplete: true,
          plan: "affiliate",
          affiliateCodeVerified: false,
        });
        await createWallet(user._id.toString());
      } else {
        user.passwordHash = passwordHash;
        user.isReferralPartner = true;
        await user.save();
      }

      referral.userId = user._id as mongoose.Types.ObjectId;
      await referral.save();

      await sendReferralSubmissionEmail({ referral, tempPassword });
    } catch (err: any) {
      logger.error(`${TAG} Error creating partner user or sending submission email: ${err.message}`);
    }
  });

  res.status(201).json({
    success: true,
    message: "Referral application submitted successfully",
    referral: {
      id: referral._id,
      referralId: referral.referralId,
      name: referral.name,
      email: referral.email,
      referralCode: referral.referralCode,
      status: referral.status,
      createdAt: referral.createdAt,
    },
  });
}

export async function handleAdminListReferrals(req: Request, res: Response) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 20));
  const skip = (page - 1) * limit;

  const query: Record<string, any> = {};

  if (req.query.search) {
    const s = String(req.query.search).trim();
    query.$or = [
      { name: { $regex: s, $options: "i" } },
      { email: { $regex: s, $options: "i" } },
      { phone: { $regex: s, $options: "i" } },
      { referralId: { $regex: s, $options: "i" } },
      { referralCode: { $regex: s, $options: "i" } },
      { businessName: { $regex: s, $options: "i" } },
    ];
  }

  if (req.query.status && req.query.status !== "all") {
    query.status = req.query.status;
  }

  if (req.query.isActive !== undefined && req.query.isActive !== "") {
    query.isActive = req.query.isActive === "true";
  }

  query.isDeleted = { $ne: true };

  const sort: Record<string, 1 | -1> = {};
  if (req.query.sortField) {
    sort[String(req.query.sortField)] = req.query.sortOrder === "asc" ? 1 : -1;
  } else {
    sort.createdAt = -1;
  }

  const [referrals, total, facetResult] = await Promise.all([
    Referral.find(query).sort(sort).skip(skip).limit(limit).lean(),
    Referral.countDocuments(query),
    Referral.aggregate([
      { $match: { isDeleted: { $ne: true } } },
      {
        $facet: {
          total: [{ $count: "count" }],
          approved: [{ $match: { status: "approved" } }, { $count: "count" }],
          pending: [{ $match: { status: "pending" } }, { $count: "count" }],
          underReview: [{ $match: { status: "under_review" } }, { $count: "count" }],
          rejected: [{ $match: { status: "rejected" } }, { $count: "count" }],
          active: [{ $match: { isActive: true } }, { $count: "count" }],
          inactive: [{ $match: { isActive: false } }, { $count: "count" }],
        },
      },
    ]),
  ]);

  const facet = facetResult[0] || {};
  const stats = {
    total: facet.total?.[0]?.count ?? 0,
    approved: facet.approved?.[0]?.count ?? 0,
    pending: facet.pending?.[0]?.count ?? 0,
    underReview: facet.underReview?.[0]?.count ?? 0,
    rejected: facet.rejected?.[0]?.count ?? 0,
    active: facet.active?.[0]?.count ?? 0,
    inactive: facet.inactive?.[0]?.count ?? 0,
  };

  const formatted = referrals.map((r) => ({
    id: r._id.toString(),
    referralId: r.referralId,
    name: r.name,
    email: r.email,
    phone: r.phone,
    businessName: r.businessName,
    promotionChannel: r.promotionChannel,
    channelUrl: r.channelUrl,
    referralCode: r.referralCode,
    status: r.status,
    commissionRate: r.commissionRate,
    isActive: r.isActive,
    panNumber: r.panNumber,
    aadhaarNumber: r.aadhaarNumber,
    referredByCode: r.referredByCode,
    referredByName: r.referredByName,
    referredByUserId: r.referredByUserId?.toString(),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));

  res.json({
    success: true,
    referrals: formatted,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
    stats,
  });
}

export async function handleAdminGetReferralById(req: Request, res: Response) {
  const referral = await Referral.findOne({ _id: req.params.id, isDeleted: { $ne: true } }).populate("reviewedBy", "name email").lean();
  if (!referral) {
    res.status(404).json({ success: false, error: "Referral not found" });
    return;
  }

  res.json({
    success: true,
    referral: {
      ...referral,
      id: referral._id.toString(),
    },
  });
}

export async function handleAdminUpdateReferralStatus(req: Request, res: Response) {
  const { status, commissionRate, referralCode, notes, rejectionReason } = req.body;

  const referral = await Referral.findById(req.params.id);
  if (!referral) {
    res.status(404).json({ success: false, error: "Referral not found" });
    return;
  }

  const previousStatus = referral.status;

  if (commissionRate !== undefined && !Number.isNaN(Number(commissionRate))) {
    referral.commissionRate = Number(commissionRate);
  }

  if (referralCode && referralCode.trim() !== referral.referralCode) {
    const codeExists = await Referral.exists({
      referralCode: referralCode.trim().toUpperCase(),
      _id: { $ne: referral._id },
    });
    if (codeExists) {
      res.status(400).json({ success: false, error: "This referral code is already taken" });
      return;
    }
    referral.referralCode = referralCode.trim().toUpperCase();
  }

  if (notes !== undefined) {
    referral.notes = notes;
  }

  if (rejectionReason !== undefined) {
    referral.rejectionReason = rejectionReason;
  }

  if (status && status !== referral.status) {
    referral.status = status as ReferralStatus;
    referral.reviewedBy = req.userId as any;
    referral.reviewedAt = new Date();

    if (status === "approved" && previousStatus !== "approved") {
      referral.isActive = true;
      try {
        const normalizedEmail = referral.email.toLowerCase().trim();
        let user = await User.findOne({
          $or: [{ _id: referral.userId }, { email: normalizedEmail }],
        });
        let isNewAccount = false;

        // Always generate a fresh temp password so the email link can autofill it
        const tempPassword = randomBytes(24).toString("base64url");
        const passwordHash = await bcrypt.hash(tempPassword, BCRYPT_ROUNDS);

        if (!user) {
          const merchantId = await generateMerchantId();
          user = await User.create({
            email: normalizedEmail,
            name: referral.name,
            phone: referral.phone,
            merchantId,
            passwordHash,
            role: UserRole.USER,
            isReferralPartner: true,
            isReferralOnly: true,
            isVerified: true,
            isActive: true,
            onboardingComplete: true,
            plan: "affiliate",
            affiliateCodeVerified: true,
          });
          await createWallet(user._id.toString());
          isNewAccount = true;
          logger.info(`${TAG} Created new partner User ${user._id} for referral ${referral.referralId}`);
        } else {
          user.isReferralPartner = true;
          if (user.isReferralOnly === undefined) user.isReferralOnly = true;
          user.isActive = true;
          user.isDeleted = false;
          user.deletedAt = undefined;
          user.onboardingComplete = true;
          user.isVerified = true;
          user.passwordHash = passwordHash;
          user.affiliateCodeVerified = true;
          await user.save();
          logger.info(`${TAG} Linked & activated existing User ${user._id} for referral ${referral.referralId}`);
        }

        referral.userId = user._id;
        await referral.save();

        await sendReferralApprovalEmail({ referral, tempPassword, isNewAccount });
      } catch (err: any) {
        logger.error(`${TAG} Error creating partner user or sending approval email: ${err.message}`);
      }
    } else if (status === "rejected") {
      // Deactivate referral and revoke access
      referral.isActive = false;
      try {
        const normalizedEmail = referral.email.toLowerCase().trim();
        const partnerUser = await User.findOne({
          $or: [{ _id: referral.userId }, { email: normalizedEmail }],
        });
        if (partnerUser) {
          if (partnerUser.isReferralOnly) {
            partnerUser.isActive = false;
            await partnerUser.save();
          }
          await RefreshToken.deleteMany({ userId: partnerUser._id });
          logger.info(`${TAG} Referral rejected: deactivated user ${partnerUser._id} and revoked tokens`);
        }
      } catch (err: any) {
        logger.error(`${TAG} Error deactivating user on referral rejection: ${err.message}`);
      }
    }
  }

  await referral.save();
  logger.info(`${TAG} Referral ${referral.referralId} updated: status=${referral.status}`);

  res.json({
    success: true,
    message: "Referral updated successfully",
    referral: {
      ...referral.toObject(),
      id: referral._id.toString(),
    },
  });
}

export async function handleAdminToggleReferralActive(req: Request, res: Response) {
  const referral = await Referral.findById(req.params.id);
  if (!referral) {
    res.status(404).json({ success: false, error: "Referral not found" });
    return;
  }

  referral.isActive = !referral.isActive;
  await referral.save();
  logger.info(`${TAG} Referral ${referral.referralId} active toggled to ${referral.isActive}`);

  try {
    const normalizedEmail = referral.email.toLowerCase().trim();
    const partnerUser = await User.findOne({
      $or: [{ _id: referral.userId }, { email: normalizedEmail }],
    });
    if (partnerUser && partnerUser.isReferralOnly) {
      partnerUser.isActive = referral.isActive;
      await partnerUser.save();
      if (!referral.isActive) {
        await RefreshToken.deleteMany({ userId: partnerUser._id });
      }
      logger.info(`${TAG} Synced user ${partnerUser._id} isActive to ${referral.isActive}`);
    }
  } catch (err: any) {
    logger.error(`${TAG} Error syncing partner user isActive: ${err.message}`);
  }

  res.json({
    success: true,
    message: `Referral ${referral.isActive ? "activated" : "deactivated"}`,
    isActive: referral.isActive,
  });
}

export async function handleAdminDeleteReferral(req: Request, res: Response) {
  const referral = await Referral.findOne({ _id: req.params.id, isDeleted: { $ne: true } });
  if (!referral) {
    res.status(404).json({ success: false, error: "Referral not found" });
    return;
  }

  referral.isDeleted = true;
  referral.deletedAt = new Date();
  referral.deletedBy = req.userId as any;
  referral.isActive = false;
  await referral.save();

  try {
    const normalizedEmail = referral.email.toLowerCase().trim();
    const partnerUser = await User.findOne({
      $or: [{ _id: referral.userId }, { email: normalizedEmail }],
    });
    if (partnerUser) {
      if (partnerUser.isReferralOnly) {
        partnerUser.isActive = false;
        partnerUser.isDeleted = true;
        partnerUser.deletedAt = new Date();
        await partnerUser.save();
      }
      await RefreshToken.deleteMany({ userId: partnerUser._id });
      logger.info(`${TAG} Referral deleted: revoked partner user ${partnerUser._id} sessions and marked deleted`);
    }
  } catch (err: any) {
    logger.error(`${TAG} Error soft-deleting partner user: ${err.message}`);
  }

  logger.info(`${TAG} Referral ${referral.referralId} soft-deleted by admin ${req.userId}`);

  res.json({
    success: true,
    message: "Referral lead deleted successfully",
  });
}

export async function handleServeReferralDocument(req: Request, res: Response) {
  const { id, docKey } = req.params;
  const referral = await Referral.findById(id).lean();
  if (!referral) {
    res.status(404).json({ success: false, error: "Referral not found" });
    return;
  }

  const validDocKeys = ["panCard", "aadhaarFront", "aadhaarBack", "bankProof", "gstCertificate"] as const;
  if (!validDocKeys.includes(docKey as any)) {
    res.status(400).json({ success: false, error: "Invalid document key" });
    return;
  }

  const doc = (referral as any)[docKey];
  if (!doc || !doc.url) {
    res.status(404).json({ success: false, error: "Document not found" });
    return;
  }

  try {
    const { buffer, contentType } = await downloadDocument(doc.url);
    res.set({
      "Content-Type": contentType || doc.mime || "application/octet-stream",
      "Content-Length": buffer.length,
      "Content-Disposition": `inline; filename="${doc.originalName || docKey}"`,
      "Cache-Control": "private, max-age=3600",
    });
    res.send(buffer);
  } catch (err) {
    logger.error(`${TAG} Failed to fetch referral document ${doc.url}:`, err);
    res.status(404).json({ success: false, error: "Document file not found in storage" });
  }
}

export async function handleGetMyReferralDashboard(req: Request, res: Response) {
  try {
    const userId = req.userId;
    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ success: false, error: "User not found" });
      return;
    }

    const referral = await Referral.findOne({
      $or: [
        { userId: user._id },
        { email: user.email?.toLowerCase().trim() },
      ],
    }).lean();

    if (!referral) {
      res.status(404).json({ success: false, error: "Referral partner profile not found" });
      return;
    }

    if (referral.status === "rejected" || !referral.isActive || !user.isActive) {
      res.status(403).json({
        success: false,
        error:
          referral.status === "rejected"
            ? `Your referral partner application was rejected${referral.rejectionReason ? `: ${referral.rejectionReason}` : ""}. Access is revoked.`
            : "Your referral partner account is deactivated.",
      });
      return;
    }

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [totalReferredCount, last7DaysCount] = await Promise.all([
      User.countDocuments({ referredBy: referral.referralCode }),
      User.countDocuments({ referredBy: referral.referralCode, createdAt: { $gte: sevenDaysAgo } }),
    ]);

    res.json({
      success: true,
      partner: {
        id: referral._id.toString(),
        referralId: referral.referralId,
        name: referral.name,
        email: referral.email,
        referralCode: referral.referralCode,
        commissionRate: referral.commissionRate,
        status: referral.status,
        isActive: referral.isActive,
      },
      stats: {
        totalReferredMerchants: totalReferredCount,
        last7DaysReferredMerchants: last7DaysCount,
      },
    });
  } catch (err: any) {
    logger.error(`${TAG} Error fetching referral dashboard: ${err.message}`);
    res.status(500).json({ success: false, error: "Failed to fetch dashboard data" });
  }
}

export async function handleGetMySellerCode(req: Request, res: Response) {
  const user = await User.findById(req.userId).lean();
  if (!user) {
    res.status(404).json({ success: false, error: "User not found" });
    return;
  }

  if (!user.sellerReferralCode) {
    res.json({ success: true, code: null, leads: [] });
    return;
  }

  const leads = await Referral.find({
    $or: [
      { referredByCode: user.sellerReferralCode },
      { "sellers.sellerCode": user.sellerReferralCode },
    ],
    isDeleted: { $ne: true },
  })
    .select("name email phone status createdAt referralCode referralId")
    .sort({ createdAt: -1 })
    .lean();

  res.json({
    success: true,
    code: user.sellerReferralCode,
    leads: leads.map((l) => ({
      id: l._id.toString(),
      referralId: l.referralId,
      name: l.name,
      email: l.email,
      phone: l.phone,
      status: l.status,
      referralCode: l.referralCode,
      createdAt: l.createdAt,
    })),
  });
}

export async function handleGenerateMySellerCode(req: Request, res: Response) {
  const user = await User.findById(req.userId);
  if (!user) {
    res.status(404).json({ success: false, error: "User not found" });
    return;
  }

  if (user.sellerReferralCode) {
    res.status(400).json({ success: false, error: "You already have a referral code" });
    return;
  }

  const cleanName = (user.name || "SELLER").replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase() || "SELL";
  let code = `SLR-${cleanName}-${Math.floor(1000 + Math.random() * 9000)}`;
  while (await User.exists({ sellerReferralCode: code })) {
    code = `SLR-${cleanName}-${Math.floor(1000 + Math.random() * 9000)}`;
  }

  user.sellerReferralCode = code;
  await user.save();

  logger.info(`${TAG} Seller ${user._id} generated referral code ${code}`);
  res.json({ success: true, code });
}

const MAX_UPLOAD_ROWS = 2000;

export async function handleAffiliateUploadOrders(req: Request, res: Response) {
  const userId = req.userId!;

  const user = await User.findById(userId).select("email").lean();
  if (!user) {
    res.status(404).json({ success: false, error: "User not found" });
    return;
  }

  const referral = await Referral.findOne({
    $or: [{ userId }, { email: user.email?.toLowerCase().trim() }],
    status: "approved",
    isActive: true,
    isDeleted: { $ne: true },
  }).lean();

  if (!referral) {
    res.status(403).json({ success: false, error: "Active approved referral partner account required" });
    return;
  }

  // Resolve which seller this upload is for
  const requestedSellerCode = String(req.body.sellerCode || "").trim().toUpperCase();
  let sellerId: mongoose.Types.ObjectId | undefined;

  if (referral.sellers && referral.sellers.length > 0) {
    const sellerEntry = requestedSellerCode
      ? referral.sellers.find((s) => s.sellerCode === requestedSellerCode && s.isVerified && s.sellerUserId)
      : referral.sellers.find((s) => s.isVerified && s.sellerUserId);
    if (!sellerEntry?.sellerUserId) {
      res.status(403).json({ success: false, error: "Please verify your seller referral code before uploading orders." });
      return;
    }
    sellerId = sellerEntry.sellerUserId as mongoose.Types.ObjectId;
  } else if (referral.referredByUserId) {
    sellerId = referral.referredByUserId as mongoose.Types.ObjectId;
  }

  if (!sellerId) {
    res.status(403).json({ success: false, error: "No verified seller linked to your account. Add and verify a seller first." });
    return;
  }

  const rows: Record<string, unknown>[] = Array.isArray(req.body.rows) ? req.body.rows : [];
  const fileName = String(req.body.fileName || "orders.csv").trim();

  if (rows.length === 0) {
    res.status(400).json({ success: false, error: "No order rows provided" });
    return;
  }
  if (rows.length > MAX_UPLOAD_ROWS) {
    res.status(400).json({ success: false, error: `Maximum ${MAX_UPLOAD_ROWS} orders allowed per upload` });
    return;
  }

  const { randomBytes } = await import("node:crypto");
  const uploadId = `RUP-${randomBytes(10).toString("hex").toUpperCase()}`;

  const upload = await ReferralOrderUpload.create({
    uploadId,
    affiliateReferralId: referral._id,
    affiliateUserId: userId,
    sellerId,
    fileName,
    totalRows: rows.length,
    rows,
    status: "pending_review",
    isDeleted: false,
  });

  logger.info(`${TAG} Affiliate ${userId} uploaded ${rows.length} orders (uploadId=${uploadId})`);
  emitToUser(sellerId.toString(), "partner:new-upload", { uploadId: upload.uploadId });
  res.status(201).json({ success: true, uploadId: upload.uploadId, totalRows: upload.totalRows });
}

export async function handleGetMyOrderUploads(req: Request, res: Response) {
  const userId = req.userId!;
  const { sellerUserId } = req.query;

  const filter: Record<string, any> = { affiliateUserId: userId, isDeleted: false };
  if (sellerUserId && typeof sellerUserId === "string") {
    filter.sellerId = new mongoose.Types.ObjectId(sellerUserId);
  } else {
    filter.status = { $ne: "pushed" };
  }

  const uploads = await ReferralOrderUpload.find(filter)
    .select("-rows")
    .sort({ createdAt: -1 })
    .lean();

  res.json({
    success: true,
    uploads: uploads.map((u) => ({
      id: u._id.toString(),
      uploadId: u.uploadId,
      fileName: u.fileName,
      totalRows: u.totalRows,
      status: u.status,
      pushedAt: u.pushedAt,
      createdAt: u.createdAt,
    })),
  });
}

export async function handleGetMySellers(req: Request, res: Response) {
  const userId = req.userId!;
  const user = await User.findById(userId).select("email").lean();
  const referral = await Referral.findOne({
    $or: [{ userId }, { email: user?.email?.toLowerCase().trim() }],
    isDeleted: { $ne: true },
  }).select("sellers referredByCode referredByName referredByUserId").lean();

  if (!referral) {
    res.json({ success: true, sellers: [] });
    return;
  }

  // If new sellers array exists, return it
  if (referral.sellers && referral.sellers.length > 0) {
    res.json({
      success: true,
      sellers: referral.sellers.map((s) => ({
        sellerCode: s.sellerCode,
        sellerName: s.sellerName,
        isVerified: s.isVerified,
        verifiedAt: s.verifiedAt,
        sellerUserId: s.sellerUserId?.toString() ?? null,
      })),
    });
    return;
  }

  // Backward compat: return legacy single seller as unverified (has referredByUserId so it works for upload)
  if (referral.referredByCode) {
    res.json({
      success: true,
      sellers: [{
        sellerCode: referral.referredByCode,
        sellerName: referral.referredByName || "",
        isVerified: !!referral.referredByUserId,
        verifiedAt: undefined,
        sellerUserId: referral.referredByUserId?.toString() ?? null,
      }],
    });
    return;
  }

  res.json({ success: true, sellers: [] });
}

export async function handleVerifyMySeller(req: Request, res: Response) {
  const userId = req.userId!;
  const { sellerCode } = req.body;
  if (!sellerCode) {
    res.status(400).json({ success: false, error: "sellerCode is required" });
    return;
  }
  const code = String(sellerCode).trim().toUpperCase();

  const user = await User.findById(userId).select("email").lean();
  const referral = await Referral.findOne({
    $or: [{ userId }, { email: user?.email?.toLowerCase().trim() }],
    isDeleted: { $ne: true },
  });

  if (!referral) {
    res.status(404).json({ success: false, error: "Referral account not found" });
    return;
  }

  if (!referral.sellers || referral.sellers.length === 0) {
    res.status(400).json({ success: false, error: "No sellers on your account to verify" });
    return;
  }

  const seller = referral.sellers.find((s) => s.sellerCode === code);
  if (!seller) {
    res.status(404).json({ success: false, error: "This referral code is not in your seller list. Add it first." });
    return;
  }

  if (seller.isVerified) {
    res.json({ success: true, message: "Already verified" });
    return;
  }

  const sellerUser = await User.findOne({ sellerReferralCode: code, isDeleted: { $ne: true }, isActive: true }).lean();
  if (!sellerUser) {
    res.status(400).json({ success: false, error: "Invalid referral code. No active seller found with this code." });
    return;
  }

  seller.isVerified = true;
  seller.verifiedAt = new Date();
  seller.sellerUserId = sellerUser._id as mongoose.Types.ObjectId;
  await referral.save();

  logger.info(`${TAG} Affiliate ${userId} verified seller code ${code}`);
  res.json({ success: true, sellerName: sellerUser.name });
}

export async function handleLookupSellerCode(req: Request, res: Response) {
  const code = String(req.query.code ?? "").trim().toUpperCase();
  if (!code) {
    res.status(400).json({ success: false, error: "code is required" });
    return;
  }
  const sellerUser = await User.findOne({ sellerReferralCode: code, isDeleted: { $ne: true }, isActive: true })
    .select("name businessName")
    .lean();
  if (!sellerUser) {
    res.status(404).json({ success: false, error: "No active seller found with this referral code" });
    return;
  }
  res.json({ success: true, sellerName: sellerUser.name || sellerUser.businessName || code });
}

export async function handleAddMySeller(req: Request, res: Response) {
  const userId = req.userId!;
  const { sellerCode } = req.body;
  if (!sellerCode) {
    res.status(400).json({ success: false, error: "sellerCode is required" });
    return;
  }
  const code = String(sellerCode).trim().toUpperCase();

  // Look up the real seller name from DB — so stored name always matches the actual seller
  const sellerUser = await User.findOne({ sellerReferralCode: code, isDeleted: { $ne: true }, isActive: true })
    .select("name businessName")
    .lean();
  if (!sellerUser) {
    res.status(400).json({ success: false, error: "Invalid referral code. No active seller found with this code." });
    return;
  }
  const sellerName = sellerUser.name || sellerUser.businessName || code;

  const user = await User.findById(userId).select("email").lean();
  const referral = await Referral.findOne({
    $or: [{ userId }, { email: user?.email?.toLowerCase().trim() }],
    isDeleted: { $ne: true },
  });

  if (!referral) {
    res.status(404).json({ success: false, error: "Referral account not found" });
    return;
  }

  if (referral.sellers && referral.sellers.some((s) => s.sellerCode === code)) {
    res.status(400).json({ success: false, error: "This seller code is already in your list" });
    return;
  }

  if (!referral.sellers) referral.sellers = [];
  referral.sellers.push({ sellerCode: code, sellerName, isVerified: false });
  await referral.save();

  logger.info(`${TAG} Affiliate ${userId} added seller code ${code}`);
  res.json({ success: true, sellerName });
}

export async function handleDeleteMyOrderUpload(req: Request, res: Response) {
  const userId = req.userId!;
  const { uploadId } = req.params;

  const upload = await ReferralOrderUpload.findOne({
    uploadId,
    affiliateUserId: userId,
    isDeleted: false,
  });

  if (!upload) {
    res.status(404).json({ success: false, error: "Upload not found" });
    return;
  }

  if (upload.status === "pushed") {
    res.status(400).json({ success: false, error: "Cannot delete an upload that has already been pushed to orders" });
    return;
  }

  await ReferralOrderUpload.updateOne({ _id: upload._id }, { isDeleted: true });
  logger.info(`${TAG} Affiliate ${userId} deleted upload ${uploadId}`);
  res.json({ success: true });
}

export async function handleGetSellerPartnerOrders(req: Request, res: Response) {
  const sellerId = req.userId!;

  const user = await User.findById(sellerId).select("sellerReferralCode").lean();
  if (!user?.sellerReferralCode) {
    res.json({ success: true, partners: [] });
    return;
  }

  const referrals = await Referral.find({
    $or: [
      { referredByCode: user.sellerReferralCode },
      { "sellers.sellerCode": user.sellerReferralCode },
    ],
    isDeleted: { $ne: true },
  })
    .select("name email referralId _id")
    .lean();

  const referralIds = referrals.map((r) => r._id);

  const uploads = await ReferralOrderUpload.find({
    affiliateReferralId: { $in: referralIds },
    sellerId: new mongoose.Types.ObjectId(sellerId),
    isDeleted: false,
  })
    .select("-rows")
    .sort({ createdAt: -1 })
    .lean();

  const uploadsByReferral = new Map<string, typeof uploads>();
  for (const u of uploads) {
    const key = u.affiliateReferralId.toString();
    if (!uploadsByReferral.has(key)) uploadsByReferral.set(key, []);
    uploadsByReferral.get(key)!.push(u);
  }

  const partners = referrals.map((r) => ({
    id: r._id.toString(),
    referralId: r.referralId,
    name: r.name,
    email: r.email,
    uploads: (uploadsByReferral.get(r._id.toString()) ?? []).map((u) => ({
      id: u._id.toString(),
      uploadId: u.uploadId,
      fileName: u.fileName,
      totalRows: u.totalRows,
      status: u.status,
      pushedAt: u.pushedAt,
      createdAt: u.createdAt,
    })),
  }));

  res.json({ success: true, partners });
}

// ── In-memory chunk accumulation for seller direct uploads ──────────────────
interface DirectUploadSession {
  referralId: string;
  sellerId: string;
  fileName: string;
  defaultPickupAddressId: string;
  totalChunks: number;
  chunks: Map<number, Record<string, any>[]>;
  received: number;
  createdAt: number;
}
const directUploadSessions = new Map<string, DirectUploadSession>();
setInterval(() => {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [k, s] of directUploadSessions.entries()) {
    if (s.createdAt < cutoff) directUploadSessions.delete(k);
  }
}, 60_000);

export async function handleSellerDirectUploadChunk(req: Request, res: Response) {
  const sellerId = req.userId!;
  const { sessionId, referralId, chunkIndex, totalChunks, rows, fileName, defaultPickupAddressId } = req.body;

  if (
    !sessionId ||
    !referralId ||
    typeof chunkIndex !== "number" ||
    typeof totalChunks !== "number" ||
    !Array.isArray(rows)
  ) {
    res.status(400).json({ success: false, error: "Invalid chunk upload request" });
    return;
  }

  const key = `${sellerId}:${sessionId}`;

  if (!directUploadSessions.has(key)) {
    const referral = await Referral.findOne({
      referralId,
      referredByUserId: new mongoose.Types.ObjectId(sellerId),
      isDeleted: { $ne: true },
    }).lean();
    if (!referral) {
      res.status(403).json({ success: false, error: "Partner not found or not linked to your account" });
      return;
    }
    directUploadSessions.set(key, {
      referralId,
      sellerId,
      fileName: String(fileName ?? "upload.csv"),
      defaultPickupAddressId: String(defaultPickupAddressId ?? ""),
      totalChunks,
      chunks: new Map(),
      received: 0,
      createdAt: Date.now(),
    });
  }

  const session = directUploadSessions.get(key)!;

  if (session.chunks.has(chunkIndex)) {
    res.json({ success: true, done: false });
    return;
  }

  session.chunks.set(chunkIndex, rows as Record<string, any>[]);
  session.received += 1;

  if (session.received < session.totalChunks) {
    res.json({ success: true, done: false });
    return;
  }

  directUploadSessions.delete(key);

  const allRows: Record<string, any>[] = [];
  for (let i = 0; i < totalChunks; i++) {
    const chunk = session.chunks.get(i);
    if (chunk) allRows.push(...chunk);
  }

  if (allRows.length === 0) {
    res.status(400).json({ success: false, error: "No order rows in upload" });
    return;
  }

  const batch = await createBulkOrderBatch({
    userId: sellerId,
    flow: "B2C",
    fileName: session.fileName,
    rows: allRows.map((row) => {
      const mapped = mapRawCsvRow(row);
      if (!mapped.pickupAddressId && session.defaultPickupAddressId) {
        mapped.pickupAddressId = session.defaultPickupAddressId;
      }
      return mapped;
    }),
  });

  logger.info(`${TAG} Seller ${sellerId} direct-uploaded ${allRows.length} orders for referral ${referralId} → batch ${batch.batchId}`);
  res.json({ success: true, done: true, batchId: batch.batchId, totalOrders: batch.totalOrders });
}

export async function handleSellerPushOrders(req: Request, res: Response) {
  const sellerId = req.userId!;
  const { uploadId } = req.params;

  const upload = await ReferralOrderUpload.findOne({ uploadId, sellerId, isDeleted: false });
  if (!upload) {
    res.status(404).json({ success: false, error: "Upload not found or not linked to your account" });
    return;
  }

  if (upload.status === "pushed") {
    res.status(400).json({ success: false, error: "These orders have already been pushed" });
    return;
  }

  if (upload.rows.length === 0) {
    res.status(400).json({ success: false, error: "No order data found in this upload" });
    return;
  }

  upload.status = "pushed";
  upload.pushedAt = new Date();
  await upload.save();

  const rows = (upload.rows as Record<string, any>[]).map(mapRawCsvRow);

  logger.info(`${TAG} Seller ${sellerId} loading upload ${uploadId} into B2C wizard (${rows.length} rows)`);
  res.json({ success: true, rows, fileName: upload.fileName });
}
