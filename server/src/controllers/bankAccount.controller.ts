import type { Request, Response } from "express";
import { BankAccount, BankAccountStatus, PaymentMethodType } from "../models/BankAccount.js";
import { uploadDocument } from "../services/storage.js";
import { MIME_TO_EXT } from "../config/constants.js";
import logger from "../config/logger.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS } from "../config/permissions.js";

const TAG = "[BankAccountController]";

// ── User-facing handlers ──

/**
 * GET /bank-accounts — List all bank accounts / UPI for the current user.
 */
export async function handleListBankAccounts(req: Request, res: Response) {
  const accounts = await BankAccount.find({ userId: req.userId! })
    .sort({ isPrimary: -1, createdAt: -1 })
    .lean();
  res.json({ success: true, accounts });
}

/**
 * POST /bank-accounts — Add a new bank account (status = pending).
 * Expects multipart form with optional "cancelledCheque" file field.
 */
export async function handleAddBankAccount(req: Request, res: Response) {
  const {
    type,
    accountHolderName,
    accountNumber,
    ifscCode,
    bankName,
    branchName,
    accountType,
    upiId,
  } = req.body;

  const methodType = type === "upi" ? PaymentMethodType.UPI : PaymentMethodType.BANK_ACCOUNT;

  // Validate based on type
  if (methodType === PaymentMethodType.BANK_ACCOUNT) {
    if (!accountNumber || !ifscCode || !bankName) {
      res.status(400).json({
        success: false,
        error: "Account number, IFSC code, and bank name are required",
      });
      return;
    }

    // Cancelled cheque is mandatory for bank accounts
    if (!req.file) {
      res.status(400).json({
        success: false,
        error: "Cancelled cheque upload is mandatory",
      });
      return;
    }

    // Check for duplicate account number
    const existing = await BankAccount.findOne({
      userId: req.userId!,
      accountNumber,
    });
    if (existing) {
      res.status(400).json({
        success: false,
        error: "This account number is already added",
      });
      return;
    }
  } else {
    if (!upiId) {
      res.status(400).json({
        success: false,
        error: "UPI ID is required",
      });
      return;
    }

    // Check for duplicate UPI ID
    const existing = await BankAccount.findOne({
      userId: req.userId!,
      upiId: upiId.toLowerCase(),
    });
    if (existing) {
      res.status(400).json({
        success: false,
        error: "This UPI ID is already added",
      });
      return;
    }
  }

  // If this is the user's first account, make it primary
  const count = await BankAccount.countDocuments({ userId: req.userId! });

  // Upload cancelled cheque if provided
  let cancelledCheque: { url: string; mime: string } | undefined;
  if (req.file) {
    const ext = MIME_TO_EXT[req.file.mimetype] || "bin";
    const storageKey = `bank-accounts/${req.userId!}/cheque-${Date.now()}.${ext}`;
    await uploadDocument(storageKey, req.file.buffer, req.file.mimetype);
    cancelledCheque = { url: storageKey, mime: req.file.mimetype };
  }

  const account = await BankAccount.create({
    userId: req.userId!,
    type: methodType,
    accountHolderName,
    ...(methodType === PaymentMethodType.BANK_ACCOUNT
      ? {
          accountNumber,
          ifscCode: ifscCode.toUpperCase(),
          bankName,
          branchName: branchName || undefined,
          accountType: accountType || "current",
          cancelledCheque,
        }
      : {
          upiId: upiId.toLowerCase(),
          upiVerified: true,
        }),
    isPrimary: count === 0,
    status: BankAccountStatus.PENDING,
  });

  logger.info(`${TAG} ${methodType} added — userId=${req.userId} accountId=${account._id}`);
  res.status(201).json({ success: true, account });
}

/**
 * DELETE /bank-accounts/:id — Delete a bank account.
 */
export async function handleDeleteBankAccount(req: Request, res: Response) {
  const account = await BankAccount.findOne({
    _id: req.params.id,
    userId: req.userId!,
  });

  if (!account) {
    res.status(404).json({ success: false, error: "Bank account not found" });
    return;
  }

  if (account.status === BankAccountStatus.APPROVED && account.isPrimary) {
    res.status(400).json({
      success: false,
      error: "Cannot delete the primary approved bank account",
    });
    return;
  }

  await BankAccount.deleteOne({ _id: account._id });
  logger.info(`${TAG} Bank account deleted — userId=${req.userId} accountId=${account._id}`);
  res.json({ success: true, message: "Bank account deleted" });
}

/**
 * PATCH /bank-accounts/:id/set-primary — Set a bank account as primary.
 */
export async function handleSetPrimary(req: Request, res: Response) {
  const account = await BankAccount.findOne({
    _id: req.params.id,
    userId: req.userId!,
  });

  if (!account) {
    res.status(404).json({ success: false, error: "Bank account not found" });
    return;
  }

  // Unset all other primaries
  await BankAccount.updateMany(
    { userId: req.userId!, _id: { $ne: account._id } },
    { $set: { isPrimary: false } },
  );

  account.isPrimary = true;
  await account.save();

  logger.info(`${TAG} Primary bank account set — userId=${req.userId} accountId=${account._id}`);
  res.json({ success: true, account });
}

// ── Admin handlers ──

/**
 * GET /admin/bank-accounts/user/:userId — List a user's bank accounts.
 */
export async function handleAdminListBankAccounts(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.BANK_ACCOUNT_VIEW);
  req.adminScope!.assertCanAccessSeller(req.params.userId);
  const accounts = await BankAccount.find({ userId: req.params.userId })
    .sort({ createdAt: -1 })
    .lean();
  res.json({ success: true, accounts });
}

/**
 * POST /admin/bank-accounts/:id/approve — Approve a bank account.
 */
export async function handleAdminApproveBankAccount(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.BANK_ACCOUNT_APPROVE);
  const account = await BankAccount.findById(req.params.id);
  if (!account) {
    res.status(404).json({ success: false, error: "Bank account not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(account.userId.toString());

  account.status = BankAccountStatus.APPROVED;
  account.rejectionReason = undefined;
  await account.save();

  recordAudit(req, {
    action: PERMISSIONS.BANK_ACCOUNT_APPROVE,
    targetType: "BankAccount",
    targetId: account._id,
    sellerId: account.userId,
    metadata: { type: account.type },
  });
  logger.info(`${TAG} Bank account approved — accountId=${account._id} userId=${account.userId}`);
  res.json({ success: true, account });
}

/**
 * POST /admin/bank-accounts/:id/reject — Reject a bank account.
 */
export async function handleAdminRejectBankAccount(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.BANK_ACCOUNT_REJECT);
  const account = await BankAccount.findById(req.params.id);
  if (!account) {
    res.status(404).json({ success: false, error: "Bank account not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(account.userId.toString());

  account.status = BankAccountStatus.REJECTED;
  account.rejectionReason = req.body.rejectionReason || "Rejected by admin";
  await account.save();

  recordAudit(req, {
    action: PERMISSIONS.BANK_ACCOUNT_REJECT,
    targetType: "BankAccount",
    targetId: account._id,
    sellerId: account.userId,
    metadata: { reason: account.rejectionReason },
  });
  logger.info(`${TAG} Bank account rejected — accountId=${account._id} userId=${account.userId}`);
  res.json({ success: true, account });
}
