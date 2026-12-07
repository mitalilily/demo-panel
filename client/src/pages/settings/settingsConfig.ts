import {
  Bell,
  Building2,
  KeyRound,
  ShieldCheck,
  Landmark,
  Users,
  MapPin,
  FileText,
  ListOrdered,
  MessageCircle ,

  Tag,
  Store,
  Gift,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export interface SettingsItem {
  title: string;
  description: string;
  icon: LucideIcon;
  href: string;
}

export interface SettingsSection {
  title: string;
  items: SettingsItem[];
}

export const settingsSections: SettingsSection[] = [
  {
    title: "Profile Management",
    items: [
      {
        title: "Company Profile",
        description: "Create your profile for personalized shipping",
        icon: Building2,
        href: "/settings/company-profile",
      },
      {
        title: "Change Password",
        description: "Stay secure, update password",
        icon: KeyRound,
        href: "/settings/change-password",
      },
      {
        title: "KYC Details",
        description: "Your KYC information kept safe for your reference",
        icon: ShieldCheck,
        href: "/settings/kyc",
      },
      {
        title: "Bank Details",
        description: "Check your bank account information here",
        icon: Landmark,
        href: "/settings/bank-details",
      },
      {
        title: "User Management",
        description: "Add users or teams and grant them access with ease",
        icon: Users,
        href: "/settings/user-management",
      },
      {
        title: "Notifications",
        description: "Choose how and when you receive alerts",
        icon: Bell,
        href: "/settings/notifications",
      },
      {
        title: "Referral Management",
        description: "Create your referral code and track people you've referred to the affiliate program",
        icon: Gift,
        href: "/settings/referral-management",
      },
    ],
  },
  {
    title: "Shipment Settings",
    items: [
      {
        title: "Manage Pickup Addresses",
        description: "Add multiple pickup locations and manage them easily",
        icon: MapPin,
        href: "/settings/pickup-addresses",
      },
      {
        title: "Invoice Preferences",
        description: "GST details printed on your monthly invoices",
        icon: FileText,
        href: "/settings/invoice-preferences",
      },
      {
        title: "Courier Priority",
        description: "Choose fastest, economical, or custom courier ordering",
        icon: ListOrdered,
        href: "/settings/courier-priority",
      },
      {
        title: "Label Configuration",
        description: "Configure your label fields with a live preview",
        icon: Tag,
        href: "/settings/label-configuration",
      },
      {
        title: "Connect Store",
        description: "Integrate Shopify, WooCommerce, Unicommerce & other channels",
        icon: Store,
        href: "/settings/connect-store",
      },
      {
        title: "WhatsApp Notifications",
        description: "Send real-time order updates to buyers via WhatsApp",
        icon: MessageCircle,
        href: "/settings/whatsapp-notifications",
      },
    ],
  },
  // {
  //   title: "Setup & Manage",
  //   items: [
  //     {
  //       title: "Manage Channels",
  //       description: "Enable, disable or edit existing channels",
  //       icon: Link2,
  //       href: "/settings/manage-channels",
  //     },
  //     {
  //       title: "Courier Priority",
  //       description: "Prioritise speed, cost, performance or custom needs",
  //       icon: ListOrdered,
  //       href: "/settings/courier-priority",
  //     },
  //     {
  //       title: "API Integration",
  //       description: "Manage API keys and webhook subscriptions",
  //       icon: Code2,
  //       href: "/settings/api-integration",
  //     },
  //   ],
  // },
];
