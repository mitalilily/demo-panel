import type { Request, Response } from "express";
import {
  KycDocument,
  KycStatus,
  DocumentStatus,
  BusinessStructure,
  getRequiredDocuments,
  getOptionalDocuments,
  DOCUMENT_KEYS,
  type DocumentKey,
  type CompanyType,
} from "../models/KycDocument.js";
import { uploadDocument, downloadDocument } from "../services/storage.js";
import { MIME_TO_EXT } from "../config/constants.js";
import logger from "../config/logger.js";
import { notifyAsync, notifyAdmins } from "../services/notificationService.js";
import { User } from "../models/User.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS } from "../config/permissions.js";
import { isGstVerificationConfigured } from "../config/gst.js";
import { verifyActiveGst } from "../services/gstVerification.js";

const TAG = "[KycController]";

// ── Helpers ──

function buildKycStorageKey(userId: string, docKey: string, ext: string) {
  return `kyc/${userId}/${docKey}.${ext}`;
}

/**
 * Streams a stored KYC document.
 *
 * A storage failure and a document that was never uploaded are different
 * problems: credentials that no longer sign correctly used to come back as a
 * plain 404 "Document not found", which reads as "the file is gone" and leaves
 * nothing in the log to say otherwise. Only a genuinely absent object is a 404.
 */
async function serveStoredDocument(
  res: Response,
  storageKey: string,
  filename: string,
): Promise<void> {
  try {
    const { buffer, contentType } = await downloadDocument(storageKey);
    res.set({
      "Content-Type": contentType,
      "Content-Disposition": `inline; filename="${filename}"`,
      "Content-Length": String(buffer.length),
    });
    res.send(buffer);
  } catch (err) {
    const { name, $metadata } = err as {
      name?: string;
      $metadata?: { httpStatusCode?: number };
    };
    const httpStatus = $metadata?.httpStatusCode;
    const isMissing = name === "NoSuchKey" || name === "NotFound" || httpStatus === 404;

    logger.error(
      `${TAG} Document fetch failed — key=${storageKey} error=${name ?? "unknown"} status=${httpStatus ?? "n/a"}`,
    );

    if (isMissing) {
      res.status(404).json({ success: false, error: "Document not found" });
      return;
    }
    res.status(502).json({
      success: false,
      error: "Document storage is unavailable. Please try again later.",
    });
  }
}

// ── User-facing handlers ──

/**
 * GET /kyc — Fetch the current user's KYC status and details.
 * Auto-creates a KYC record if none exists.
 */
export async function handleGetKyc(req: Request, res: Response) {
  const [existingKyc, user] = await Promise.all([
    KycDocument.findOne({ userId: req.userId! }).lean(),
    User.findById(req.userId!).select("merchantId").lean(),
  ]);
  let kyc = existingKyc;

  if (!kyc) {
    kyc = await KycDocument.create({ userId: req.userId! });
    kyc = kyc.toObject();
  }

  res.json({ success: true, kyc: { ...kyc, merchantId: user?.merchantId ?? null } });
}

/**
 * POST /kyc — Submit or update KYC details.
 * Sets status to "pending" if all required documents are uploaded.
 */
export async function handleSubmitKyc(req: Request, res: Response) {
  const { businessStructure, companyType, gstin, cin, panNumber } = req.body;

  let kyc = await KycDocument.findOne({ userId: req.userId! });
  if (!kyc) {
    kyc = new KycDocument({ userId: req.userId! });
  }

  // Don't allow re-submission if already verified
  if (kyc.status === KycStatus.VERIFIED) {
    res.status(400).json({ success: false, error: "KYC is already verified" });
    return;
  }

  kyc.businessStructure = businessStructure;
  kyc.companyType = businessStructure === BusinessStructure.COMPANY ? companyType : undefined;
  if (gstin) kyc.gstin = String(gstin).trim().toUpperCase();
  if (cin) kyc.cin = cin;
  if (panNumber) kyc.panNumber = panNumber;

  if (gstin) {
    if (isGstVerificationConfigured()) {
      try {
        const { result: gstResult, verification } = await verifyActiveGst(gstin);
        kyc.gstVerificationStatus = "verified";
        kyc.gstVerifiedAt = new Date(verification.verifiedAt);
        kyc.gstVerificationMessage = verification.tradeName || verification.legalName || "GSTIN verified";
        kyc.gstVerificationData = gstResult as Record<string, unknown>;
      } catch (error) {
        kyc.gstVerificationStatus = "failed";
        kyc.gstVerifiedAt = undefined;
        kyc.gstVerificationMessage = error instanceof Error ? error.message : "GST verification failed";
        kyc.gstVerificationData = undefined;
        await kyc.save();
        throw error;
      }
    } else {
      kyc.gstVerificationStatus = "skipped";
      kyc.gstVerificationMessage = "GST verification skipped because APPYFLOW_KEY_SECRET is not configured.";
    }
  } else {
    kyc.gstin = undefined;
    kyc.gstVerificationStatus = "skipped";
    kyc.gstVerifiedAt = undefined;
    kyc.gstVerificationMessage = "GSTIN was not provided.";
    kyc.gstVerificationData = undefined;
  }

  // Check if all required documents are uploaded
  const requiredDocs = getRequiredDocuments(businessStructure, companyType);
  const allUploaded = requiredDocs.every(
    (key) => kyc![key]?.url && kyc![key]?.status !== DocumentStatus.NOT_UPLOADED,
  );

  if (!allUploaded) {
    res.status(400).json({
      success: false,
      error: "All required documents must be uploaded before submitting",
      missingDocuments: requiredDocs.filter(
        (key) => !kyc![key]?.url || kyc![key]?.status === DocumentStatus.NOT_UPLOADED,
      ),
    });
    return;
  }

  // Reset any rejected documents back to pending on re-submission
  const optionalDocs = getOptionalDocuments(businessStructure, companyType).filter(
    (key) => kyc![key]?.url,
  );
  for (const key of [...requiredDocs, ...optionalDocs]) {
    if (kyc[key]?.status === DocumentStatus.REJECTED) {
      kyc[key].status = DocumentStatus.PENDING;
      kyc[key].rejectionReason = undefined;
    }
  }

  kyc.status = KycStatus.PENDING;
  await kyc.save();

  // Notify admins that KYC is ready for review.
  (async () => {
    const seller = await User.findById(req.userId!).select("name firstName email").lean();
    notifyAdmins("admin.kyc_submitted", {
      userId: req.userId!,
      userName: seller?.name ?? seller?.firstName ?? "A seller",
      userEmail: seller?.email ?? "",
    });
  })().catch(() => {});

  logger.info(`${TAG} KYC submitted — userId=${req.userId} structure=${businessStructure}`);
  res.json({ success: true, kyc });
}

/**
 * POST /kyc/upload — Upload a single KYC document.
 * Expects multipart: file field "document" + body field "documentKey".
 *
 * A document can be replaced at any point, including after the KYC has been
 * verified: the new file has not been looked at by anyone, so it lands as
 * "pending" and a verified KYC goes back into the admin review queue until it
 * is approved again.
 */
export async function handleUploadDocument(req: Request, res: Response) {
  const file = req.file;
  if (!file) {
    res.status(400).json({ success: false, error: "No file uploaded" });
    return;
  }

  const documentKey = req.body.documentKey as DocumentKey;
  if (!DOCUMENT_KEYS.includes(documentKey)) {
    res.status(400).json({ success: false, error: "Invalid document key" });
    return;
  }

  let kyc = await KycDocument.findOne({ userId: req.userId! });
  if (!kyc) {
    kyc = new KycDocument({ userId: req.userId! });
  }

  const ext = MIME_TO_EXT[file.mimetype] || "bin";
  const storageKey = buildKycStorageKey(req.userId!, documentKey, ext);

  await uploadDocument(storageKey, file.buffer, file.mimetype);

  kyc[documentKey] = {
    url: storageKey,
    status: DocumentStatus.PENDING,
    mime: file.mimetype,
    rejectionReason: undefined,
  };

  // A seller still filling in the wizard stays "not_started" until they submit,
  // and a rejected KYC waits for the explicit re-submit. Only an already
  // verified record needs moving — it is no longer fully reviewed.
  const returnedToReview = kyc.status === KycStatus.VERIFIED;
  if (returnedToReview) {
    kyc.status = KycStatus.VERIFICATION_IN_PROGRESS;
  }

  await kyc.save();

  if (returnedToReview) {
    // The admins approved this seller already — tell them it needs another look.
    (async () => {
      const seller = await User.findById(req.userId!).select("name firstName email").lean();
      notifyAdmins("admin.kyc_submitted", {
        userId: req.userId!,
        userName: seller?.name ?? seller?.firstName ?? "A seller",
        userEmail: seller?.email ?? "",
      });
    })().catch(() => {});
  }

  logger.info(
    `${TAG} Document uploaded — userId=${req.userId} key=${documentKey}` +
      (returnedToReview ? " (verified KYC returned to review)" : ""),
  );
  res.json({ success: true, kyc });
}

/**
 * PUT /kyc/pan — Seller adds or corrects their PAN number at any point.
 *
 * Same rule as replacing a document: the new value has not been checked by
 * anyone, so a verified KYC goes back into the admin review queue.
 */
export async function handleUpdatePanNumber(req: Request, res: Response) {
  let kyc = await KycDocument.findOne({ userId: req.userId! });
  if (!kyc) {
    kyc = new KycDocument({ userId: req.userId! });
  }

  const panNumber = req.body.panNumber as string;
  if (kyc.panNumber === panNumber) {
    res.json({ success: true, kyc });
    return;
  }

  kyc.panNumber = panNumber;
  const returnedToReview = kyc.status === KycStatus.VERIFIED;
  if (returnedToReview) {
    kyc.status = KycStatus.VERIFICATION_IN_PROGRESS;
  }
  await kyc.save();

  if (returnedToReview) {
    (async () => {
      const seller = await User.findById(req.userId!).select("name firstName email").lean();
      notifyAdmins("admin.kyc_submitted", {
        userId: req.userId!,
        userName: seller?.name ?? seller?.firstName ?? "A seller",
        userEmail: seller?.email ?? "",
      });
    })().catch(() => {});
  }

  logger.info(
    `${TAG} PAN number updated by seller — userId=${req.userId}` +
      (returnedToReview ? " (verified KYC returned to review)" : ""),
  );
  res.json({ success: true, kyc });
}

/**
 * PUT /kyc/gstin — Seller adds or updates their GSTIN at any point after submission.
 *
 * Runs GST verification when configured. A verified KYC goes back into the
 * admin review queue until it is approved again.
 */
export async function handleUpdateGstin(req: Request, res: Response) {
  let kyc = await KycDocument.findOne({ userId: req.userId! });
  if (!kyc) {
    kyc = new KycDocument({ userId: req.userId! });
  }

  const gstin = String(req.body.gstin).trim().toUpperCase();

  if (isGstVerificationConfigured()) {
    try {
      const { result: gstResult, verification } = await verifyActiveGst(gstin);
      kyc.gstin = gstin;
      kyc.gstVerificationStatus = "verified";
      kyc.gstVerifiedAt = new Date(verification.verifiedAt);
      kyc.gstVerificationMessage = verification.tradeName || verification.legalName || "GSTIN verified";
      kyc.gstVerificationData = gstResult as Record<string, unknown>;
    } catch (error) {
      kyc.gstVerificationStatus = "failed";
      kyc.gstVerifiedAt = undefined;
      kyc.gstVerificationMessage = error instanceof Error ? error.message : "GST verification failed";
      kyc.gstVerificationData = undefined;
      await kyc.save();
      throw error;
    }
  } else {
    kyc.gstin = gstin;
    kyc.gstVerificationStatus = "skipped";
    kyc.gstVerificationMessage = "GST verification skipped because APPYFLOW_KEY_SECRET is not configured.";
  }

  const returnedToReview = kyc.status === KycStatus.VERIFIED;
  if (returnedToReview) {
    kyc.status = KycStatus.VERIFICATION_IN_PROGRESS;
  }
  await kyc.save();

  if (returnedToReview) {
    (async () => {
      const seller = await User.findById(req.userId!).select("name firstName email").lean();
      notifyAdmins("admin.kyc_submitted", {
        userId: req.userId!,
        userName: seller?.name ?? seller?.firstName ?? "A seller",
        userEmail: seller?.email ?? "",
      });
    })().catch(() => {});
  }

  logger.info(
    `${TAG} GSTIN updated by seller — userId=${req.userId}` +
      (returnedToReview ? " (verified KYC returned to review)" : ""),
  );
  res.json({ success: true, kyc });
}

/**
 * GET /kyc/document/:key/:filename — Proxy-serve a KYC document from S3.
 */
export async function handleServeDocument(req: Request, res: Response) {
  const { key, filename } = req.params;
  const storageKey = `kyc/${req.userId!}/${key}.${filename.split(".").pop()}`;
  await serveStoredDocument(res, storageKey, filename);
}

// ── Admin handlers ──

/**
 * GET /admin/kyc/users/:userId — View a user's KYC details.
 */
export async function handleAdminGetKyc(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.KYC_VIEW);
  req.adminScope!.assertCanAccessSeller(req.params.userId);
  const kyc = await KycDocument.findOne({ userId: req.params.userId }).lean();
  if (!kyc) {
    res.status(404).json({ success: false, error: "KYC record not found" });
    return;
  }
  const user = await User.findById(req.params.userId).select("merchantId").lean();
  res.json({ success: true, kyc: { ...kyc, merchantId: user?.merchantId ?? null } });
}

/**
 * POST /admin/kyc/:id/approve — Approve the entire KYC.
 * Sets all uploaded document statuses to "approved".
 */
export async function handleApproveKyc(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.KYC_APPROVE);
  const kyc = await KycDocument.findById(req.params.id);
  if (!kyc) {
    res.status(404).json({ success: false, error: "KYC record not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(kyc.userId.toString());

  // Approve all uploaded documents
  for (const key of DOCUMENT_KEYS) {
    if (kyc[key]?.url) {
      kyc[key].status = DocumentStatus.APPROVED;
      kyc[key].rejectionReason = undefined;
    }
  }

  kyc.status = KycStatus.VERIFIED;
  await kyc.save();

  notifyAsync({ userId: kyc.userId.toString(), event: "kyc.approved" });

  recordAudit(req, {
    action: PERMISSIONS.KYC_APPROVE,
    targetType: "Kyc",
    targetId: kyc._id,
    sellerId: kyc.userId,
    metadata: { event: "approve-all" },
  });
  logger.info(`${TAG} KYC approved — kycId=${kyc._id} userId=${kyc.userId}`);
  res.json({ success: true, kyc });
}

/**
 * PUT /admin/kyc/:id/pan — Set or correct the seller's PAN number.
 * Works on verified KYC too, since sellers can no longer edit it themselves by then.
 */
export async function handleSetPanNumber(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.KYC_APPROVE);
  const kyc = await KycDocument.findById(req.params.id);
  if (!kyc) {
    res.status(404).json({ success: false, error: "KYC record not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(kyc.userId.toString());

  const previous = kyc.panNumber;
  kyc.panNumber = req.body.panNumber;
  await kyc.save();

  recordAudit(req, {
    action: PERMISSIONS.KYC_APPROVE,
    targetType: "Kyc",
    targetId: kyc._id,
    sellerId: kyc.userId,
    metadata: { event: "set-pan-number", previous, panNumber: kyc.panNumber },
  });
  logger.info(`${TAG} PAN number updated — kycId=${kyc._id} userId=${kyc.userId}`);
  res.json({ success: true, kyc });
}

/**
 * PUT /admin/kyc/:id/gstin — Set or update the seller's GSTIN.
 * Runs GST verification if configured. Does not change KYC status.
 */
export async function handleSetGstin(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.KYC_APPROVE);
  const kyc = await KycDocument.findById(req.params.id);
  if (!kyc) {
    res.status(404).json({ success: false, error: "KYC record not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(kyc.userId.toString());

  const gstin = String(req.body.gstin).trim().toUpperCase();
  const previous = kyc.gstin;

  if (isGstVerificationConfigured()) {
    try {
      const { result: gstResult, verification } = await verifyActiveGst(gstin);
      kyc.gstin = gstin;
      kyc.gstVerificationStatus = "verified";
      kyc.gstVerifiedAt = new Date(verification.verifiedAt);
      kyc.gstVerificationMessage = verification.tradeName || verification.legalName || "GSTIN verified";
      kyc.gstVerificationData = gstResult as Record<string, unknown>;
    } catch (error) {
      kyc.gstVerificationStatus = "failed";
      kyc.gstVerifiedAt = undefined;
      kyc.gstVerificationMessage = error instanceof Error ? error.message : "GST verification failed";
      kyc.gstVerificationData = undefined;
      await kyc.save();
      throw error;
    }
  } else {
    kyc.gstin = gstin;
    kyc.gstVerificationStatus = "skipped";
    kyc.gstVerificationMessage = "GST verification skipped because APPYFLOW_KEY_SECRET is not configured.";
  }

  await kyc.save();

  recordAudit(req, {
    action: PERMISSIONS.KYC_APPROVE,
    targetType: "Kyc",
    targetId: kyc._id,
    sellerId: kyc.userId,
    metadata: { event: "set-gstin", previous, gstin: kyc.gstin },
  });
  logger.info(`${TAG} GSTIN updated by admin — kycId=${kyc._id} userId=${kyc.userId}`);
  res.json({ success: true, kyc });
}

/**
 * POST /admin/kyc/:id/reject — Reject the entire KYC.
 */
export async function handleRejectKyc(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.KYC_REJECT);
  const kyc = await KycDocument.findById(req.params.id);
  if (!kyc) {
    res.status(404).json({ success: false, error: "KYC record not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(kyc.userId.toString());

  kyc.status = KycStatus.REJECTED;
  await kyc.save();

  notifyAsync({
    userId: kyc.userId.toString(),
    event: "kyc.rejected",
    data: { reason: req.body.rejectionReason ?? "Please review and resubmit" },
  });

  recordAudit(req, {
    action: PERMISSIONS.KYC_REJECT,
    targetType: "Kyc",
    targetId: kyc._id,
    sellerId: kyc.userId,
    metadata: { event: "reject-all", reason: req.body.rejectionReason },
  });
  logger.info(`${TAG} KYC rejected — kycId=${kyc._id} userId=${kyc.userId} reason=${req.body.rejectionReason}`);
  res.json({ success: true, kyc });
}

/**
 * POST /admin/kyc/:id/document/:key/approve — Approve a single document.
 * If all required docs are now approved, auto-approves the entire KYC.
 */
export async function handleApproveDocument(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.KYC_APPROVE);
  const { id, key } = req.params;
  const docKey = key as DocumentKey;

  const kyc = await KycDocument.findById(id);
  if (!kyc) {
    res.status(404).json({ success: false, error: "KYC record not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(kyc.userId.toString());

  if (!kyc[docKey]?.url) {
    res.status(400).json({ success: false, error: "Document has not been uploaded" });
    return;
  }

  kyc[docKey].status = DocumentStatus.APPROVED;
  kyc[docKey].rejectionReason = undefined;

  // Check if all required docs are now approved
  if (kyc.businessStructure) {
    const requiredDocs = getRequiredDocuments(
      kyc.businessStructure,
      kyc.companyType as CompanyType | undefined,
    );
    const allApproved = requiredDocs.every(
      (k) => kyc[k]?.status === DocumentStatus.APPROVED,
    );
    if (allApproved) {
      kyc.status = KycStatus.VERIFIED;
    } else {
      kyc.status = KycStatus.VERIFICATION_IN_PROGRESS;
    }
  }

  await kyc.save();
  if (kyc.status === KycStatus.VERIFIED) {
    notifyAsync({ userId: kyc.userId.toString(), event: "kyc.approved" });
  }
  recordAudit(req, {
    action: PERMISSIONS.KYC_APPROVE,
    targetType: "Kyc",
    targetId: kyc._id,
    sellerId: kyc.userId,
    metadata: { event: "approve-document", documentKey: docKey, kycStatus: kyc.status },
  });
  logger.info(`${TAG} Document approved — kycId=${id} key=${docKey}`);
  res.json({ success: true, kyc });
}

/**
 * POST /admin/kyc/:id/document/:key/reject — Reject a single document.
 */
export async function handleRejectDocument(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.KYC_REJECT);
  const { id, key } = req.params;
  const docKey = key as DocumentKey;

  const kyc = await KycDocument.findById(id);
  if (!kyc) {
    res.status(404).json({ success: false, error: "KYC record not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(kyc.userId.toString());

  if (!kyc[docKey]?.url) {
    res.status(400).json({ success: false, error: "Document has not been uploaded" });
    return;
  }

  kyc[docKey].status = DocumentStatus.REJECTED;
  kyc[docKey].rejectionReason = req.body.rejectionReason;
  kyc.status = KycStatus.REJECTED;

  await kyc.save();
  notifyAsync({
    userId: kyc.userId.toString(),
    event: "kyc.rejected",
    data: { reason: req.body.rejectionReason ?? "Please review and resubmit" },
  });
  recordAudit(req, {
    action: PERMISSIONS.KYC_REJECT,
    targetType: "Kyc",
    targetId: kyc._id,
    sellerId: kyc.userId,
    metadata: { event: "reject-document", documentKey: docKey, reason: req.body.rejectionReason },
  });
  logger.info(`${TAG} Document rejected — kycId=${id} key=${docKey} reason=${req.body.rejectionReason}`);
  res.json({ success: true, kyc });
}

/**
 * GET /admin/kyc/document/:userId/:key/:filename — Admin proxy-serve a KYC document.
 */
export async function handleAdminServeDocument(req: Request, res: Response) {
  const { userId, key, filename } = req.params;
  req.adminScope!.requirePermission(PERMISSIONS.KYC_VIEW_DOCUMENTS);
  req.adminScope!.assertCanAccessSeller(userId);
  const storageKey = `kyc/${userId}/${key}.${filename.split(".").pop()}`;
  await serveStoredDocument(res, storageKey, filename);
}
