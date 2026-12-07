import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAdminAuth, requireAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { validate } from "../middleware/validate.js";
import {
  handleCodCreditSettlement,
  handleCreateCreditRazorpayOrder,
  handleExportAdminCreditStatements,
  handleExportMyCreditStatements,
  handleGenerateCreditStatement,
  handleGetMyCreditSummary,
  handleGetSellerCreditSetting,
  handleListAdminCreditStatements,
  handleListAssignedCreditSummaries,
  handleListCreditSettlements,
  handleListMyCreditStatements,
  handleManualCreditSettlement,
  handleUpdateSellerCreditSetting,
  handleVerifyCreditRazorpay,
  handleGetCreditBillingStats,
  handleGetAdvanceSellerRegister,
  handleCreateBankAdvance,
  handleListBankAdvances,
  handleGetMyBankAdvances,
  handleRecoverBankAdvance,
} from "../controllers/creditBilling.controller.js";
import {
  codSettlementValidation,
  creditSettingValidation,
  generateStatementValidation,
  listStatementsValidation,
  manualSettlementValidation,
  razorpayOrderValidation,
  razorpayVerifyValidation,
  sellerParamValidation,
  statementParamValidation,
} from "../validators/creditBilling.validator.js";

export const customerCreditBillingRouter = Router();
customerCreditBillingRouter.use(requireAuth);
customerCreditBillingRouter.get("/summary", asyncHandler(handleGetMyCreditSummary));
customerCreditBillingRouter.get("/statements", listStatementsValidation, validate, asyncHandler(handleListMyCreditStatements));
customerCreditBillingRouter.get("/statements/export", asyncHandler(handleExportMyCreditStatements));
customerCreditBillingRouter.get("/statements/:id/settlements", statementParamValidation, validate, asyncHandler(handleListCreditSettlements));
customerCreditBillingRouter.post("/statements/:id/razorpay/create-order", razorpayOrderValidation, validate, asyncHandler(handleCreateCreditRazorpayOrder));
customerCreditBillingRouter.post("/statements/:id/razorpay/verify", razorpayVerifyValidation, validate, asyncHandler(handleVerifyCreditRazorpay));
customerCreditBillingRouter.get("/bank-advances", asyncHandler(handleGetMyBankAdvances));

export const adminCreditBillingRouter = Router();
adminCreditBillingRouter.use(requireAdminAuth);
adminCreditBillingRouter.use(attachAdminScope);
adminCreditBillingRouter.get("/stats", asyncHandler(handleGetCreditBillingStats));
adminCreditBillingRouter.get("/advance-register", asyncHandler(handleGetAdvanceSellerRegister));
adminCreditBillingRouter.get("/bank-advances", asyncHandler(handleListBankAdvances));
adminCreditBillingRouter.post("/bank-advances", asyncHandler(handleCreateBankAdvance));
adminCreditBillingRouter.post("/bank-advances/:id/recover", asyncHandler(handleRecoverBankAdvance));
adminCreditBillingRouter.get("/assigned-summaries", asyncHandler(handleListAssignedCreditSummaries));
adminCreditBillingRouter.get("/users/:userId/settings", sellerParamValidation, validate, asyncHandler(handleGetSellerCreditSetting));
adminCreditBillingRouter.put("/users/:userId/settings", [...sellerParamValidation, ...creditSettingValidation], validate, asyncHandler(handleUpdateSellerCreditSetting));
adminCreditBillingRouter.get("/statements", listStatementsValidation, validate, asyncHandler(handleListAdminCreditStatements));
adminCreditBillingRouter.get("/statements/export", asyncHandler(handleExportAdminCreditStatements));
adminCreditBillingRouter.post("/statements/generate", generateStatementValidation, validate, asyncHandler(handleGenerateCreditStatement));
adminCreditBillingRouter.get("/statements/:id/settlements", statementParamValidation, validate, asyncHandler(handleListCreditSettlements));
adminCreditBillingRouter.post("/statements/:id/settle/manual", manualSettlementValidation, validate, asyncHandler(handleManualCreditSettlement));
adminCreditBillingRouter.post("/statements/:id/settle/cod", codSettlementValidation, validate, asyncHandler(handleCodCreditSettlement));
adminCreditBillingRouter.post("/statements/:id/razorpay/create-order", razorpayOrderValidation, validate, asyncHandler(handleCreateCreditRazorpayOrder));
