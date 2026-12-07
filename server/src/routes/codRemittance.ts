import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAdminAuth, requireAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import {
  handleGetMyStats,
  handleGetMyRemittances,
  handleExportMyRemittances,
  handleExportMySettlements,
  handleExportSingleRemittance,
  handleListPayoutCycles as handleListSellerPayoutCycles,
  handleGetPayoutPreference,
} from "../controllers/codRemittance.controller.js";
import {
  handleGetStats,
  handleListRemittances,
  handleGetUserRemittances,
  handleCreditRemittance,
  handleSettleRemittanceWithBank,
  handleUpdateNotes,
  handlePreviewSettlementCsv,
  handleConfirmSettlement,
  handleExportRemittances,
  handleExportSettlementsTable,
  handleGetCsvTemplate,
  handleAutoCredit,
  handleListPayoutCycles,
  handleSavePayoutCycle,
  handleUserWisePendingSettlements,
  handleSettlePendingForUser,
  handleSettlePendingForUsers,
  handleGetCourierLedger,
} from "../controllers/adminCodRemittance.controller.js";
import {
  listRemittancesValidation,
  remittanceIdValidation,
  userIdParamValidation,
  creditRemittanceValidation,
  settleBankValidation,
  updateNotesValidation,
  previewCsvValidation,
  confirmSettlementValidation,
  payoutCycleValidation,
  payoutCycleIdValidation,
  settleUserPendingValidation,
  settleUsersPendingValidation,
  autoCreditValidation,
} from "../validators/codRemittance.validator.js";

// ── Seller routes ──

export const customerCodRemittanceRouter = Router();
customerCodRemittanceRouter.use(requireAuth);

customerCodRemittanceRouter.get("/stats", asyncHandler(handleGetMyStats));
customerCodRemittanceRouter.get("/payout-cycles", asyncHandler(handleListSellerPayoutCycles));
customerCodRemittanceRouter.get("/payout-preference", asyncHandler(handleGetPayoutPreference));
customerCodRemittanceRouter.get("/remittances", listRemittancesValidation, validate, asyncHandler(handleGetMyRemittances));
customerCodRemittanceRouter.get("/remittances/export", asyncHandler(handleExportMyRemittances));
customerCodRemittanceRouter.get("/remittances/export-settlements", asyncHandler(handleExportMySettlements));
customerCodRemittanceRouter.get("/remittances/:id/export", remittanceIdValidation, validate, asyncHandler(handleExportSingleRemittance));

// ── Admin routes ──

export const adminCodRemittanceRouter = Router();
adminCodRemittanceRouter.use(requireAdminAuth);
adminCodRemittanceRouter.use(attachAdminScope);

adminCodRemittanceRouter.get("/stats", asyncHandler(handleGetStats));
adminCodRemittanceRouter.get("/courier-ledger", asyncHandler(handleGetCourierLedger));
adminCodRemittanceRouter.get("/payout-cycles", asyncHandler(handleListPayoutCycles));
adminCodRemittanceRouter.post("/payout-cycles", payoutCycleValidation, validate, asyncHandler(handleSavePayoutCycle));
adminCodRemittanceRouter.put("/payout-cycles/:id", [...payoutCycleIdValidation, ...payoutCycleValidation], validate, asyncHandler(handleSavePayoutCycle));
adminCodRemittanceRouter.get("/user-wise-pending", asyncHandler(handleUserWisePendingSettlements));
adminCodRemittanceRouter.post("/users/bulk-settle-pending", settleUsersPendingValidation, validate, asyncHandler(handleSettlePendingForUsers));
adminCodRemittanceRouter.post("/users/:userId/settle-pending", settleUserPendingValidation, validate, asyncHandler(handleSettlePendingForUser));
adminCodRemittanceRouter.get("/remittances", listRemittancesValidation, validate, asyncHandler(handleListRemittances));
adminCodRemittanceRouter.get("/remittances/export", asyncHandler(handleExportRemittances));
adminCodRemittanceRouter.get("/remittances/export-table", listRemittancesValidation, validate, asyncHandler(handleExportSettlementsTable));
adminCodRemittanceRouter.get("/users/:userId/remittances", [...userIdParamValidation, ...listRemittancesValidation], validate, asyncHandler(handleGetUserRemittances));
adminCodRemittanceRouter.post("/remittances/:id/credit", creditRemittanceValidation, validate, asyncHandler(handleCreditRemittance));
adminCodRemittanceRouter.post("/remittances/:id/settle-bank", settleBankValidation, validate, asyncHandler(handleSettleRemittanceWithBank));
adminCodRemittanceRouter.patch("/remittances/:id/notes", updateNotesValidation, validate, asyncHandler(handleUpdateNotes));
adminCodRemittanceRouter.post("/remittances/auto-credit", autoCreditValidation, validate, asyncHandler(handleAutoCredit));
adminCodRemittanceRouter.post("/preview-settlement-csv", previewCsvValidation, validate, asyncHandler(handlePreviewSettlementCsv));
adminCodRemittanceRouter.post("/confirm-settlement", confirmSettlementValidation, validate, asyncHandler(handleConfirmSettlement));
adminCodRemittanceRouter.get("/csv-template", asyncHandler(handleGetCsvTemplate));
