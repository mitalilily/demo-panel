import { useState, useRef, useEffect } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  AlertCircle,
  ArrowRight,
  BarChart3,
  Banknote,
  BookOpen,
  ChevronLeft,
  CirclePlus,
  FileCheck,
  FileText,
  Landmark,
  Minus,
  Package,
  Plus,
  Users,
  HandCoins,
  IndianRupee,
  RefreshCw,
  RotateCcw,
  type LucideIcon,
} from "lucide-react";
import { Checkbox, Table, Tooltip, Modal, Form, Input, InputNumber, Select, Tag, message } from "antd";
import type { ColumnsType } from "antd/es/table";
import PageHeader from "@/components/common/PageHeader";
import { api } from "@/lib/api";
import { codRemittanceApi } from "@/features/cod-remittance/api";
import { walletsApi } from "@/features/wallets/api";
import type { AdminCodSettlementItem, CodRemittanceOrderItem } from "@/features/cod-remittance/types";
import { groupStatusMeta } from "@/features/cod-remittance/statusMeta";
import { formatCourierDisplay, formatCurrency, formatDate } from "@/lib/utils";

const COLOR = "#168594";

// ── Types ──
interface AdvanceStats {
  totalIssued: number;
  totalRecovered: number;
  outstanding: number;
  overdueAmount: number;
  overdueCount: number;
  pendingCount: number;
  activeSellersCount: number;
  totalBankAdvance: number;
}

interface SellerRow {
  userId: string;
  sellerName: string;
  merchantId: string | null;
  creditLimit: number;
  pendingCod: number;
  negativeWalletBalance: number;
  outstanding: number;
  bankAdvance: number;
}

interface RegisterData {
  sellers: SellerRow[];
  totals: { pendingCod: number; negativeWalletBalance: number; outstanding: number; bankAdvance: number };
}

interface BankAdvanceRecord {
  _id: string;
  advanceId?: string;
  userId: { _id: string; name: string; businessName: string; email: string; merchantId: string };
  amount: number;
  recoveredAmount: number;
  bankReferenceNumber?: string;
  bankName?: string;
  ourBankName?: string;
  notes?: string;
  status: string;
  createdAt: string;
}

interface SellerOption { value: string; label: string }

// ── API ──
async function fetchStats(): Promise<{ stats: AdvanceStats }> {
  const { data } = await api.get<{ stats: AdvanceStats }>("/credit-billing/stats");
  return data;
}
async function fetchRegister(): Promise<RegisterData> {
  const { data } = await api.get<RegisterData>("/credit-billing/advance-register");
  return data;
}
async function fetchBankAdvances(page: number, limit: number): Promise<{ advances: BankAdvanceRecord[]; total: number }> {
  const { data } = await api.get("/credit-billing/bank-advances", { params: { page, limit } });
  return data;
}
async function postBankAdvance(payload: { userId: string; amount: number; bankReferenceNumber?: string; bankName?: string; ourBankName?: string; notes?: string }) {
  const { data } = await api.post("/credit-billing/bank-advances", payload);
  return data;
}
async function recoverBankAdvance(advanceId: string, payload: { remittanceIds: string[]; excessRemittanceIds?: string[]; excessAmount?: number; amount: number; notes?: string }) {
  const { data } = await api.post(`/credit-billing/bank-advances/${advanceId}/recover`, payload);
  return data;
}
async function searchSellers(search: string): Promise<SellerOption[]> {
  const { data } = await api.get<{ users: Array<{ id: string; businessName?: string | null; name?: string | null; email: string | null }> }>(
    "/users", { params: { search, limit: 20 } }
  );
  return (data.users ?? []).map(u => {
    const parts = [u.businessName, u.name].filter(Boolean);
    const display = parts.length > 0 ? parts.join(" · ") : (u.email || u.id);
    return { value: u.id, label: display };
  });
}

// ── Stat card (Theme-aware with solid base for both Light & Dark modes) ──
function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  color = COLOR,
  loading,
}: {
  label: string;
  value: string;
  sub: string;
  icon: LucideIcon;
  color?: string;
  loading?: boolean;
}) {
  const dotGrid = `radial-gradient(circle, ${color}33 1.2px, transparent 1.2px)`;
  return (
    <div
      className="group relative rounded-xl border border-border bg-background-elevated overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
      style={{
        backgroundColor: `${color}0`,
        boxShadow: `0 2px 10px ${color}18, 0 1px 3px ${color}10`
      }}
    >
      {/* Top accent line */}
      <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ backgroundColor: color }} />

      {/* Left dot-grid fade */}
      <div
        className="absolute left-0 top-0 bottom-0 w-20 pointer-events-none"
        style={{
          backgroundImage: dotGrid,
          backgroundSize: "10px 10px",
          WebkitMaskImage: "linear-gradient(to right, rgba(0,0,0,0.6) 0%, transparent 100%)",
          maskImage: "linear-gradient(to right, rgba(0,0,0,0.6) 0%, transparent 100%)",
        }}
      />
      {/* Right dot-grid fade */}
      <div
        className="absolute right-0 top-0 bottom-0 w-20 pointer-events-none"
        style={{
          backgroundImage: dotGrid,
          backgroundSize: "10px 10px",
          WebkitMaskImage: "linear-gradient(to left, rgba(0,0,0,0.6) 0%, transparent 100%)",
          maskImage: "linear-gradient(to left, rgba(0,0,0,0.6) 0%, transparent 100%)",
        }}
      />

      <div
        className="relative px-4 pt-4 pb-3.5"
        style={{ backgroundColor: `${color}0d` }}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-medium text-muted leading-tight">{label}</p>
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105"
            style={{
              backgroundColor: `${color}18`,
              border: `1.5px solid ${color}35`,
            }}
          >
            <Icon size={16} style={{ color }} />
          </div>
        </div>
        {loading ? (
          <div className="h-7 w-28 mt-2.5 rounded skeleton" />
        ) : (
          <div className="text-xl sm:text-2xl font-bold text-foreground leading-tight tracking-tight ">
            {value}
          </div>
        )}
        <p className="text-xs text-muted mt-1.5">{sub}</p>
      </div>
    </div>
  );
}

// ── Advance Management Item ──
function ManagementTile({
  icon: Icon,
  label,
  subtitle,
  path,
  onClick,
  isSoon = false,
}: {
  icon: LucideIcon;
  label: string;
  subtitle: string;
  path?: string;
  onClick?: () => void;
  isSoon?: boolean;
  index?: number;
}) {
  const navigate = useNavigate();
  const handleClick = () => {
    if (onClick) onClick();
    else if (path) navigate(path);
  };


  if (!isSoon) {
    return (
      <button
        type="button"
        onClick={handleClick}
        className="group relative flex items-center justify-between gap-3.5 w-full text-left px-4 py-3 rounded-2xl border border-[#eadbc4]/90 dark:border-[#38462b] bg-[#fffdf9] dark:bg-background-elevated hover:border-primary/40 hover:-translate-y-[1px] hover:shadow-[0_2px_8px_0_rgba(22,133,148,0.08)] shadow-[0_1px_3px_0_rgba(22,133,148,0.05)] transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        style={{
          background: "linear-gradient(10deg, var(--color-primary-bg) 0%, var(--color-bg-elevated) 120%)",
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          {/* Theme Icon Badge */}
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-all duration-200 group-hover:scale-105 group-hover:border-primary/50"
            style={{
              backgroundColor: "var(--color-primary-bg)",
              border: "1px solid var(--color-border-light)",
            }}
          >
            <Icon size={16} strokeWidth={2} className="text-primary transition-transform duration-200 group-hover:scale-110" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="block text-xs font-bold text-foreground tracking-tight leading-snug truncate transition-colors duration-150 group-hover:text-primary">
              {label}
            </span>
            <span className="block text-[10.5px] text-muted leading-tight truncate mt-0.5">
              {subtitle}
            </span>
          </div>
        </div>

        {/* Circular Arrow Button */}
        <div
          className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-primary transition-all duration-200 group-hover:scale-110 group-hover:bg-primary  "
          style={{ backgroundColor: "var(--color-primary-bg)" }}
        >
          <ArrowRight size={12} strokeWidth={2.2} className="transition-transform duration-200 group-hover:translate-x-0.5" />
        </div>
      </button>
    );
  }

  // If soon: light style
  return (
    <div
      className="relative flex items-center justify-between gap-2.5 w-full px-3.5 py-2.5 rounded-xl border border-[#c8d7b6]/60 dark:border-[#38462B] opacity-60 hover:opacity-80 transition-opacity duration-150 select-none cursor-not-allowed"
      style={{
        background: "var(--color-bg-elevated)",
      }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border border-[#c8d7b6]/50 dark:border-[#38462B]"
          style={{ backgroundColor: "var(--color-surface-muted)" }}
        >
          <Icon size={16} strokeWidth={1.8} className="text-muted/70" />
        </div>
        <div className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-foreground/75 tracking-tight leading-snug truncate">
            {label}
          </span>
          <span className="block text-[10.5px] text-muted/65 leading-tight truncate mt-0.5">
            {subtitle}
          </span>
        </div>
      </div>
      <span
        className="rounded-full px-2.5 py-0.5 text-[9px] font-medium tracking-wide shrink-0 border border-[#c8d7b6]/60 dark:border-[#38462B] text-muted/80"
        style={{ backgroundColor: "var(--color-surface-muted)" }}
      >
        Soon
      </span>
    </div>
  );
}

// ── Register table columns ──
const REGISTER_COLUMNS: ColumnsType<SellerRow & { isTotal?: boolean }> = [
  {
    title: "Seller", dataIndex: "sellerName", key: "sellerName",
    render: (name: string, row) => row.isTotal
      ? <span className="font-semibold text-foreground">Total</span>
      : <div><div className="font-medium text-foreground text-sm">{name}</div>{row.merchantId && <div className="text-xs text-muted">{row.merchantId}</div>}</div>,
  },
  {
    title: "Credit Limit", dataIndex: "creditLimit", key: "creditLimit", align: "right",
    render: (v: number, row) => <span className={row.isTotal ? "font-semibold" : "text-sm"}>{row.isTotal ? "—" : formatCurrency(v)}</span>,
  },
  {
    title: "Pending COD", dataIndex: "pendingCod", key: "pendingCod", align: "right",
    render: (v: number, row) => <span className={`${row.isTotal ? "font-semibold" : "text-sm"} text-amber-500`}>{formatCurrency(v)}</span>,
  },
  {
    title: "Bank Advance", dataIndex: "bankAdvance", key: "bankAdvance", align: "right",
    render: (v: number, row) => <span className={`${row.isTotal ? "font-semibold" : "text-sm"} text-blue-500`}>{formatCurrency(v)}</span>,
  },
  {
    title: "Negative Wallet Balance", dataIndex: "negativeWalletBalance", key: "negativeWalletBalance", align: "right",
    render: (v: number, row) => <span className={`${row.isTotal ? "font-semibold" : "text-sm"} text-red-500`}>{formatCurrency(v)}</span>,
  },
  {
    title: "Outstanding", dataIndex: "outstanding", key: "outstanding", align: "right",
    render: (v: number, row) => {
      const isNeg = v < 0;
      return <span className={`${row.isTotal ? "font-semibold" : "text-sm"} ${isNeg ? "text-red-600" : "text-orange-500"}`}>{formatCurrency(Math.abs(v))}{isNeg ? " (shortfall)" : ""}</span>;
    },
  },
];

// ── Bank Advance listing columns ──
function buildBaColumns(
  onRecover: (record: BankAdvanceRecord) => void,
  walletBalances: Record<string, number>,
): ColumnsType<BankAdvanceRecord> {
  return [
    {
      title: "Advance ID", dataIndex: "advanceId", key: "advanceId", width: 160,
      render: (v?: string, record?: BankAdvanceRecord) => (
        <div>
          {v ? <span className="text-xs font-mono text-primary font-medium">{v}</span> : <span className="text-xs text-muted">—</span>}
          <div className="text-xs text-muted">{formatDate(record!.createdAt)}</div>
        </div>
      ),
    },
    {
      title: "Seller", dataIndex: "userId", key: "seller",
      render: (u: BankAdvanceRecord["userId"]) => (
        <div>
          <div className="font-medium text-sm">{u?.businessName || u?.name || u?.email || "—"}</div>
          {u?.merchantId && <div className="text-xs text-muted">{u.merchantId}</div>}
        </div>
      ),
    },
    { title: "Amount", dataIndex: "amount", key: "amount", align: "right", render: (v: number) => <span className="text-sm font-medium">{formatCurrency(v)}</span> },
    {
      title: "Recovered", dataIndex: "recoveredAmount", key: "recoveredAmount", align: "right",
      render: (v: number) => <span className="text-sm text-green-600">{formatCurrency(v ?? 0)}</span>,
    },
    {
      title: "Wallet Balance", key: "walletBalance", align: "right",
      render: (_: unknown, record: BankAdvanceRecord) => {
        const uid = record.userId?._id;
        if (!uid || !(uid in walletBalances)) return <span className="text-xs text-muted">—</span>;
        const bal = walletBalances[uid];
        return <span className={`text-sm font-medium ${bal < 0 ? "text-red-500" : "text-foreground"}`}>{formatCurrency(bal)}</span>;
      },
    },
    { title: "Bank Ref", dataIndex: "bankReferenceNumber", key: "bankReferenceNumber", render: (v?: string) => <span className="text-sm">{v || "—"}</span> },
    {
      title: "Status", dataIndex: "status", key: "status",
      render: (v: string) => {
        const tagColor: Record<string, string> = { pending: "warning", partial: "processing", recovered: "success" };
        return <Tag color={tagColor[v] ?? "default"} className="capitalize">{v}</Tag>;
      },
    },
    { title: "Notes", dataIndex: "notes", key: "notes", render: (v?: string) => <span className="text-xs text-muted">{v || "—"}</span> },
    {
      title: "Action", key: "action", align: "right", fixed: "right", width: 100,
      render: (_: unknown, record: BankAdvanceRecord) =>
        record.status !== "recovered" ? (
          <button
            type="button"
            onClick={() => onRecover(record)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border border-amber-300 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors"
          >
            <RotateCcw size={11} /> Recover
          </button>
        ) : (
          <span className="text-xs text-green-600 font-medium">Recovered</span>
        ),
    },
  ];
}

export default function SellerAdvancesDashboardPage() {

  const location = useLocation();
  const [searchParams] = useSearchParams();

  const isFromFinance =
    location.state?.from === "finance" ||
    location.state?.from === "/finance" ||
    searchParams.get("from") === "finance";

  const backTo = isFromFinance ? "/finance" : "/seller-cod";
  const backLabel = isFromFinance ? "Finance Dashboard" : "Seller COD";
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [activeTable, setActiveTable] = useState<"register" | "bank" | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  // COD recovery modal state
  const [recoverTarget, setRecoverTarget] = useState<BankAdvanceRecord | null>(null);
  const [codPage, setCodPage] = useState(1);
  const [selectedCodIds, setSelectedCodIds] = useState<string[]>([]);
  const [expandedSettlements, setExpandedSettlements] = useState<string[]>([]);
  const [recoverNotes, setRecoverNotes] = useState("");

  const sellerId = typeof recoverTarget?.userId === "object" ? recoverTarget.userId._id : recoverTarget?.userId;

  const { data: codData, isLoading: codLoading } = useQuery({
    queryKey: ["cod-remittance", "settlements", sellerId, "pending", codPage],
    queryFn: () => codRemittanceApi.list({ userId: sellerId!, status: "pending", page: codPage, limit: 20 }),
    enabled: !!sellerId,
  });

  const recoverMutation = useMutation({
    mutationFn: ({ advanceId, payload }: { advanceId: string; payload: { remittanceIds: string[]; amount: number; notes?: string } }) =>
      recoverBankAdvance(advanceId, payload),
    onSuccess: (res) => {
      const settled = res.settlement?.settled ?? 0;
      message.success(`Bank advance recovery recorded. ${settled} COD remittance(s) marked settled.`);
      setRecoverTarget(null);
      setSelectedCodIds([]);
      setExpandedSettlements([]);
      setRecoverNotes("");
      queryClient.invalidateQueries({ queryKey: ["credit-billing"] });
      queryClient.invalidateQueries({ queryKey: ["cod-remittance"] });
      queryClient.invalidateQueries({ queryKey: ["wallets"] });
    },
    onError: () => message.error("Failed to recover bank advance"),
  });

  function openRecoverModal(record: BankAdvanceRecord) {
    setRecoverTarget(record);
    setSelectedCodIds([]);
    setExpandedSettlements([]);
    setCodPage(1);
    setRecoverNotes("");
  }

  function handleRecoverConfirm() {
    if (!recoverTarget) return;
    if (selectedCodIds.length === 0) {
      message.warning("Please select at least one COD order to recover");
      return;
    }
    const allOrdersList = (codData?.remittances ?? []).flatMap((s) => s.orders ?? []);
    const selectedOrders = allOrdersList.filter((o) => selectedCodIds.includes(o._id));
    const totalAmount = selectedOrders.reduce((sum, o) => sum + (o.remittableAmount || 0), 0);
    const outstanding = Math.max(0, recoverTarget.amount - (recoverTarget.recoveredAmount ?? 0));

    // Split orders into advance-covering vs excess
    let accumulated = 0;
    const excessIds: string[] = [];
    for (const o of selectedOrders) {
      const amt = o.remittableAmount || 0;
      if (accumulated >= outstanding) {
        excessIds.push(o._id);
      } else {
        accumulated += amt;
      }
    }
    const excessAmount = selectedOrders
      .filter((o) => excessIds.includes(o._id))
      .reduce((sum, o) => sum + (o.remittableAmount || 0), 0);

    recoverMutation.mutate({
      advanceId: recoverTarget._id,
      payload: {
        remittanceIds: selectedCodIds,
        ...(excessIds.length > 0 ? { excessRemittanceIds: excessIds, excessAmount } : {}),
        amount: Math.min(totalAmount, outstanding),
        notes: recoverNotes || undefined,
      },
    });
  }

  const settlements = codData?.remittances ?? [];
  const allOrders: CodRemittanceOrderItem[] = settlements.flatMap((s) => s.orders ?? []);
  const selectedCodIds_set = new Set(selectedCodIds);
  const selectedCodAmount = allOrders
    .filter((o) => selectedCodIds_set.has(o._id))
    .reduce((sum, o) => sum + (o.remittableAmount || 0), 0);

  function toggleOrderId(id: string, checked: boolean) {
    setSelectedCodIds((prev) => (checked ? [...prev, id] : prev.filter((x) => x !== id)));
  }

  function toggleSettlement(settlement: AdminCodSettlementItem, checked: boolean) {
    const pendingIds = (settlement.orders ?? []).filter((o) => o.status === "pending").map((o) => o._id);
    if (checked) {
      setSelectedCodIds((prev) => [...new Set([...prev, ...pendingIds])]);
    } else {
      const removeSet = new Set(pendingIds);
      setSelectedCodIds((prev) => prev.filter((id) => !removeSet.has(id)));
    }
  }

  function toggleAllSettlements(checked: boolean) {
    const allPendingIds = allOrders.filter((o) => o.status === "pending").map((o) => o._id);
    if (checked) {
      setSelectedCodIds(allPendingIds);
    } else {
      setSelectedCodIds([]);
    }
  }

  const allPendingIds = allOrders.filter((o) => o.status === "pending").map((o) => o._id);
  const allSelected = allPendingIds.length > 0 && allPendingIds.every((id) => selectedCodIds_set.has(id));
  const someSelected = !allSelected && allPendingIds.some((id) => selectedCodIds_set.has(id));

  const toggleTable = (tableKey: "register" | "bank") => {
    setActiveTable((prev) => {
      const next = prev === tableKey ? null : tableKey;
      if (next) {
        setTimeout(() => {
          tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 80);
      }
      return next;
    });
  };
  const [form] = Form.useForm();
  const [sellerOptions, setSellerOptions] = useState<SellerOption[]>([]);
  const [sellerSearching, setSellerSearching] = useState(false);
  const [baPage, setBaPage] = useState(1);
  const [baPageSize, setBaPageSize] = useState(20);
  const [regPage, setRegPage] = useState(1);
  const [regPageSize, setRegPageSize] = useState(20);
  const { data: statsData, isLoading: statsLoading } = useQuery({ queryKey: ["credit-billing", "stats"], queryFn: fetchStats });
  const { data: registerData, isLoading: registerLoading } = useQuery({ queryKey: ["credit-billing", "advance-register"], queryFn: fetchRegister });
  const { data: bankAdvanceData, isLoading: baLoading } = useQuery({ queryKey: ["credit-billing", "bank-advances", baPage, baPageSize], queryFn: () => fetchBankAdvances(baPage, baPageSize) });

  const advanceSellerIds = [...new Set((bankAdvanceData?.advances ?? []).map((a) => a.userId?._id).filter(Boolean) as string[])];
  const { data: walletBalances = {} } = useQuery<Record<string, number>>({
    queryKey: ["wallets", "by-advance-sellers", advanceSellerIds],
    queryFn: async () => {
      const results = await Promise.all(
        advanceSellerIds.map((uid) => walletsApi.getByUserId(uid).then((r) => ({ uid, balance: r.wallet.balance })).catch(() => null)),
      );
      return Object.fromEntries(results.filter(Boolean).map((r) => [r!.uid, r!.balance]));
    },
    enabled: advanceSellerIds.length > 0,
    staleTime: 60_000,
  });

  const createMutation = useMutation({
    mutationFn: postBankAdvance,
    onSuccess: () => {
      message.success("Bank advance recorded");
      setModalOpen(false);
      form.resetFields();
      queryClient.invalidateQueries({ queryKey: ["credit-billing"] });
    },
    onError: () => message.error("Failed to record bank advance"),
  });

  const s = statsData?.stats;
  const sellerRows = registerData?.sellers ?? [];
  const regTotals = registerData?.totals;

  const baColumns = buildBaColumns(openRecoverModal, walletBalances);

  useEffect(() => {
    if (!modalOpen) return;
    setSellerSearching(true);
    searchSellers("").then(setSellerOptions).finally(() => setSellerSearching(false));
  }, [modalOpen]);

  const handleSellerSearch = async (value: string) => {
    setSellerSearching(true);
    try { setSellerOptions(await searchSellers(value)); } finally { setSellerSearching(false); }
  };


  return (
    <div className="space-y-6">

      <Link
        to={backTo}
        className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors no-underline"
      >
        <ChevronLeft size={13} /> {backLabel}
      </Link>

      <PageHeader card={false} icon={HandCoins} title="Seller Advances" subtitle="Manage seller advances, approvals and COD recovery" />

      {/* ── Stats ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        <StatCard
          label="Total Advances Issued"
          value={formatCurrency(s?.totalIssued ?? 0)}
          sub="Sum of all sellers' credit limits"
          icon={HandCoins}
          color={COLOR}
          loading={statsLoading}
        />
        <StatCard
          label="Pending COD"
          value={formatCurrency(registerData?.totals.pendingCod ?? 0)}
          sub="Total pending COD remittances"
          icon={Banknote}
          color="#F59E0B"
          loading={registerLoading}
        />
        <StatCard
          label="Advance Outstanding"
          value={formatCurrency(registerData?.totals.negativeWalletBalance ?? 0)}
          sub="Total negative wallet balance"
          icon={AlertCircle}
          color="#3B82F6"
          loading={registerLoading}
        />
        <StatCard
          label="Pending Requests"
          value={String(s?.pendingCount ?? 0)}
          sub="Open statements"
          icon={FileText}
          color="#8B5CF6"
          loading={statsLoading}
        />
        <StatCard
          label="Negative Balance Sellers"
          value={String(s?.activeSellersCount ?? 0)}
          sub="Sellers with negative wallet balance"
          icon={Users}
          color="#EF4444"
          loading={statsLoading}
        />
        <StatCard
          label="Total Bank Advances"
          value={formatCurrency(s?.totalBankAdvance ?? 0)}
          sub="Direct bank disbursements"
          icon={Landmark}
          color="#0891B2"
          loading={statsLoading}
        />
      </div>

      {/* ── Advance Management (All 8 Items in One Card, Light/Dark Mode Perfect) ── */}
      <div
        className="rounded-2xl border border-border-light dark:border-[#38462B] p-3.5 sm:p-4 transition-all"
        style={{
          background: "linear-gradient(10deg, var(--color-primary-bg) 0%, var(--color-bg-elevated) 120%)",
        }}
      >
        <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-border-light dark:border-[#38462B]">
          <div className="w-1 h-3.5 rounded-full bg-primary" />
          <span className="text-xs font-bold uppercase tracking-wider text-primary">
            Advance Management
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {/* Row 1 */}
          <ManagementTile
            icon={Landmark}
            label="Bank Advance"
            subtitle="Record direct bank disbursement"
            onClick={() => toggleTable("bank")}
          />
          <ManagementTile
            icon={FileText}
            label="Seller-wise Advance Register"
            subtitle="Outstanding = Pending COD − Bank Advance − Negative Wallet Balance"
            onClick={() => toggleTable("register")}
          />

          {/* Row 2 */}
          <ManagementTile
            icon={BookOpen}
            label="Advance Ledger"
            subtitle="Track all advance transactions"
            path="/credit-billing"
          />
          <ManagementTile
            icon={FileCheck}
            label="Approval Queue"
            subtitle="Review pending advance requests"
            isSoon
          />

          {/* Row 3 */}
          <ManagementTile
            icon={RefreshCw}
            label="COD Recovery"
            subtitle="Auto-recovery from COD remittances"
            isSoon
          />
          <ManagementTile
            icon={BarChart3}
            label="Outstanding Balances"
            subtitle="Monitor seller credit & dues"
            isSoon
          />

          {/* Row 4 */}
          <ManagementTile
            icon={AlertTriangle}
            label="Overdue Alerts"
            subtitle="Critical threshold notifications"
            isSoon
          />
          <ManagementTile
            icon={Banknote}
            label="Bank Disbursement"
            subtitle="Direct payout & bank transfers"
            isSoon
          />

          {/* Row 5 */}
          <ManagementTile
            icon={IndianRupee}
            label="Advance Reports"
            subtitle="Download statements & analytics"
            isSoon
          />
        </div>
      </div>

      {/* ── Bottom Table View (Opens only when a card is clicked) ── */}
      <div ref={tableRef} className="scroll-mt-6">
        {activeTable === "register" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <div className="w-1 h-3.5 rounded-full bg-primary" />
                  <h2 className="text-sm font-semibold text-foreground">Seller-wise Advance Register</h2>
                </div>
                <p className="text-xs text-muted ml-3">Outstanding = Pending COD − Bank Advance − Negative Wallet Balance</p>
              </div>

            </div>
            <Table
              columns={REGISTER_COLUMNS}
              dataSource={sellerRows}
              rowKey="userId"
              loading={registerLoading}
              size="small"
              scroll={{ x: "max-content", y: 400 }}
              sticky
              pagination={{
                current: regPage,
                pageSize: regPageSize,
                total: sellerRows.length,
                showSizeChanger: true,
                pageSizeOptions: ["10", "20", "50"],
                showTotal: (total) => `${total} sellers`,
                onChange: (page, size) => { setRegPage(page); setRegPageSize(size); },
              }}
              summary={() => regTotals ? (
                <Table.Summary fixed>
                  <Table.Summary.Row>
                    <Table.Summary.Cell index={0}><span className="font-semibold text-foreground text-sm">Total</span></Table.Summary.Cell>
                    <Table.Summary.Cell index={1} align="right"><span className="font-semibold text-sm">—</span></Table.Summary.Cell>
                    <Table.Summary.Cell index={2} align="right"><span className="font-semibold text-sm text-amber-500">{formatCurrency(regTotals.pendingCod)}</span></Table.Summary.Cell>
                    <Table.Summary.Cell index={3} align="right"><span className="font-semibold text-sm text-blue-500">{formatCurrency(regTotals.bankAdvance)}</span></Table.Summary.Cell>
                    <Table.Summary.Cell index={4} align="right"><span className="font-semibold text-sm text-red-500">{formatCurrency(regTotals.negativeWalletBalance)}</span></Table.Summary.Cell>
                    <Table.Summary.Cell index={5} align="right">
                      <span className={`font-semibold text-sm ${regTotals.outstanding < 0 ? "text-red-600" : "text-orange-500"}`}>
                        {formatCurrency(Math.abs(regTotals.outstanding))}{regTotals.outstanding < 0 ? " (shortfall)" : ""}
                      </span>
                    </Table.Summary.Cell>
                  </Table.Summary.Row>
                </Table.Summary>
              ) : undefined}
            />
          </div>
        )}

        {activeTable === "bank" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <div className="w-1 h-3.5 rounded-full bg-primary" />
                  <h2 className="text-sm font-semibold text-foreground">Bank Advance Listing</h2>
                </div>
                <p className="text-xs text-muted ml-3">All direct bank disbursements to sellers</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white shadow-sm hover:opacity-90 transition-opacity bg-primary cursor-pointer border-none"
                >
                  <CirclePlus size={12} /> New Bank Advance
                </button>
              </div>
            </div>
            <Table
              columns={baColumns}
              dataSource={bankAdvanceData?.advances ?? []}
              rowKey="_id"
              loading={baLoading}
              size="small"
              scroll={{ x: "max-content", y: 400 }}
              sticky
              pagination={{
                current: baPage,
                pageSize: baPageSize,
                total: bankAdvanceData?.total ?? 0,
                showSizeChanger: true,
                pageSizeOptions: ["10", "20", "50"],
                showTotal: (total) => `${total} advances`,
                onChange: (page, size) => { setBaPage(page); setBaPageSize(size); },
              }}
            />
          </div>
        )}
      </div>

      {/* ── Bank Advance Modal ── */}
      <Modal
        title="Record Bank Advance"
        open={modalOpen}
        onCancel={() => { setModalOpen(false); form.resetFields(); }}
        onOk={() => form.submit()}
        okText="Record Advance"
        confirmLoading={createMutation.isPending}
        okButtonProps={{ className: "!bg-primary !border-primary" }}
      >
        <Form form={form} layout="vertical" onFinish={(values) => createMutation.mutate(values)} className="mt-4">
          <Form.Item name="userId" label="Seller" rules={[{ required: true, message: "Select a seller" }]}>
            <Select
              showSearch
              filterOption={false}
              placeholder="Search seller..."
              options={sellerOptions}
              loading={sellerSearching}
              onSearch={handleSellerSearch}
            />
          </Form.Item>
          <Form.Item name="amount" label="Bank Advance Amount (₹)" rules={[{ required: true, message: "Enter amount" }, { type: "number", min: 1, message: "Must be > 0" }]}>
            <InputNumber className="w-full" min={1} formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")} parser={(v) => v!.replace(/,/g, "") as any} />
          </Form.Item>
          <Form.Item name="bankReferenceNumber" label="UTR / Reference No.">
            <Input placeholder="e.g. SBIN0012345" />
          </Form.Item>
          <div className="grid grid-cols-2 gap-3">
            <Form.Item name="bankName" label="Seller Bank Name">
              <Input placeholder="Seller's receiving bank" />
            </Form.Item>
            <Form.Item name="ourBankName" label="Our Bank Name">
              <Input placeholder="SearchCraft's sending bank" />
            </Form.Item>
          </div>
          <Form.Item name="notes" label="Notes">
            <Input.TextArea rows={2} placeholder="Any additional info..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* ── COD Recovery Modal ── */}
      <Modal
        title={
          <div className="flex items-center gap-2">
            <RotateCcw size={16} className="text-amber-500" />
            <span>Recover Bank Advance via COD</span>
          </div>
        }
        open={!!recoverTarget}
        onCancel={() => { setRecoverTarget(null); setSelectedCodIds([]); setExpandedSettlements([]); setRecoverNotes(""); }}
        onOk={handleRecoverConfirm}
        okText={
          selectedCodIds.length > 0
            ? `Recover ${formatCurrency(Math.min(selectedCodAmount, Math.max(0, recoverTarget ? recoverTarget.amount - (recoverTarget.recoveredAmount ?? 0) : 0)))} · ${selectedCodIds.length} order(s)`
            : "Recover"
        }
        okButtonProps={{ className: "!bg-amber-500 !border-amber-500", disabled: selectedCodIds.length === 0 }}
        confirmLoading={recoverMutation.isPending}
        width={760}
      >
        {recoverTarget && (() => {
          const outstanding = Math.max(0, recoverTarget.amount - (recoverTarget.recoveredAmount ?? 0));
          const actualRecovery = Math.min(selectedCodAmount, outstanding);
          const excess = Math.max(0, selectedCodAmount - outstanding);
          return (
            <div className="space-y-4 mt-3">
              {/* Advance summary */}
              <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-surface-muted/50 border border-border-light text-xs">
                <div>
                  <p className="text-muted mb-0.5">Seller</p>
                  <p className="font-medium text-foreground">
                    {typeof recoverTarget.userId === "object"
                      ? recoverTarget.userId.businessName || recoverTarget.userId.name || recoverTarget.userId.email
                      : recoverTarget.userId}
                  </p>
                </div>
                <div>
                  <p className="text-muted mb-0.5">Advance Amount</p>
                  <p className="font-semibold text-foreground">{formatCurrency(recoverTarget.amount)}</p>
                </div>
                {/* <div>
                <p className="text-muted mb-0.5">Outstanding</p>
                <p className="font-semibold text-amber-500">{formatCurrency(outstanding)}</p>
              </div> */}
              </div>

              {/* Selection summary — normal case */}
              {selectedCodIds.length > 0 && excess === 0 && (
                <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs">
                  <span className="text-amber-700 dark:text-amber-400">
                    <span className="font-semibold">{selectedCodIds.length}</span> order(s) selected across settlements
                  </span>
                  <span className="font-bold text-amber-700 dark:text-amber-400">
                    Recovery amount: {formatCurrency(actualRecovery)}
                  </span>
                </div>
              )}

              {/* Warning — selected COD exceeds outstanding advance */}
              {selectedCodIds.length > 0 && excess > 0 && (
                <div className="rounded-lg border border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-900/20 p-3 text-xs space-y-2">
                  <div className="flex items-start gap-2">
                    <span className="text-orange-500 text-base leading-none mt-0.5">⚠</span>
                    <div className="space-y-1 flex-1">
                      <p className="font-semibold text-orange-700 dark:text-orange-400">Selected COD exceeds outstanding advance</p>
                      <p className="text-orange-600 dark:text-orange-300">
                        You selected <span className="font-semibold">{formatCurrency(selectedCodAmount)}</span> across {selectedCodIds.length} orders,
                        but the outstanding advance is only <span className="font-semibold">{formatCurrency(outstanding)}</span>.
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-orange-200 dark:border-orange-800">
                    <div className="rounded-md bg-orange-100 dark:bg-orange-900/30 px-2.5 py-1.5">
                      <p className="text-xs text-orange-500 mb-0.5">Applied to advance recovery</p>
                      <p className="font-bold text-orange-700 dark:text-orange-400">{formatCurrency(actualRecovery)}</p>
                      <p className="text-xs text-orange-400 mt-0.5">Advance will be fully recovered ✓</p>
                    </div>
                    <div className={`rounded-md px-2.5 py-1.5 border ${excess > 10000 ? "bg-purple-50 dark:bg-purple-900/20 border-purple-200 dark:border-purple-800" : "bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800"}`}>
                      <p className={`text-xs mb-0.5 ${excess > 10000 ? "text-purple-500" : "text-green-600"}`}>
                        Excess — {excess > 10000 ? "settled with bank" : "credited to wallet"}
                      </p>
                      <p className={`font-bold ${excess > 10000 ? "text-purple-700 dark:text-purple-400" : "text-green-700 dark:text-green-400"}`}>{formatCurrency(excess)}</p>
                      <p className={`text-xs mt-0.5 ${excess > 10000 ? "text-purple-400" : "text-green-500"}`}>
                        {excess > 10000 ? "Amount > ₹10,000 → settled_bank" : "Amount ≤ ₹10,000 → credited to wallet ✓"}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Settlement list */}
              <div className="rounded-lg border border-border-light overflow-hidden">
                {/* Header with global select-all */}
                <div className="flex items-center gap-3 px-3 py-2.5 bg-surface-muted/50 border-b border-border-light">
                  <Checkbox
                    checked={allSelected}
                    indeterminate={someSelected}
                    disabled={allPendingIds.length === 0 || codLoading}
                    onChange={(e) => toggleAllSettlements(e.target.checked)}
                  />
                  <span className="text-xs font-semibold text-muted uppercase tracking-wide flex-1">
                    Pending COD Settlements
                    {settlements.length > 0 && (
                      <span className="ml-2 font-normal normal-case text-muted/70">
                        ({settlements.length} group{settlements.length !== 1 ? "s" : ""} · {allPendingIds.length} pending orders)
                      </span>
                    )}
                  </span>
                  {selectedCodIds.length > 0 && (
                    <span className="text-xs text-amber-600 font-medium">{selectedCodIds.length} selected</span>
                  )}
                </div>

                {codLoading ? (
                  <div className="p-6 text-center text-xs text-muted">Loading COD settlements...</div>
                ) : settlements.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted">No pending COD settlements for this seller</div>
                ) : (
                  <div style={{ maxHeight: 380, overflowY: "auto" }}>
                    {settlements.map((settlement: AdminCodSettlementItem, sIdx) => {
                      const pendingOrders = (settlement.orders ?? []).filter((o) => o.status === "pending");
                      const settlementPendingIds = pendingOrders.map((o) => o._id);
                      const selectedInSettlement = settlementPendingIds.filter((id) => selectedCodIds_set.has(id)).length;
                      const allInSettlement = settlementPendingIds.length > 0 && selectedInSettlement === settlementPendingIds.length;
                      const someInSettlement = selectedInSettlement > 0 && !allInSettlement;
                      const isExpanded = expandedSettlements.includes(settlement._id);
                      const statusMeta = groupStatusMeta(settlement.status);

                      return (
                        <div key={settlement._id} className={sIdx < settlements.length - 1 ? "border-b border-border-light" : ""}>
                          {/* Settlement group row */}
                          <div className={`flex items-center gap-3 px-3 py-2.5 transition-colors ${isExpanded ? "bg-surface-muted/20" : "hover:bg-surface-muted/30"}`}>
                            <Checkbox
                              checked={allInSettlement}
                              indeterminate={someInSettlement}
                              disabled={settlementPendingIds.length === 0}
                              onChange={(e) => toggleSettlement(settlement, e.target.checked)}
                            />
                            {/* Expand/collapse button */}
                            <button
                              type="button"
                              onClick={() => setExpandedSettlements((prev) =>
                                isExpanded ? prev.filter((id) => id !== settlement._id) : [...prev, settlement._id]
                              )}
                              className={`w-5 h-5 flex-shrink-0 flex items-center justify-center rounded border transition-colors ${isExpanded ? "border-primary bg-primary/10 text-primary" : "border-border-light bg-background-elevated text-muted hover:border-primary hover:text-primary"
                                }`}
                              title={isExpanded ? "Collapse orders" : "Expand orders"}
                            >
                              {isExpanded ? <Minus size={10} strokeWidth={2.5} /> : <Plus size={10} strokeWidth={2.5} />}
                            </button>
                            {/* Settlement info grid */}
                            <div className="flex-1 min-w-0 grid grid-cols-4 gap-2 items-center text-xs">
                              <div>
                                <div className="font-semibold text-foreground">{settlement.collectedDateStr}</div>
                                {settlement.settlementId && (
                                  <div className="text-xs font-mono text-primary">{settlement.settlementId}</div>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {(settlement.couriers ?? []).slice(0, 2).map((c) => (
                                  <Tag key={c} bordered={false} className="text-xs m-0 px-1.5">{formatCourierDisplay(c)}</Tag>
                                ))}
                                {(settlement.couriers ?? []).length > 2 && (
                                  <Tag bordered={false} className="text-xs m-0 px-1.5">+{settlement.couriers.length - 2}</Tag>
                                )}
                              </div>
                              <div className="text-right">
                                <div className="font-medium tabular-nums">{formatCurrency(settlement.codAmount ?? 0)}</div>
                                <div className="text-xs text-muted flex items-center justify-end gap-0.5">
                                  <Package size={10} /> {settlement.ordersCount ?? 0} orders · {settlement.pendingCount ?? 0} pending
                                </div>
                              </div>
                              <div className="text-right">
                                <Tag color={statusMeta.color} bordered={false} className="m-0">{statusMeta.label}</Tag>
                              </div>
                            </div>
                          </div>

                          {/* Expanded orders table */}
                          {isExpanded && (
                            <div className="border-t border-border-light bg-surface-muted/20">
                              {(settlement.orders ?? []).length === 0 ? (
                                <div className="px-10 py-3 text-xs text-muted">No orders in this settlement</div>
                              ) : (
                                <table className="w-full text-xs border-collapse">
                                  <thead>
                                    <tr className="border-b border-border-light bg-background-elevated/80">
                                      <th className="px-3 py-2 w-8" />
                                      <th className="px-3 py-2 text-left font-semibold text-muted text-xs uppercase tracking-wider">Order ID / AWB</th>
                                      <th className="px-3 py-2 text-left font-semibold text-muted text-xs uppercase tracking-wider">Courier</th>
                                      <th className="px-3 py-2 text-right font-semibold text-muted text-xs uppercase tracking-wider">COD</th>
                                      <th className="px-3 py-2 text-right font-semibold text-muted text-xs uppercase tracking-wider">Remittable</th>
                                      <th className="px-3 py-2 text-center font-semibold text-muted text-xs uppercase tracking-wider">Status</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(settlement.orders ?? []).map((order: CodRemittanceOrderItem, oIdx) => {
                                      const isPending = order.status === "pending";
                                      const isSelected = selectedCodIds_set.has(order._id);
                                      return (
                                        <tr
                                          key={order._id}
                                          onClick={() => isPending && toggleOrderId(order._id, !isSelected)}
                                          className={`${oIdx < (settlement.orders ?? []).length - 1 ? "border-b border-border-light" : ""} ${isPending ? "cursor-pointer" : "opacity-60"} ${isSelected ? "bg-amber-50 dark:bg-amber-900/10" : isPending ? "hover:bg-surface-muted/40" : ""} transition-colors`}
                                        >
                                          <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                                            <Checkbox checked={isSelected} disabled={!isPending} onChange={(e) => toggleOrderId(order._id, e.target.checked)} />
                                          </td>
                                          <td className="px-3 py-2">
                                            <div className="font-medium text-foreground">{order.orderNumber}</div>
                                            <div className="text-muted font-mono text-xs">AWB: {order.awbNumber}</div>
                                            {order.utrNumber && <div className="text-xs text-muted font-mono">UTR: {order.utrNumber}</div>}
                                          </td>
                                          <td className="px-3 py-2">
                                            <Tag bordered={false} className="text-xs m-0">{formatCourierDisplay(order.courierPartner)}</Tag>
                                          </td>
                                          <td className="px-3 py-2 text-right tabular-nums font-medium">{formatCurrency(order.codAmount)}</td>
                                          <td className="px-3 py-2 text-right tabular-nums font-bold text-emerald-600">{formatCurrency(order.remittableAmount)}</td>
                                          <td className="px-3 py-2 text-center">
                                            <Tooltip title={order.status === "settled_bank" && order.bankSettledAt ? `Bank settled ${formatDate(order.bankSettledAt)}` : undefined}>
                                              <Tag color={order.status === "pending" ? "warning" : order.status === "credited" ? "success" : "purple"} bordered={false} className="text-xs m-0 capitalize">
                                                {order.status.replace("_", " ")}
                                              </Tag>
                                            </Tooltip>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Pagination */}
                {(codData?.pagination?.total ?? 0) > 20 && (
                  <div className="flex items-center justify-between px-3 py-2 border-t border-border-light bg-surface-muted/30 text-xs text-muted">
                    <span>Page {codPage} of {Math.ceil((codData?.pagination?.total ?? 0) / 20)} · {codData?.pagination?.total} settlement groups</span>
                    <div className="flex gap-2">
                      <button type="button" disabled={codPage <= 1} onClick={() => setCodPage((p) => p - 1)}
                        className="px-2.5 py-1 rounded border border-border-light hover:bg-background disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                        Previous
                      </button>
                      <button type="button" disabled={codPage >= Math.ceil((codData?.pagination?.total ?? 0) / 20)} onClick={() => setCodPage((p) => p + 1)}
                        className="px-2.5 py-1 rounded border border-border-light hover:bg-background disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">Notes (optional)</label>
                <Input
                  placeholder="Recovery notes..."
                  value={recoverNotes}
                  onChange={(e) => setRecoverNotes(e.target.value)}
                />
              </div>
            </div>
          );
        })()}
      </Modal>

    </div>
  );
}
