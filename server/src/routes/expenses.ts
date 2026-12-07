import { Router } from "express";
import multer from "multer";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import {
  handleListExpenseCategories,
  handleCreateExpenseCategory,
  handleUpdateExpenseCategory,
  handleDeleteExpenseCategory,
  handleListCostCenters,
  handleCreateCostCenter,
  handleUpdateCostCenter,
  handleDeleteCostCenter,
  handleGetExpenseOverview,
  handleCheckDuplicateExpense,
  handleListExpenses,
  handleGetExpense,
  handleCreateExpense,
  handleUpdateExpense,
  handleDeleteExpense,
  handleGetExpenseAttachment,
  handleGetExpenseDocument,
  handleAddExpensePayment,
  handleRemoveExpensePayment,
  handleReconcileExpensePayment,
  handleExpenseWorkflow,
  handleGetGstSummary,
  handleListGstBills,
  handleSetItcVerified,
  handleGetExpenseReport,
  handleExportExpenseReport,
  handleExportExpenseRegister,
  handleGetExpenseExceptions,
  handleListExpenseAudit,
  handleGetExpenseHistory,
} from "../controllers/expense.controller.js";
import { MAX_UPLOAD_SIZE, KYC_ALLOWED_MIMES } from "../config/constants.js";
import {
  idValidation,
  createExpenseCategoryValidation,
  updateExpenseCategoryValidation,
  createCostCenterValidation,
  updateCostCenterValidation,
  listExpensesValidation,
  overviewValidation,
  overviewRangeValidation,
  duplicateCheckValidation,
  createExpenseValidation,
  updateExpenseValidation,
  addPaymentValidation,
  paymentParamValidation,
  reconcilePaymentValidation,
  documentParamValidation,
  workflowValidation,
  gstBillsValidation,
  itcVerifyValidation,
  reportValidation,
  exceptionsValidation,
  auditValidation,
} from "../validators/expense.validator.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_SIZE },
  fileFilter: (_req, file, cb) => {
    if ((KYC_ALLOWED_MIMES as readonly string[]).includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only image (JPEG, PNG, WebP) and PDF files are allowed"));
    }
  },
});

/** One bill plus up to 5 supporting documents per save. */
const expenseFiles = upload.fields([
  { name: "attachment", maxCount: 1 },
  { name: "documents", maxCount: 5 },
]);

// ── Admin expense routes ──

const router = Router();
router.use(requireAdminAuth);
router.use(attachAdminScope);

// Categories (literal paths before /:id)
router.get("/categories", asyncHandler(handleListExpenseCategories));
router.post("/categories", createExpenseCategoryValidation, validate, asyncHandler(handleCreateExpenseCategory));
router.put("/categories/:id", updateExpenseCategoryValidation, validate, asyncHandler(handleUpdateExpenseCategory));
router.delete("/categories/:id", idValidation, validate, asyncHandler(handleDeleteExpenseCategory));

// Cost centers
router.get("/cost-centers", asyncHandler(handleListCostCenters));
router.post("/cost-centers", createCostCenterValidation, validate, asyncHandler(handleCreateCostCenter));
router.put("/cost-centers/:id", updateCostCenterValidation, validate, asyncHandler(handleUpdateCostCenter));
router.delete("/cost-centers/:id", idValidation, validate, asyncHandler(handleDeleteCostCenter));

// Dashboard and checks
router.get("/overview", overviewRangeValidation, validate, asyncHandler(handleGetExpenseOverview));
router.get("/check-duplicate", duplicateCheckValidation, validate, asyncHandler(handleCheckDuplicateExpense));
router.get("/gst-summary", overviewValidation, validate, asyncHandler(handleGetGstSummary));
router.get("/gst-bills", gstBillsValidation, validate, asyncHandler(handleListGstBills));
router.get("/reports", reportValidation, validate, asyncHandler(handleGetExpenseReport));
router.get("/reports/export", reportValidation, validate, asyncHandler(handleExportExpenseReport));
router.get("/reports/export-register", reportValidation, validate, asyncHandler(handleExportExpenseRegister));
router.get("/exceptions", exceptionsValidation, validate, asyncHandler(handleGetExpenseExceptions));
router.get("/audit", auditValidation, validate, asyncHandler(handleListExpenseAudit));

// Expenses
router.get("/", listExpensesValidation, validate, asyncHandler(handleListExpenses));
router.post("/", expenseFiles, createExpenseValidation, validate, asyncHandler(handleCreateExpense));
router.get("/:id", idValidation, validate, asyncHandler(handleGetExpense));
router.put("/:id", expenseFiles, updateExpenseValidation, validate, asyncHandler(handleUpdateExpense));
router.delete("/:id", idValidation, validate, asyncHandler(handleDeleteExpense));
router.get("/:id/attachment", idValidation, validate, asyncHandler(handleGetExpenseAttachment));
router.get("/:id/documents/:documentId", documentParamValidation, validate, asyncHandler(handleGetExpenseDocument));
router.post("/:id/workflow", workflowValidation, validate, asyncHandler(handleExpenseWorkflow));
router.patch("/:id/itc-verify", itcVerifyValidation, validate, asyncHandler(handleSetItcVerified));
router.get("/:id/history", idValidation, validate, asyncHandler(handleGetExpenseHistory));

// Payments
router.post("/:id/payments", addPaymentValidation, validate, asyncHandler(handleAddExpensePayment));
router.patch("/:id/payments/:paymentId", reconcilePaymentValidation, validate, asyncHandler(handleReconcileExpensePayment));
router.delete("/:id/payments/:paymentId", paymentParamValidation, validate, asyncHandler(handleRemoveExpensePayment));

export default router;
