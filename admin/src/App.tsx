import { lazy, Suspense } from "react";
import { Routes, Route, useSearchParams } from "react-router-dom";
import AdminLayout from "@/components/layout/AdminLayout";
import { PermissionRoute, ProtectedRoute, SuperadminRoute } from "@/components/auth/ProtectedRoute";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
const FranchisePage = lazy(() => import("@/features/franchise/FranchisePage"));
const TransportPage = lazy(() => import("@/features/franchise/TransportPage"));
const LoginPage = lazy(() => import("@/features/auth/LoginPage"));
const ForgotPasswordPage = lazy(() => import("@/features/auth/ForgotPasswordPage"));
const DashboardPage = lazy(() => import("@/features/dashboard/ReferenceDashboard"));
const OrdersPage = lazy(() => import("@/features/orders"));
const OrderDetailPage = lazy(() => import("@/features/orders/components/OrderDetailPage"));
const ServiceProvidersPage = lazy(() => import("@/features/service-providers"));
const CouriersPage = lazy(() => import("@/features/couriers"));
const UsersPage = lazy(() => import("@/features/users"));
const UserDetailPage = lazy(() => import("@/features/users/components/UserDetailPage"));
const ReferralsPage = lazy(() => import("@/features/referrals"));
const ReferralDetailPage = lazy(() => import("@/features/referrals/components/ReferralDetailPage"));
const ServiceabilityPage = lazy(() => import("@/features/serviceability"));
const B2cPricingPage = lazy(() => import("@/features/b2c-pricing"));
const B2bPricingPage = lazy(() => import("@/features/b2b-pricing"));
const ManualServiceabilityPage = lazy(() => import("@/features/manual-serviceability"));
const PlansPage = lazy(() => import("@/features/plans"));
const WalletsPage = lazy(() => import("@/features/wallets"));
const NdrPage = lazy(() => import("@/features/ndr"));
const RtoPage = lazy(() => import("@/features/rto"));
const CodRemittancePage = lazy(() => import("@/features/cod-remittance"));
const SellerCodPage = lazy(() => import("@/features/seller-cod"));
const CodOverviewPage = lazy(() => import("@/features/seller-cod/pages/CodOverviewPage"));
const SellerCodLedgerPage = lazy(() => import("@/features/seller-cod/pages/SellerCodLedgerPage"));
const CourierCodReceiptsPage = lazy(() => import("@/features/seller-cod/pages/CourierCodReceiptsPage"));
const SellerAdvancesDashboardPage = lazy(() => import("@/features/seller-cod/pages/SellerAdvancesDashboardPage"));
const CourierAccountLedgerPage = lazy(() => import("@/features/courier-receipts"));
const CourierInvoicePage = lazy(() => import("@/features/courier-receipts/pages/CourierInvoicePage"));
const CourierArPage = lazy(() => import("@/features/courier-ar"));
const BatchDetailPage = lazy(() => import("@/features/courier-ar/components/BatchDetailPage"));
const CourierBillingPage = lazy(() => import("@/features/courier-billing"));
const CourierInvoiceDetailPage = lazy(() => import("@/features/courier-billing/pages/CourierInvoiceDetailPage"));
const BillingInvoicesPage = lazy(() => import("@/features/billing-invoices"));
const CreditBillingPage = lazy(() => import("@/features/credit-billing"));
const ExpensesPage = lazy(() => import("@/features/expenses"));
const ExpenseRegisterPage = lazy(() => import("@/features/expenses/pages/RegisterPage"));
const ExpenseFormPage = lazy(() => import("@/features/expenses/pages/ExpenseFormPage"));
const ExpenseSettingsPage = lazy(() => import("@/features/expenses/pages/SettingsPage"));
const ExpenseGstPage = lazy(() => import("@/features/expenses/pages/GstPage"));
const ExpenseReportsPage = lazy(() => import("@/features/expenses/pages/ReportsPage"));
const ExpenseExceptionsPage = lazy(() => import("@/features/expenses/pages/ExceptionsPage"));
const ExpenseAuditPage = lazy(() => import("@/features/expenses/pages/AuditPage"));
const SalesPurchasesPage = lazy(() => import("@/features/sales-purchases"));
const SalesRegisterPage = lazy(() => import("@/features/sales-purchases/pages/SalesRegisterPage"));
const PurchaseRegisterPage = lazy(() => import("@/features/sales-purchases/pages/PurchaseRegisterPage"));
const SalesGstReportPage = lazy(() => import("@/features/sales-purchases/pages/GstReportPage"));
const CaExportPage = lazy(() => import("@/features/sales-purchases/pages/CaExportPage"));
const CourierNotesPage = lazy(() => import("./features/sales-purchases/pages/NotesPage"));
const SellerPnlPage = lazy(() => import("@/features/seller-pnl"));
const SellerPerformancePage = lazy(() => import("@/features/seller-performance"));
const SellerPerformanceDetailPage = lazy(() => import("@/features/seller-performance/pages/SellerPerformanceDetailPage"));
const FinanceDashboardPage = lazy(() => import("@/features/finance-dashboard"));
const CourierCostsPage = lazy(() => import("@/features/courier-costs"));
const WeightReconciliationPage = lazy(() => import("@/features/weight-reconciliation"));
const RateCalculatorPage = lazy(() => import("@/features/rate-calculator"));
const OrderTrackingPage = lazy(() => import("@/features/order-tracking"));
const ReportsPage = lazy(() => import("@/features/reports"));
const OperationalReportsPage = lazy(() => import("@/features/operations/OperationalReportsPage"));
const BlogsListPage = lazy(() => import("@/features/blogs").then(m => ({ default: m.BlogsListPage })));
const BlogEditorPage = lazy(() => import("@/features/blogs").then(m => ({ default: m.BlogEditorPage })));
const SupportTicketsPage = lazy(() => import("@/features/support-tickets"));
const SupportTicketDetailPage = lazy(() => import("@/features/support-tickets/components/SupportTicketDetailPage"));
const NotificationSettingsPage = lazy(() => import("@/features/notification-settings"));
const NotificationsInboxPage = lazy(() => import("@/features/notifications"));
const TeamMembersPage = lazy(() => import("@/features/admin-staff"));
const CreateTeamMemberPage = lazy(() => import("@/features/admin-staff/CreatePage"));
const TeamMemberDetailPage = lazy(() => import("@/features/admin-staff/DetailPage"));
const ActivityLogPage = lazy(() => import("@/features/activity-log"));
const AccountSettingsPage = lazy(() => import("@/features/account"));
const BillingPage = lazy(() => import("@/features/operations/BillingPage"));
const OperationsPage = lazy(() => import("@/features/operations/OperationsPage"));
const BookingPage = lazy(() => import("@/features/operations/BookingPage"));
const InternationalPage = lazy(() => import("@/features/operations/InternationalPage"));
const OperationalSettingsPage = lazy(() => import("@/features/operations/ConfigurationPage").then(m => ({ default: m.OperationalSettingsPage })));
const CourierBrandsPage = lazy(() => import("@/features/operations/ConfigurationPage").then(m => ({ default: m.CourierBrandsPage })));
const StaffRolesPage = lazy(() => import("@/features/operations/ConfigurationPage").then(m => ({ default: m.StaffRolesPage })));
const WeightFreezesPage = lazy(() => import("@/features/operations/ReviewPages").then(m => ({ default: m.WeightFreezesPage })));
const WebhookMonitorPage = lazy(() => import("@/features/operations/ReviewPages").then(m => ({ default: m.WebhookMonitorPage })));
const ApiIntegrationPage = lazy(() => import("@/features/operations/ReviewPages").then(m => ({ default: m.ApiIntegrationPage })));

function ReportsRouter() { const [params] = useSearchParams(); const report = params.get("report"); return report && report !== "orders" ? <OperationalReportsPage key={report} /> : <ReportsPage />; }

export default function App() {
  return (
    <Suspense fallback={<div role="status" className="p-8 text-sm text-muted">Loading workspace…</div>}>
    <Routes>
      {/* Auth */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />

      {/* Protected admin routes */}
      <Route element={<ProtectedRoute><AdminLayout /></ProtectedRoute>}>
        {/* Dashboard */}
        <Route index element={<DashboardPage />} />
        <Route path="franchises" element={<PermissionRoute permission={PERMISSIONS.FRANCHISE_VIEW}><FranchisePage /></PermissionRoute>} />
        <Route path="transport-bookings" element={<TransportPage />} />
        <Route path="billing" element={<BillingPage />} />

        {/* Orders & Reports */}
        <Route path="orders" element={<OrdersPage />} />
        <Route path="orders/create" element={<PermissionRoute permission={PERMISSIONS.ORDER_BOOK}><BookingPage /></PermissionRoute>} />
        <Route path="orders/bulk-create" element={<PermissionRoute permission={PERMISSIONS.ORDER_BOOK}><BookingPage bulk /></PermissionRoute>} />
        <Route path="recipients" element={<OperationsPage key="recipients" resource="recipients" />} />
        <Route path="warehouses" element={<OperationsPage key="warehouses" resource="warehouses" />} />
        <Route path="pickup-requests" element={<OperationsPage key="pickups" resource="pickups" />} />
        <Route path="contact-enquiries" element={<SuperadminRoute><OperationsPage key="enquiries" resource="enquiries" /></SuperadminRoute>} />
        <Route path="recharge-requests" element={<PermissionRoute permission={PERMISSIONS.WALLET_VIEW}><OperationsPage key="recharges" resource="recharges" /></PermissionRoute>} />
        <Route path="courier-brands" element={<SuperadminRoute><CourierBrandsPage /></SuperadminRoute>} />
        <Route path="staff-roles" element={<SuperadminRoute><StaffRolesPage /></SuperadminRoute>} />
        <Route path="operational-settings" element={<SuperadminRoute><OperationalSettingsPage /></SuperadminRoute>} />
        <Route path="weight-freezes" element={<PermissionRoute permission={PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE}><WeightFreezesPage /></PermissionRoute>} />
        <Route path="weight-discrepancies" element={<WeightReconciliationPage />} />
        <Route path="international" element={<PermissionRoute permission={PERMISSIONS.INTERNATIONAL_MANAGE}><InternationalPage /></PermissionRoute>} />
        <Route path="webhooks" element={<PermissionRoute permission={PERMISSIONS.WEBHOOK_MANAGE}><WebhookMonitorPage /></PermissionRoute>} />
        <Route path="orders/:id" element={<OrderDetailPage />} />
        <Route path="reports" element={<ReportsRouter />} />
        <Route path="activity-log" element={<SuperadminRoute><ActivityLogPage /></SuperadminRoute>} />

        {/* Operations */}
        <Route path="ops/ndr" element={<NdrPage />} />
        <Route path="ops/rto" element={<RtoPage />} />

        {/* Management */}
        <Route path="users-management" element={<UsersPage />} />
        <Route path="users-management/:id" element={<UserDetailPage />} />
        <Route path="referrals" element={<SuperadminRoute><ReferralsPage /></SuperadminRoute>} />
        <Route path="referrals/:id" element={<SuperadminRoute><ReferralDetailPage /></SuperadminRoute>} />
        <Route path="plans" element={<SuperadminRoute><PlansPage /></SuperadminRoute>} />

        {/* Team members (superadmin-only) */}
        <Route path="team-members" element={<SuperadminRoute><TeamMembersPage /></SuperadminRoute>} />
        <Route path="team-members/new" element={<SuperadminRoute><CreateTeamMemberPage /></SuperadminRoute>} />
        <Route path="team-members/:id" element={<SuperadminRoute><TeamMemberDetailPage /></SuperadminRoute>} />

        {/* Shipping Management — superadmin only */}
        <Route path="couriers" element={<SuperadminRoute><CouriersPage /></SuperadminRoute>} />
        <Route path="service-providers" element={<SuperadminRoute><ServiceProvidersPage /></SuperadminRoute>} />
        <Route path="serviceability" element={<SuperadminRoute><ServiceabilityPage /></SuperadminRoute>} />
        <Route path="manual-serviceability" element={<SuperadminRoute><ManualServiceabilityPage /></SuperadminRoute>} />
        <Route path="pricing/b2c" element={<SuperadminRoute><B2cPricingPage /></SuperadminRoute>} />
        <Route path="pricing/b2b" element={<SuperadminRoute><B2bPricingPage /></SuperadminRoute>} />

        {/* Billing */}
        <Route path="finance" element={<SuperadminRoute><FinanceDashboardPage /></SuperadminRoute>} />
        <Route path="billing-invoices" element={<BillingInvoicesPage />} />
        <Route path="seller-cod" element={<SellerCodPage />} />
        <Route path="seller-cod/overview" element={<CodOverviewPage />} />
        <Route path="seller-cod/ledger" element={<SellerCodLedgerPage />} />
        <Route path="seller-cod/courier-receipts" element={<CourierCodReceiptsPage />} />
        <Route path="seller-cod/courier-invoice" element={<CourierInvoicePage />} />
        <Route path="seller-cod/courier-ledger" element={<CourierAccountLedgerPage />} />
        <Route path="seller-cod/advances" element={<SellerAdvancesDashboardPage />} />
        <Route path="cod-remittance" element={<CodRemittancePage />} />
        <Route path="credit-billing" element={<CreditBillingPage />} />
        <Route path="expenses" element={<PermissionRoute permission={PERMISSIONS.EXPENSE_VIEW}><ExpensesPage /></PermissionRoute>} />
        <Route path="expenses/register" element={<PermissionRoute permission={PERMISSIONS.EXPENSE_VIEW}><ExpenseRegisterPage /></PermissionRoute>} />
        <Route path="expenses/new" element={<PermissionRoute permission={PERMISSIONS.EXPENSE_MANAGE}><ExpenseFormPage /></PermissionRoute>} />
        <Route path="expenses/:id/edit" element={<PermissionRoute permission={PERMISSIONS.EXPENSE_MANAGE}><ExpenseFormPage /></PermissionRoute>} />
        <Route path="expenses/settings" element={<PermissionRoute permission={PERMISSIONS.EXPENSE_VIEW}><ExpenseSettingsPage /></PermissionRoute>} />
        <Route path="expenses/gst" element={<PermissionRoute permission={PERMISSIONS.EXPENSE_VIEW}><ExpenseGstPage /></PermissionRoute>} />
        <Route path="expenses/reports" element={<PermissionRoute permission={PERMISSIONS.EXPENSE_VIEW}><ExpenseReportsPage /></PermissionRoute>} />
        <Route path="expenses/exceptions" element={<PermissionRoute permission={PERMISSIONS.EXPENSE_VIEW}><ExpenseExceptionsPage /></PermissionRoute>} />
        <Route path="expenses/audit" element={<PermissionRoute permission={PERMISSIONS.EXPENSE_VIEW}><ExpenseAuditPage /></PermissionRoute>} />
        <Route path="sales-purchases" element={<PermissionRoute permission={PERMISSIONS.SALES_PURCHASE_VIEW}><SalesPurchasesPage /></PermissionRoute>} />
        <Route path="sales-purchases/sales" element={<PermissionRoute permission={PERMISSIONS.SALES_PURCHASE_VIEW}><SalesRegisterPage /></PermissionRoute>} />
        <Route path="sales-purchases/purchases" element={<PermissionRoute permission={PERMISSIONS.SALES_PURCHASE_VIEW}><PurchaseRegisterPage /></PermissionRoute>} />
        <Route path="sales-purchases/gst" element={<PermissionRoute permission={PERMISSIONS.SALES_PURCHASE_VIEW}><SalesGstReportPage /></PermissionRoute>} />
        <Route path="sales-purchases/export" element={<PermissionRoute permission={PERMISSIONS.SALES_PURCHASE_VIEW}><CaExportPage /></PermissionRoute>} />
        <Route path="sales-purchases/credit-notes" element={<PermissionRoute permission={PERMISSIONS.SALES_PURCHASE_VIEW}><CourierNotesPage key="credit" kind="credit" /></PermissionRoute>} />
        <Route path="sales-purchases/debit-notes" element={<PermissionRoute permission={PERMISSIONS.SALES_PURCHASE_VIEW}><CourierNotesPage key="debit" kind="debit" /></PermissionRoute>} />
        <Route path="seller-pnl" element={<SuperadminRoute><SellerPnlPage /></SuperadminRoute>} />
        <Route path="seller-performance" element={<SuperadminRoute><SellerPerformancePage /></SuperadminRoute>} />
        <Route path="seller-performance/:userId" element={<SuperadminRoute><SellerPerformanceDetailPage /></SuperadminRoute>} />
        <Route path="courier-costs" element={<SuperadminRoute><CourierCostsPage /></SuperadminRoute>} />
        <Route path="wallet" element={<WalletsPage />} />

        {/* Reconciliation */}
        <Route path="weight-reconciliation" element={<WeightReconciliationPage />} />
        <Route path="courier-ar" element={<PermissionRoute permission={PERMISSIONS.COURIER_AR_MANAGE}><CourierArPage /></PermissionRoute>} />
        <Route path="courier-ar/:id" element={<PermissionRoute permission={PERMISSIONS.COURIER_AR_MANAGE}><BatchDetailPage /></PermissionRoute>} />
        <Route path="courier-billing" element={<PermissionRoute permission={PERMISSIONS.COURIER_BILLING_MANAGE}><CourierBillingPage /></PermissionRoute>} />
        <Route path="courier-billing/:id" element={<PermissionRoute permission={PERMISSIONS.COURIER_BILLING_MANAGE}><CourierInvoiceDetailPage /></PermissionRoute>} />
        <Route path="dispute-management" element={<WeightReconciliationPage />} />

        {/* Tools */}
        <Route path="rate-calculator" element={<RateCalculatorPage />} />
        <Route path="order-tracking" element={<OrderTrackingPage />} />
        <Route path="api-integration" element={<ApiIntegrationPage />} />

        {/* Blogs — superadmin only */}
        <Route path="blogs" element={<SuperadminRoute><BlogsListPage /></SuperadminRoute>} />
        <Route path="create-blog" element={<SuperadminRoute><BlogEditorPage /></SuperadminRoute>} />
        <Route path="blogs/:id/edit" element={<SuperadminRoute><BlogEditorPage /></SuperadminRoute>} />

        {/* Support */}
        <Route path="support-tickets" element={<SupportTicketsPage />} />
        <Route path="support-tickets/:id" element={<SupportTicketDetailPage />} />
        <Route path="support" element={<SupportTicketsPage />} />

        {/* Settings — available to every admin */}
        <Route path="account" element={<AccountSettingsPage />} />
        <Route path="notifications" element={<NotificationsInboxPage />} />
        <Route path="notifications/settings" element={<NotificationSettingsPage />} />
      </Route>
    </Routes>
    </Suspense>
  );
}
