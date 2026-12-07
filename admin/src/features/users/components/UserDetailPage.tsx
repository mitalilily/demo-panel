import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Button, Spin, Tabs } from "antd";
import { ArrowLeft, User, Package, ShieldCheck, Landmark, Building2, MapPin, Users, BarChart3, IndianRupee, Truck } from "lucide-react";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { useUser } from "../queries";
import { useAdminKyc } from "@/features/kyc/queries";
import { KycReviewPanel } from "@/features/kyc";
import { BankAccountsPanel } from "@/features/bank-accounts";
import { PickupAddressesPanel } from "@/features/pickup-addresses";
import type { KycStatus } from "@/features/kyc/types";
import { UserProfileHeader } from "./UserProfileHeader";
import { UserOverviewTab } from "./UserOverviewTab";
import { UserSummaryTab } from "./UserSummaryTab";
import { UserOrdersTab } from "./UserOrdersTab";
import { UserCompanyProfileTab } from "./UserCompanyProfileTab";
import { UserTeamMembersTab } from "./UserTeamMembersTab";
import { UserCouriersTab } from "./UserCouriersTab";
import SellerPricingModal from "./SellerPricingModal";

export default function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data, isLoading } = useUser(id!);
  const { data: kyc } = useAdminKyc(id!);

  const canUpdatePlan = useCan(PERMISSIONS.SELLER_UPDATE_PLAN);
  const canViewPricing = useCan(PERMISSIONS.SELLER_PRICING_VIEW);
  const canManagePricing = canUpdatePlan || canViewPricing;
  const [pricingOpen, setPricingOpen] = useState(false);

  const user = data?.user;
  const kycStatus = kyc?.status as KycStatus | undefined;
  const sellerName =
    user?.businessName ||
    user?.name ||
    [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
    user?.email ||
    "this seller";

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Spin size="large" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="text-center py-20 text-muted">
        <p className="text-lg">User not found</p>
        <button
          className="text-primary text-sm mt-2"
          onClick={() => navigate("/users-management")}
        >
          Back to users
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Back */}
      <button
        onClick={() => navigate("/users-management")}
        className="flex items-center gap-1.5 text-sm text-muted hover:text-foreground transition-colors"
      >
        <ArrowLeft size={16} />
        Back to users
      </button>

      {/* Profile header */}
      <UserProfileHeader user={user} kycStatus={kycStatus} />

      {/* Tabs */}
      <Tabs
        defaultActiveKey="overview"
        items={[
          {
            key: "overview",
            label: (
              <span className="flex items-center gap-1.5">
                <User size={14} />
                Overview
              </span>
            ),
            children: <UserOverviewTab user={user} />,
          },
          {
            key: "summary",
            label: (
              <span className="flex items-center gap-1.5">
                <BarChart3 size={14} />
                Summary
              </span>
            ),
            children: <UserSummaryTab userId={user.id} />,
          },
          {
            key: "kyc",
            label: (
              <span className="flex items-center gap-1.5">
                <ShieldCheck size={14} />
                KYC Verification
                {kycStatus && kycStatus !== "not_started" && (
                  <span
                    className={`w-2 h-2 rounded-full ${kycStatus === "verified"
                      ? "bg-green-500"
                      : kycStatus === "rejected"
                        ? "bg-red-500"
                        : "bg-amber-500"
                      }`}
                  />
                )}
              </span>
            ),
            children: (
              <div className="pt-1 space-y-3">
                {canManagePricing && (
                  <div className="flex items-center justify-end gap-2">
                    <Button icon={<IndianRupee size={14} />} onClick={() => setPricingOpen(true)}>
                      Plan & Pricing Settings
                    </Button>
                  </div>
                )}
                <KycReviewPanel userId={user.id} />
              </div>
            ),
          },
          {
            key: "company-profile",
            label: (
              <span className="flex items-center gap-1.5">
                <Building2 size={14} />
                Company Profile
              </span>
            ),
            children: <UserCompanyProfileTab user={user} />,
          },
          {
            key: "bank-accounts",
            label: (
              <span className="flex items-center gap-1.5">
                <Landmark size={14} />
                Bank Accounts
              </span>
            ),
            children: (
              <div className="pt-1">
                <BankAccountsPanel userId={user.id} />
              </div>
            ),
          },
          {
            key: "pickup-addresses",
            label: (
              <span className="flex items-center gap-1.5">
                <MapPin size={14} />
                Pickup Addresses
              </span>
            ),
            children: (
              <div className="pt-1">
                <PickupAddressesPanel userId={user.id} />
              </div>
            ),
          },
          {
            key: "team-members",
            label: (
              <span className="flex items-center gap-1.5">
                <Users size={14} />
                Team Members
              </span>
            ),
            children: (
              <UserTeamMembersTab
                userId={user.id}
                ownerName={
                  user.name ||
                  [user.firstName, user.lastName].filter(Boolean).join(" ") ||
                  user.email ||
                  "this user"
                }
              />
            ),
          },
          {
            key: "couriers",
            label: (
              <span className="flex items-center gap-1.5">
                <Truck size={14} />
                Couriers
              </span>
            ),
            children: <UserCouriersTab userId={user.id} sellerName={sellerName} />,
          },
          {
            key: "orders",
            label: (
              <span className="flex items-center gap-1.5">
                <Package size={14} />
                Orders
              </span>
            ),
            children: <UserOrdersTab userId={user.id} />,
          },
        ]}
      />

      {canManagePricing && (
        <SellerPricingModal
          open={pricingOpen}
          onClose={() => setPricingOpen(false)}
          user={user}
          sellerName={sellerName}
        />
      )}
    </div>
  );
}
