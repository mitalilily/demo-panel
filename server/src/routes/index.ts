import { Router } from "express";
import adminPortalRouter from "./adminPortal.js";
import adminOperationsRouter from "./adminOperations.js";
import adminConfigurationRouter from "./adminConfiguration.js";
import adminBookingRouter from "./adminBooking.js";
import adminExtendedOperationsRouter from "./adminExtendedOperations.js";
import adminWebhookMonitorRouter from "./adminWebhookMonitor.js";
import ratesRouter from "./rates.js";
import authRouter from "./auth.js";
import serviceProvidersRouter from "./serviceProviders.js";
import couriersRouter from "./couriers.js";
import usersRouter from "./users.js";
import locationsRouter from "./locations.js";
import b2cZonesRouter from "./b2cZones.js";
import b2cPricingRouter from "./b2cPricing.js";
import sellerPricingRouter from "./sellerPricing.js";
import adminAuthRouter from "./adminAuth.js";
import adminOrdersRouter from "./adminOrders.js";
import manualServiceabilityRouter from "./manualServiceability.js";
import plansRouter from "./plans.js";
import pickupAddressesRouter from "./pickupAddresses.js";
import ordersRouter from "./orders.js";
import webhooksRouter from "./webhooks.js";
import { adminWalletRouter, customerWalletRouter } from "./wallets.js";
import labelSettingsRouter from "./labelSettings.js";
import kycRouter from "./kyc.js";
import adminKycRouter from "./adminKyc.js";
import courierWebhooksRouter from "./courierWebhooks.js";
import { customerCodRemittanceRouter, adminCodRemittanceRouter } from "./codRemittance.js";
import { customerInvoiceRouter, adminInvoiceRouter } from "./billingInvoice.js";
import profileRouter from "./profile.js";
import { customerBankAccountRouter, adminBankAccountRouter } from "./bankAccounts.js";
import dashboardRouter from "./dashboard.js";
import adminDashboardRouter from "./adminDashboard.js";
import b2bAdminRouter from "./b2bAdmin.js";
import reportsRouter from "./reports.js";
import adminReportsRouter from "./adminReports.js";
import { publicBlogsRouter, adminBlogsRouter } from "./blogs.js";
import teamMembersRouter from "./teamMembers.js";
import notificationsRouter from "./notifications.js";
import { sellerSupportRouter, adminSupportRouter } from "./supportTickets.js";
import adminNotificationsRouter from "./adminNotifications.js";
import adminStaffRouter from "./adminStaff.js";
import adminRolePresetsRouter from "./adminRolePresets.js";
import adminAuditLogsRouter from "./adminAuditLogs.js";
import weightDiscrepanciesRouter from "./weightDiscrepancies.js";
import adminWeightDiscrepanciesRouter from "./adminWeightDiscrepancies.js";
import { adminCreditBillingRouter, customerCreditBillingRouter } from "./creditBilling.js";
import gstRouter from "./gst.js";
import shadowfaxRouter from "./shadowfax.js";
import courierPriorityRouter from "./courierPriority.js";
import shopifyRouter from "./shopify.js";
import shopifyAppRouter from "./shopifyApp.js";
import demopanelWebhooksRouter from "./demo-panelWebhooks.js";
import nimbuspostRouter from "./nimbuspost.js";
import expensesRouter from "./expenses.js";
import salesPurchaseRouter from "./salesPurchase.js";
import courierArRouter from "./courierAr.js";
import sellerPnlRouter from "./sellerPnl.js";
import sellerPerformanceRouter from "./sellerPerformance.js";
import trackingOrderRouter from "./trackingOrder.js";
import courierCostsRouter from "./courierCosts.js";
import courierBillingRouter from "./courierBilling.js";
import whatsappRouter from "./whatsapp.js";
import referralsRouter from "./referrals.js";
import adminReferralsRouter from "./adminReferrals.js";

import { franchiseRouter, adminFranchiseRouter } from "./franchise.js";
import { sellerTransportRouter, adminTransportRouter } from "./transportBookings.js";

const router = Router();
router.use("/franchise", franchiseRouter);
router.use("/transport-bookings", sellerTransportRouter);
router.use("/admin/franchises", adminFranchiseRouter);
router.use("/admin/transport-bookings", adminTransportRouter);

router.get("/", (_req, res) => {
  res.json({
    ok: true,
    service: "demopanel-api",
    health: "/health",
  });
});

// ── Public Routes ──
router.get("/health", (_req, res) => {
  res.json({ ok: true, service: "demopanel-api" });
});

// ── Public Tracking Route (no auth — checks AWB/orderId in MongoDB & returns status only) ──
router.use("/tracking-order", trackingOrderRouter);

// ── Courier Webhook Receivers (no auth — couriers POST directly) ──
router.use("/courier-webhooks", courierWebhooksRouter);

router.use("/rates", ratesRouter);
router.use("/auth", authRouter);
router.use("/gst", gstRouter);

// ── Public Blogs (no auth — marketing site reads these) ──
router.use("/blogs", publicBlogsRouter);

// ── Public Referral / Affiliate Application (no auth) ──
router.use("/referrals", referralsRouter);

// ── Customer Routes (authenticated) ──
router.use("/dashboard", dashboardRouter);
router.use("/pickup-addresses", pickupAddressesRouter);
router.use("/orders", ordersRouter);
router.use("/webhooks", webhooksRouter);
router.use("/wallet", customerWalletRouter);
router.use("/label-settings", labelSettingsRouter);
router.use("/kyc", kycRouter);
router.use("/profile", profileRouter);
router.use("/bank-accounts", customerBankAccountRouter);
router.use("/team-members", teamMembersRouter);
router.use("/notifications", notificationsRouter);
router.use("/support-tickets", sellerSupportRouter);
router.use("/weight-discrepancies", weightDiscrepanciesRouter);
router.use("/credit-billing", customerCreditBillingRouter);
router.use("/courier-priority", courierPriorityRouter);
router.use("/channels/shopify", shopifyRouter);
router.use("/v1/channels/shopify", shopifyRouter);
router.use("/v1/shopify-app", shopifyAppRouter);
router.use("/shopify-app", shopifyAppRouter);
router.use("/webhooks/demopanel", demopanelWebhooksRouter);
router.use("/whatsapp", whatsappRouter);

// ── Admin Routes ──
router.use("/admin/auth", adminAuthRouter);
router.use("/admin/portal", adminPortalRouter);
router.use("/admin", adminOperationsRouter);
router.use("/admin", adminConfigurationRouter);
router.use("/admin", adminBookingRouter);
router.use("/admin", adminExtendedOperationsRouter);
router.use("/admin/webhooks", adminWebhookMonitorRouter);
router.use("/admin/dashboard", adminDashboardRouter);
router.use("/admin/service-providers", serviceProvidersRouter);
router.use("/admin/couriers", couriersRouter);
router.use("/admin/users", usersRouter);
router.use("/admin/locations", locationsRouter);
router.use("/admin/b2c-zones", b2cZonesRouter);
router.use("/admin/b2c-pricing", b2cPricingRouter);
router.use("/admin/seller-pricing", sellerPricingRouter);
router.use("/admin/orders", adminOrdersRouter);
router.use("/admin/manual-serviceability", manualServiceabilityRouter);
router.use("/admin/plans", plansRouter);
router.use("/admin/wallets", adminWalletRouter);
router.use("/admin", adminKycRouter);
router.use("/admin/cod-remittance", adminCodRemittanceRouter);
router.use("/admin/billing-invoices", adminInvoiceRouter);
router.use("/admin/bank-accounts", adminBankAccountRouter);
router.use("/admin/b2b", b2bAdminRouter);
router.use("/admin/reports", adminReportsRouter);
router.use("/admin/blogs", adminBlogsRouter);
router.use("/admin/support-tickets", adminSupportRouter);
router.use("/admin/notifications", adminNotificationsRouter);
router.use("/admin/staff", adminStaffRouter);
router.use("/admin/role-presets", adminRolePresetsRouter);
router.use("/admin/audit-logs", adminAuditLogsRouter);
router.use("/admin/weight-discrepancies", adminWeightDiscrepanciesRouter);
router.use("/admin/credit-billing", adminCreditBillingRouter);
router.use("/admin/expenses", expensesRouter);
router.use("/admin/sales-purchases", salesPurchaseRouter);
router.use("/admin/courier-ar", courierArRouter);
router.use("/admin/seller-pnl", sellerPnlRouter);
router.use("/admin/seller-performance", sellerPerformanceRouter);
router.use("/admin/courier-costs", courierCostsRouter);
router.use("/admin/courier-billing", courierBillingRouter);
router.use("/admin/shadowfax", shadowfaxRouter);
router.use("/admin/nimbuspost", nimbuspostRouter);
router.use("/admin/referrals", adminReferralsRouter);

// ── Customer COD & Billing Routes ──
router.use("/cod-remittance", customerCodRemittanceRouter);
router.use("/billing-invoices", customerInvoiceRouter);
router.use("/reports", reportsRouter);

export default router;
