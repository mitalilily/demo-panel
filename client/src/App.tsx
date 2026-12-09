import { lazy, Suspense } from "react";
const TransportPage = lazy(() => import("./pages/TransportPage"));
const TrackingPage = lazy(() => import("./pages/TrackingPage").then(m => ({ default: m.TrackingPage })));
import { Routes, Route, Navigate } from "react-router-dom";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { OnboardingRoute } from "./components/auth/OnboardingRoute";
import { DashboardLayout } from "./components/dashboard/DashboardLayout";
const SignUpPage = lazy(() => import("./pages/SignUpPage").then(m => ({ default: m.SignUpPage })));
const AffiliateLoginPage = lazy(() => import("./pages/AffiliateLoginPage").then(m => ({ default: m.AffiliateLoginPage })));
const ForgotPasswordPage = lazy(() => import("./pages/ForgotPasswordPage").then(m => ({ default: m.ForgotPasswordPage })));
const SellerHomePage = lazy(() => import("./pages/SellerHomePage").then(m => ({ default: m.SellerHomePage })));
const DashboardPage = lazy(() => import("./pages/DashboardPage").then(m => ({ default: m.DashboardPage })));
const OnboardingPage = lazy(() => import("./pages/OnboardingPage").then(m => ({ default: m.OnboardingPage })));
const CreateOrderPage = lazy(() => import("./pages/CreateOrderPage").then(m => ({ default: m.CreateOrderPage })));
const OrdersPage = lazy(() => import("./pages/OrdersPage").then(m => ({ default: m.OrdersPage })));
const BulkB2CPage = lazy(() => import("./pages/BulkUpload/BulkB2CPage"));
const BulkB2BPage = lazy(() => import("./pages/BulkUpload/BulkB2BPage"));
const OrderDetailPage = lazy(() => import("./pages/OrderDetailPage").then(m => ({ default: m.OrderDetailPage })));
const SettingsPage = lazy(() => import("./pages/settings/SettingsPage").then(m => ({ default: m.SettingsPage })));
const PickupAddressesPage = lazy(() => import("./pages/settings/pickup-addresses"));
const LabelConfigurationPage = lazy(() => import("./pages/settings/label-configuration"));
const KycPage = lazy(() => import("./pages/settings/kyc"));
const CompanyProfilePage = lazy(() => import("./pages/settings/company-profile"));
const BankDetailsPage = lazy(() => import("./pages/settings/bank-details"));
const InvoicePreferencesPage = lazy(() => import("./pages/settings/invoice-preferences"));
const UserManagementPage = lazy(() => import("./pages/settings/user-management"));
const ChangePasswordPage = lazy(() => import("./pages/settings/change-password"));
const WalletPage = lazy(() => import("./pages/WalletPage").then(m => ({ default: m.WalletPage })));
const NdrPage = lazy(() => import("./pages/NdrPage").then(m => ({ default: m.NdrPage })));
const RtoPage = lazy(() => import("./pages/RtoPage").then(m => ({ default: m.RtoPage })));
const CodRemittancePage = lazy(() => import("./pages/CodRemittancePage").then(m => ({ default: m.CodRemittancePage })));
const BillingInvoicesPage = lazy(() => import("./pages/BillingInvoicesPage").then(m => ({ default: m.BillingInvoicesPage })));
const CreditBillingPage = lazy(() => import("./pages/CreditBillingPage").then(m => ({ default: m.CreditBillingPage })));
const WeightReconciliationPage = lazy(() => import("./pages/WeightReconciliationPage").then(m => ({ default: m.WeightReconciliationPage })));
const WeightAuditSettingsPage = lazy(() => import("./pages/WeightAuditSettingsPage").then(m => ({ default: m.WeightAuditSettingsPage })));
const RateCardPage = lazy(() => import("./pages/tools/RateCardPage").then(m => ({ default: m.RateCardPage })));
const SellerRateCalculatorPage = lazy(() => import("./pages/tools/RateCalculatorPage").then(m => ({ default: m.RateCalculatorPage })));
const OrderTrackingPage = lazy(() => import("./pages/tools/OrderTrackingPage").then(m => ({ default: m.OrderTrackingPage })));
const ReportsPage = lazy(() => import("./pages/ReportsPage").then(m => ({ default: m.ReportsPage })));
const NotificationsPage = lazy(() => import("./pages/NotificationsPage").then(m => ({ default: m.NotificationsPage })));
const NotificationPreferencesPage = lazy(() => import("./pages/settings/notifications"));
const CourierPriorityPage = lazy(() => import("./pages/settings/courier-priority"));
const ConnectStorePage = lazy(() => import("./pages/settings/ConnectStorePage").then(m => ({ default: m.ConnectStorePage })));
const ReferralManagementPage = lazy(() => import("./pages/settings/ReferralManagementPage").then(m => ({ default: m.ReferralManagementPage })));
const WhatsappNotificationsPage = lazy(() => import("./pages/settings/whatsapp-notifications"));
const SupportListPage = lazy(() => import("./pages/support/SupportListPage").then(m => ({ default: m.SupportListPage })));
const SupportDetailPage = lazy(() => import("./pages/support/SupportDetailPage").then(m => ({ default: m.SupportDetailPage })));


function App() {
  return (
    <Suspense fallback={<div role="status" className="p-8 text-sm text-muted">Loading workspace…</div>}>
    <Routes>
      <Route path="/track" element={<TrackingPage />} />
      {/* Auth */}
      <Route path="/signup" element={<SignUpPage />} />
      <Route path="/login" element={<SignUpPage />} />
      <Route path="/affiliate-login" element={<AffiliateLoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route
        path="/onboarding"
        element={
          <OnboardingRoute>
            <OnboardingPage />
          </OnboardingRoute>
        }
      />

      <Route path="/" element={<Navigate to="/home" replace />} />

      {/* Protected app — no /dashboard prefix */}
      <Route
        element={
          <ProtectedRoute>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/home" element={<SellerHomePage />} />
        <Route path="/analytics" element={<DashboardPage />} />
        <Route path="/orders/international" element={<TransportPage kind="international" />} />
        <Route path="/orders/ftl" element={<TransportPage kind="ftl" />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/orders/b2b" element={<OrdersPage type="b2b" />} />
        <Route path="/orders/b2c" element={<OrdersPage type="b2c" />} />
        <Route path="/orders/create" element={<CreateOrderPage />} />
        <Route path="/orders/b2c/bulk-upload" element={<BulkB2CPage />} />
        <Route path="/orders/b2b/bulk-upload" element={<BulkB2BPage />} />
        <Route path="/orders/bulk-upload" element={<Navigate to="/orders/b2c/bulk-upload" replace />} />
        <Route path="/orders/:id" element={<OrderDetailPage />} />
        <Route path="/operations" element={<ComingSoon title="Operations" />} />
        <Route path="/operations/ndr" element={<NdrPage />} />
        <Route path="/operations/rto" element={<RtoPage />} />
        <Route path="/wallet" element={<WalletPage />} />
        <Route path="/cod-remittance" element={<CodRemittancePage />} />
        <Route path="/billings" element={<BillingInvoicesPage />} />
        <Route path="/credit-billing" element={<CreditBillingPage />} />
        <Route path="/reconciliation" element={<WeightReconciliationPage />} />
        <Route path="/reconciliation/weight" element={<WeightReconciliationPage />} />
        <Route path="/reconciliation/weight/settings" element={<WeightAuditSettingsPage />} />
        <Route path="/tools" element={<Navigate to="/tools/rate-card" replace />} />
        <Route path="/tools/rate-card" element={<RateCardPage />} />
        <Route path="/tools/rate-calculator" element={<SellerRateCalculatorPage />} />
        <Route path="/tools/order-tracking" element={<OrderTrackingPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/pickup-addresses" element={<PickupAddressesPage />} />
        <Route path="/settings/label-configuration" element={<LabelConfigurationPage />} />
        <Route path="/settings/kyc" element={<KycPage />} />
        <Route path="/settings/company-profile" element={<CompanyProfilePage />} />
        <Route path="/settings/bank-details" element={<BankDetailsPage />} />
        <Route path="/settings/change-password" element={<ChangePasswordPage />} />
        <Route path="/settings/user-management" element={<UserManagementPage />} />
        <Route path="/settings/invoice-preferences" element={<InvoicePreferencesPage />} />
        <Route path="/settings/connect-store" element={<ConnectStorePage />} />
        <Route path="/settings/manage-channels" element={<ConnectStorePage />} />
        <Route path="/settings/courier-priority" element={<CourierPriorityPage />} />
        <Route path="/settings/whatsapp-notifications" element={<WhatsappNotificationsPage />} />
        <Route path="/settings/referral-management" element={<ReferralManagementPage />} />
        <Route path="/settings/api-integration" element={<ComingSoon title="API Integration" />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/settings/notifications" element={<NotificationPreferencesPage />} />
        <Route path="/support" element={<SupportListPage />} />
        <Route path="/support/:id" element={<SupportDetailPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes>
    </Suspense>
  );
}

function ComingSoon({ title }: { title: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <h2 className="text-xl font-bold text-foreground mb-2">{title}</h2>
      <p className="text-sm text-muted">This page is coming soon.</p>
    </div>
  );
}

export default App;