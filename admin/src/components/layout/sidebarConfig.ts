import { LayoutDashboard, Package, Scale, Banknote, ReceiptText, Warehouse, ChartNoAxesCombined, Calculator, Settings2, UsersRound, BookOpenText, LifeBuoy, Truck, FileBarChart, CircleUserRound, Bell, ShieldCheck, ClipboardList, Globe2, Webhook, History, Wallet, CreditCard } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
export interface NavItem { label:string; path:string; icon:LucideIcon; requiresRole?:"superadmin"; requiresPermission?:string; }
export interface NavGroup { label:string; icon:LucideIcon; items:NavItem[]; requiresRole?:"superadmin"; }
export type SidebarEntry = NavItem | NavGroup;
export function isGroup(entry:SidebarEntry):entry is NavGroup { return "items" in entry; }
export const sidebarConfig:SidebarEntry[] = [
  {label:"Overview",path:"/",icon:LayoutDashboard},
  {label:"Shipments",icon:Package,items:[
    {label:"All shipments",path:"/orders",icon:Package},
    {label:"Create shipment",path:"/orders/create",icon:Package,requiresPermission:PERMISSIONS.ORDER_BOOK},
    {label:"Bulk booking",path:"/orders/bulk-create",icon:ClipboardList,requiresPermission:PERMISSIONS.ORDER_BOOK},
    {label:"Failed deliveries (NDR)",path:"/ops/ndr",icon:Truck},
    {label:"Returns (RTO)",path:"/ops/rto",icon:Truck},
    {label:"Track a shipment",path:"/order-tracking",icon:Truck},
    {label:"Transport bookings",path:"/transport-bookings",icon:Truck},
    {label:"Export profiles",path:"/international",icon:Globe2,requiresPermission:PERMISSIONS.INTERNATIONAL_MANAGE},
  ]},
  {label:"COD remittance",icon:Banknote,items:[
    {label:"Remittances",path:"/cod-remittance",icon:Banknote,requiresPermission:PERMISSIONS.COD_REMITTANCE_VIEW},
    {label:"COD overview",path:"/seller-cod/overview",icon:ChartNoAxesCombined,requiresPermission:PERMISSIONS.COD_REMITTANCE_VIEW},
    {label:"Seller ledger",path:"/seller-cod/ledger",icon:ReceiptText,requiresPermission:PERMISSIONS.COD_REMITTANCE_VIEW},
    {label:"Courier receipts",path:"/seller-cod/courier-receipts",icon:ReceiptText,requiresPermission:PERMISSIONS.COD_REMITTANCE_VIEW},
    {label:"Seller advances",path:"/seller-cod/advances",icon:CreditCard,requiresPermission:PERMISSIONS.COD_REMITTANCE_VIEW},
  ]},
  {label:"Weight discrepancies",icon:Scale,items:[
    {label:"Discrepancies & disputes",path:"/weight-reconciliation",icon:Scale},
    {label:"Weight freezes",path:"/weight-freezes",icon:Scale,requiresPermission:PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE},
  ]},
  {label:"Franchise network",path:"/franchises",icon:UsersRound,requiresPermission:PERMISSIONS.FRANCHISE_VIEW},
  {label:"Warehouse",path:"/warehouses",icon:Warehouse},
  {label:"Billing",icon:ReceiptText,items:[
    {label:"Billing overview",path:"/billing",icon:ReceiptText},
    {label:"Seller invoices",path:"/billing-invoices",icon:ReceiptText},
    {label:"Prepaid credit",path:"/credit-billing",icon:CreditCard},
    {label:"Seller wallets",path:"/wallet",icon:Wallet,requiresPermission:PERMISSIONS.WALLET_VIEW},
    {label:"Courier billing",path:"/courier-billing",icon:ReceiptText,requiresPermission:PERMISSIONS.COURIER_BILLING_MANAGE},
  ]},
  {label:"Finance dashboard",path:"/finance",icon:ChartNoAxesCombined,requiresRole:"superadmin"},
  {label:"Accounting",icon:Calculator,items:[
    {label:"Expenses",path:"/expenses",icon:ReceiptText,requiresPermission:PERMISSIONS.EXPENSE_VIEW},
    {label:"Expense register",path:"/expenses/register",icon:ReceiptText,requiresPermission:PERMISSIONS.EXPENSE_VIEW},
    {label:"Sales & purchases",path:"/sales-purchases",icon:ReceiptText,requiresPermission:PERMISSIONS.SALES_PURCHASE_VIEW},
    {label:"Seller profitability",path:"/seller-pnl",icon:ChartNoAxesCombined,requiresRole:"superadmin"},
    {label:"Seller performance",path:"/seller-performance",icon:ChartNoAxesCombined,requiresRole:"superadmin"},
    {label:"Courier costs",path:"/courier-costs",icon:Truck,requiresRole:"superadmin"},
  ]},
  {label:"Rates & couriers",icon:Truck,requiresRole:"superadmin",items:[
    {label:"Couriers",path:"/couriers",icon:Truck},
    {label:"Service providers",path:"/service-providers",icon:Truck},
    {label:"Courier brands",path:"/courier-brands",icon:Truck},
    {label:"Serviceability",path:"/serviceability",icon:Globe2},
    {label:"B2C pricing",path:"/pricing/b2c",icon:ReceiptText},
    {label:"B2B pricing",path:"/pricing/b2b",icon:ReceiptText},
  ]},
  {label:"Staff",icon:UsersRound,requiresRole:"superadmin",items:[
    {label:"Team members",path:"/team-members",icon:UsersRound},
    {label:"Staff roles",path:"/staff-roles",icon:ShieldCheck},
  ]},
  {label:"Blogs",icon:BookOpenText,requiresRole:"superadmin",items:[
    {label:"All articles",path:"/blogs",icon:BookOpenText},
    {label:"Write an article",path:"/create-blog",icon:BookOpenText},
  ]},
  {label:"Reports",icon:FileBarChart,items:[
    {label:"Reports overview",path:"/reports",icon:FileBarChart,requiresPermission:PERMISSIONS.REPORT_PREVIEW},
    {label:"Seller report",path:"/reports?report=user_wise",icon:FileBarChart,requiresPermission:PERMISSIONS.REPORT_PREVIEW},
    {label:"Shipping summary",path:"/reports?report=shipping_summary",icon:FileBarChart,requiresPermission:PERMISSIONS.REPORT_PREVIEW},
    {label:"Shipping charges",path:"/reports?report=shipping_charges",icon:ReceiptText,requiresPermission:PERMISSIONS.DASHBOARD_VIEW_FINANCIALS},
    {label:"Recharge history",path:"/reports?report=recharge_history",icon:ReceiptText,requiresPermission:PERMISSIONS.WALLET_VIEW_TRANSACTIONS},
    {label:"Invoice report",path:"/reports?report=billing_invoices",icon:ReceiptText,requiresPermission:PERMISSIONS.INVOICE_VIEW},
  ]},
  {label:"Rate calculator",path:"/rate-calculator",icon:Calculator},
  {label:"Support tickets",path:"/support-tickets",icon:LifeBuoy},
  {label:"Settings",icon:Settings2,items:[
    {label:"My account",path:"/account",icon:CircleUserRound},
    {label:"Notifications",path:"/notifications",icon:Bell},
    {label:"Notification settings",path:"/notifications/settings",icon:Settings2},
    {label:"Operational settings",path:"/operational-settings",icon:Settings2,requiresRole:"superadmin"},
    {label:"Delivery webhooks",path:"/webhooks",icon:Webhook,requiresPermission:PERMISSIONS.WEBHOOK_MANAGE},
    {label:"Activity log",path:"/activity-log",icon:History,requiresRole:"superadmin"},
    {label:"Referral partners",path:"/referrals",icon:UsersRound,requiresRole:"superadmin"},
    {label:"Plans",path:"/plans",icon:ClipboardList,requiresRole:"superadmin"},
  ]},
];
// Hidden navigation entries remain valid routes with their existing permissions.
export const hiddenNavigationPaths=["/recharge-requests","/users-management","/recipients","/contact-enquiries","/pickup-requests","/courier-ar"];
export function visibleSidebarConfig(isSuperadmin:boolean,can:(permission:string)=>boolean):SidebarEntry[] {
 const allowed=(e:{requiresRole?:"superadmin";requiresPermission?:string})=>(!e.requiresRole||isSuperadmin)&&(!e.requiresPermission||can(e.requiresPermission));
 return sidebarConfig.filter(allowed).map(e=>isGroup(e)?{...e,items:e.items.filter(allowed)}:e).filter(e=>!isGroup(e)||e.items.length>0);
}
export function getActiveLabel(pathname:string):string {
 const all=sidebarConfig.flatMap(e=>isGroup(e)?e.items:[e]);
 const match=all.filter(i=>!i.path.includes("?")&&(pathname===i.path||(i.path!=="/"&&pathname.startsWith(i.path+"/")))).sort((a,b)=>b.path.length-a.path.length)[0];
 if(match)return match.label;
 const titles:Record<string,string>={"/users-management":"Seller information","/recipients":"Recipients","/pickup-requests":"Pickup requests","/recharge-requests":"Recharge requests","/contact-enquiries":"Contact enquiries","/courier-ar":"Courier A/R","/weight-discrepancies":"Weight discrepancies"};
 return titles[pathname]||"Workspace";
}
