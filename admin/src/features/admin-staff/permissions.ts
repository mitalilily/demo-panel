/**
 * Mirror of `server/src/config/permissions.ts`. Keep in sync.
 *
 * The admin frontend uses this for:
 *  - Rendering grouped permission toggles on the staff create/edit page
 *  - Showing friendly labels in the activity timeline ("approved KYC" not "kyc.approve")
 *  - `useCan(permission)` checks that disable buttons across the app
 */

export interface PermissionDef {
  key: string;
  group: PermissionGroup;
  label: string;
  description: string;
  sensitive?: boolean;
}

export type PermissionGroup =
  | "Orders"
  | "Wallet"
  | "KYC"
  | "Bank Accounts"
  | "COD Remittance"
  | "Credit Billing"
  | "Weight Reconciliation"
  | "Invoices"
  | "Support Tickets"
  | "Sellers"
  | "Custom Pricing"
  | "Reports"
  | "Finance"
  | "Dashboard"
  | "Reconciliation";

export const PERMISSIONS = {
  TRANSPORT_SETTLE: "transport.settle",
  FRANCHISE_VIEW: "franchise.view",
  FRANCHISE_MANAGE: "franchise.manage",
  FRANCHISE_SETTLE: "franchise.settle",
  OPERATION_MANAGE: "operation.manage",
  ORDER_BOOK: "order.book",
  WEBHOOK_MANAGE: "webhook.manage",
  INTERNATIONAL_MANAGE: "international.manage",
  ORDER_UPDATE_STATUS: "order.update_status",
  ORDER_CANCEL: "order.cancel",
  ORDER_MANAGE_NDR: "order.manage_ndr",
  ORDER_MANAGE_RTO: "order.manage_rto",

  WALLET_VIEW: "wallet.view",
  WALLET_VIEW_TRANSACTIONS: "wallet.view_transactions",
  WALLET_ADJUST: "wallet.adjust",

  KYC_VIEW: "kyc.view",
  KYC_VIEW_DOCUMENTS: "kyc.view_documents",
  KYC_APPROVE: "kyc.approve",
  KYC_REJECT: "kyc.reject",

  BANK_ACCOUNT_VIEW: "bankaccount.view",
  BANK_ACCOUNT_APPROVE: "bankaccount.approve",
  BANK_ACCOUNT_REJECT: "bankaccount.reject",

  COD_REMITTANCE_VIEW: "codremittance.view",
  COD_REMITTANCE_CREDIT_MANUALLY: "codremittance.credit_manually",
  COD_REMITTANCE_CONFIRM_SETTLEMENT: "codremittance.confirm_settlement",
  COD_REMITTANCE_SETTLE_BANK: "codremittance.settle_bank",
  COD_REMITTANCE_UPDATE_NOTES: "codremittance.update_notes",
  COD_REMITTANCE_EXPORT: "codremittance.export",

  CREDIT_BILLING_VIEW: "creditbilling.view",
  CREDIT_BILLING_MANAGE: "creditbilling.manage",
  CREDIT_BILLING_SETTLE: "creditbilling.settle",

  WEIGHT_DISCREPANCY_MANAGE: "weightdiscrepancy.manage",

  INVOICE_VIEW: "invoice.view",
  INVOICE_DOWNLOAD: "invoice.download",
  INVOICE_GENERATE: "invoice.generate",
  INVOICE_VOID: "invoice.void",

  SUPPORT_TICKET_REPLY: "supportticket.reply",
  SUPPORT_TICKET_UPDATE_STATUS: "supportticket.update_status",

  SELLER_TOGGLE_ACTIVE: "seller.toggle_active",
  SELLER_UPDATE_PLAN: "seller.update_plan",
  SELLER_MANAGE_TEAM_MEMBERS: "seller.manage_team_members",
  SELLER_RESET_PASSWORD: "seller.reset_password",
  SELLER_MANAGE_COURIERS: "seller.manage_couriers",

  SELLER_PRICING_VIEW: "sellerpricing.view",
  SELLER_PRICING_CREATE: "sellerpricing.create",
  SELLER_PRICING_UPDATE: "sellerpricing.update",
  SELLER_PRICING_TOGGLE: "sellerpricing.toggle",
  SELLER_PRICING_DELETE: "sellerpricing.delete",

  REPORT_GENERATE: "report.generate",
  REPORT_PREVIEW: "report.preview",

  DASHBOARD_VIEW_FINANCIALS: "dashboard.view_financials",

  // Finance
  EXPENSE_VIEW: "expense.view",
  EXPENSE_MANAGE: "expense.manage",
  EXPENSE_APPROVE: "expense.approve",

  // Courier reconciliation
  COURIER_AR_MANAGE: "courierary.manage",

  // Courier billing
  COURIER_BILLING_MANAGE: "courierbilling.manage",
  SALES_PURCHASE_VIEW: "salespurchase.view",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const PERMISSION_CATALOGUE: PermissionDef[] = [
  { key: PERMISSIONS.TRANSPORT_SETTLE, group: "Finance", label: "Record transport payments", description: "Record confirmed payments for international and full truck load bookings.", sensitive: true },
  { key: PERMISSIONS.FRANCHISE_VIEW, group: "Sellers", label: "View franchise network", description: "View franchise applications, territories and commission statements across the network.", sensitive: true },
  { key: PERMISSIONS.FRANCHISE_MANAGE, group: "Sellers", label: "Manage franchises", description: "Approve franchise onboarding, agreements, territories and commission rules.", sensitive: true },
  { key: PERMISSIONS.FRANCHISE_SETTLE, group: "Finance", label: "Settle franchise commission", description: "Verify franchise bank details, approve statements and record confirmed payments.", sensitive: true },
  { key: PERMISSIONS.OPERATION_MANAGE, group: "Orders", label: "Manage operations", description: "Manage recipients, warehouses, pickup requests and enquiries." },
  { key: PERMISSIONS.ORDER_BOOK, group: "Orders", label: "Book seller shipments", description: "Save drafts, check seller rates and book shipments from seller wallets.", sensitive: true },
  { key: PERMISSIONS.WEBHOOK_MANAGE, group: "Orders", label: "Manage webhook delivery", description: "Pause endpoints and redeliver failed events.", sensitive: true },
  { key: PERMISSIONS.INTERNATIONAL_MANAGE, group: "KYC", label: "Manage international accounts", description: "Review international profiles, assign carriers and maintain seller rates.", sensitive: true },
  // Orders
  { key: PERMISSIONS.ORDER_UPDATE_STATUS, group: "Orders", label: "Update order status", description: "Manually change an order's status — cannot be undone.", sensitive: true },
  { key: PERMISSIONS.ORDER_CANCEL, group: "Orders", label: "Cancel orders", description: "Cancel a placed order on behalf of the seller.", sensitive: true },
  { key: PERMISSIONS.ORDER_MANAGE_NDR, group: "Orders", label: "Handle failed deliveries (NDR)", description: "Take action on non-delivery events — re-attempt, RTO, etc.", sensitive: true },
  { key: PERMISSIONS.ORDER_MANAGE_RTO, group: "Orders", label: "Handle returns (RTO)", description: "Update the return-to-origin phase manually.", sensitive: true },

  // Wallet
  { key: PERMISSIONS.WALLET_VIEW, group: "Wallet", label: "View wallet balance", description: "See the seller's current prepaid balance.", sensitive: true },
  { key: PERMISSIONS.WALLET_VIEW_TRANSACTIONS, group: "Wallet", label: "View wallet history", description: "See full transaction ledger (credits and debits).", sensitive: true },
  { key: PERMISSIONS.WALLET_ADJUST, group: "Wallet", label: "Add or deduct money", description: "Manually credit or debit the seller's wallet — direct financial impact.", sensitive: true },

  // KYC
  { key: PERMISSIONS.KYC_VIEW, group: "KYC", label: "View KYC status", description: "See document submission status and progress.", sensitive: true },
  { key: PERMISSIONS.KYC_VIEW_DOCUMENTS, group: "KYC", label: "View / download KYC documents", description: "Open ID scans, business proofs, and other PII documents.", sensitive: true },
  { key: PERMISSIONS.KYC_APPROVE, group: "KYC", label: "Approve KYC", description: "Approve documents — irreversible, unblocks the seller.", sensitive: true },
  { key: PERMISSIONS.KYC_REJECT, group: "KYC", label: "Reject KYC", description: "Reject submitted documents with a reason.", sensitive: true },

  // Bank accounts
  { key: PERMISSIONS.BANK_ACCOUNT_VIEW, group: "Bank Accounts", label: "View bank account details", description: "Exposes account numbers, IFSC, UPI handles.", sensitive: true },
  { key: PERMISSIONS.BANK_ACCOUNT_APPROVE, group: "Bank Accounts", label: "Approve bank accounts", description: "Enable a bank account to receive payouts.", sensitive: true },
  { key: PERMISSIONS.BANK_ACCOUNT_REJECT, group: "Bank Accounts", label: "Reject bank accounts", description: "Reject a submitted bank account with a reason.", sensitive: true },

  // COD remittance
  { key: PERMISSIONS.COD_REMITTANCE_VIEW, group: "COD Remittance", label: "View COD remittances", description: "See pending and credited COD collections." },
  { key: PERMISSIONS.COD_REMITTANCE_CREDIT_MANUALLY, group: "COD Remittance", label: "Credit COD manually", description: "Manually mark a remittance as credited to the seller's wallet.", sensitive: true },
  { key: PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT, group: "COD Remittance", label: "Confirm batch COD settlement", description: "Process a CSV batch settlement — affects multiple sellers at once.", sensitive: true },
  { key: PERMISSIONS.COD_REMITTANCE_SETTLE_BANK, group: "COD Remittance", label: "Mark COD as settled with bank", description: "Record COD paid to the seller by direct bank transfer — final, wallet is not credited.", sensitive: true },
  { key: PERMISSIONS.COD_REMITTANCE_UPDATE_NOTES, group: "COD Remittance", label: "Update remittance notes", description: "Edit the notes attached to a remittance entry." },
  { key: PERMISSIONS.COD_REMITTANCE_EXPORT, group: "COD Remittance", label: "Export remittance CSV", description: "Download remittance data as a CSV file." },

  // Credit billing
  { key: PERMISSIONS.CREDIT_BILLING_VIEW, group: "Credit Billing", label: "View prepaid credit billing", description: "See seller credit limits, statements, and settlement history.", sensitive: true },
  { key: PERMISSIONS.CREDIT_BILLING_MANAGE, group: "Credit Billing", label: "Manage credit limits and statements", description: "Set global or seller credit limits and generate credit statements.", sensitive: true },
  { key: PERMISSIONS.CREDIT_BILLING_SETTLE, group: "Credit Billing", label: "Settle credit statements", description: "Apply COD, Razorpay, or manual settlements to prepaid credit dues.", sensitive: true },

  // Weight reconciliation
  { key: PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE, group: "Weight Reconciliation", label: "Manage weight discrepancies", description: "Add and resolve shipment weight discrepancy records.", sensitive: true },

  // Invoices
  { key: PERMISSIONS.INVOICE_VIEW, group: "Invoices", label: "View invoices", description: "See invoice list and order breakdowns." },
  { key: PERMISSIONS.INVOICE_DOWNLOAD, group: "Invoices", label: "Download invoices", description: "Download invoice PDF or CSV files." },
  { key: PERMISSIONS.INVOICE_GENERATE, group: "Invoices", label: "Generate invoices", description: "Manually create an invoice for a seller." },
  { key: PERMISSIONS.INVOICE_VOID, group: "Invoices", label: "Void invoices", description: "Cancel an issued invoice — irreversible.", sensitive: true },

  // Support tickets
  { key: PERMISSIONS.SUPPORT_TICKET_REPLY, group: "Support Tickets", label: "Reply to tickets", description: "Send messages back to the seller on a ticket." },
  { key: PERMISSIONS.SUPPORT_TICKET_UPDATE_STATUS, group: "Support Tickets", label: "Change ticket status", description: "Update priority, status (open/resolved/closed)." },

  // Sellers
  { key: PERMISSIONS.SELLER_TOGGLE_ACTIVE, group: "Sellers", label: "Activate / deactivate sellers", description: "Block or unblock the seller from all operations.", sensitive: true },
  { key: PERMISSIONS.SELLER_UPDATE_PLAN, group: "Sellers", label: "Change pricing plan", description: "Move a seller between plans and change their COD settlement cycle." },
  { key: PERMISSIONS.SELLER_MANAGE_TEAM_MEMBERS, group: "Sellers", label: "Manage seller team members", description: "Add or remove sub-accounts for a seller." },
  { key: PERMISSIONS.SELLER_RESET_PASSWORD, group: "Sellers", label: "Reset seller password", description: "Force a new password — account takeover risk.", sensitive: true },
  { key: PERMISSIONS.SELLER_MANAGE_COURIERS, group: "Sellers", label: "Switch seller couriers on / off", description: "Stop or allow a courier for one seller's rate quotes and bookings." },

  // Custom pricing
  { key: PERMISSIONS.SELLER_PRICING_VIEW, group: "Custom Pricing", label: "View custom rates", description: "Open a seller's Plan & Pricing settings and see their custom courier rates." },
  { key: PERMISSIONS.SELLER_PRICING_CREATE, group: "Custom Pricing", label: "Add custom rates", description: "Add rates for a courier the seller has no custom rate for yet. CSV upload also needs Edit.", sensitive: true },
  { key: PERMISSIONS.SELLER_PRICING_UPDATE, group: "Custom Pricing", label: "Edit custom rates", description: "Change the rates of a courier the seller already has custom rates for.", sensitive: true },
  { key: PERMISSIONS.SELLER_PRICING_TOGGLE, group: "Custom Pricing", label: "Enable / disable couriers", description: "Turn a courier on or off for the seller without changing its rates.", sensitive: true },
  { key: PERMISSIONS.SELLER_PRICING_DELETE, group: "Custom Pricing", label: "Delete custom rates", description: "Remove a courier's custom rates for the seller.", sensitive: true },

  // Reports
  { key: PERMISSIONS.REPORT_GENERATE, group: "Reports", label: "Generate reports", description: "Build and download CSV reports across orders." },
  { key: PERMISSIONS.REPORT_PREVIEW, group: "Reports", label: "Preview report counts", description: "See matching row counts before downloading." },

  // Dashboard
  { key: PERMISSIONS.DASHBOARD_VIEW_FINANCIALS, group: "Dashboard", label: "View financial KPIs on dashboard", description: "Show revenue, COD, wallet totals on the dashboard. Without this, only operational stats are visible.", sensitive: true },

  // Finance
  { key: PERMISSIONS.EXPENSE_VIEW, group: "Finance", label: "View expenses", description: "See company expenses and expense categories.", sensitive: true },
  { key: PERMISSIONS.EXPENSE_MANAGE, group: "Finance", label: "Manage expenses", description: "Add, edit and delete expenses and expense categories.", sensitive: true },
  { key: PERMISSIONS.EXPENSE_APPROVE, group: "Finance", label: "Approve expenses", description: "Approve, reject and reopen expenses. Approved expenses are posted to the books.", sensitive: true },

  // Courier reconciliation
  { key: PERMISSIONS.COURIER_AR_MANAGE, group: "Reconciliation", label: "Manage Courier A/R", description: "Upload and review courier COD remittance statements.", sensitive: true },
  { key: PERMISSIONS.COURIER_BILLING_MANAGE, group: "Reconciliation", label: "Manage Courier Billing", description: "Record courier invoices, approve them for payment and log payments made.", sensitive: true },
  { key: PERMISSIONS.SALES_PURCHASE_VIEW, group: "Finance", label: "View sales & purchases", description: "See the sales and purchase registers, GST summary and download CA exports.", sensitive: true },
];

export const PERMISSION_GROUP_ORDER: PermissionGroup[] = [
  "Orders",
  "Sellers",
  "Custom Pricing",
  "Wallet",
  "Invoices",
  "COD Remittance",
  "Credit Billing",
  "Finance",
  "Weight Reconciliation",
  "Reconciliation",
  "KYC",
  "Bank Accounts",
  "Support Tickets",
  "Reports",
  "Dashboard",
];

const PERMISSION_BY_KEY = new Map(PERMISSION_CATALOGUE.map((p) => [p.key, p]));

export function getPermissionDef(key: string): PermissionDef | undefined {
  return PERMISSION_BY_KEY.get(key);
}

export function permissionsByGroup(): Record<PermissionGroup, PermissionDef[]> {
  const out = {} as Record<PermissionGroup, PermissionDef[]>;
  for (const g of PERMISSION_GROUP_ORDER) out[g] = [];
  for (const p of PERMISSION_CATALOGUE) out[p.group].push(p);
  return out;
}
