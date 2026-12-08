import { useState } from "react";
import {
  CheckCircle2, BarChart3, Settings2, Loader2,
  TrendingUp, Users, BookOpen, ShieldCheck, ChevronLeft, ExternalLink, List,
  LayoutTemplate,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useWaSettings, useSaveWaSettings, useWaPerformance } from "./queries";
import { WA_STATUS_LABELS, WA_STATUSES, type WaStatus, type WhatsappMessage } from "./types";

function pct(n: number) { return `${n}%`; }

function fmtDate(d?: string) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function renderWaText(text: string) {
  return text.split("\n").map((line, i, arr) => {
    const segs = line.split(/(\*[^*]+\*)/g);
    return (
      <span key={i}>
        {segs.map((seg, j) =>
          seg.startsWith("*") && seg.endsWith("*")
            ? <strong key={j} className="font-semibold">{seg.slice(1, -1)}</strong>
            : <span key={j}>{seg}</span>
        )}
        {i < arr.length - 1 && <br />}
      </span>
    );
  });
}

const STATUS_STYLE: Record<WhatsappMessage["status"], string> = {
  sent:      "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  delivered: "bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300",
  read:      "bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300",
  failed:    "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300",
};

interface TemplatePreview {
  name: string;
  waStatus: WaStatus;
  label: string;
  trigger: string;
  color: string;
  body: string;
  buttons: Array<{ label: string; type: "url" | "list" }>;
}

const TEMPLATE_PREVIEWS: TemplatePreview[] = [
  {
    name: "pickup",
    waStatus: "pickup",
    label: "Order Picked Up",
    trigger: "Triggered when courier picks up the package",
    color: "#3B82F6",
    body: "Hi *Arjun*, your *Nike Air Max* from *Nike* has been picked up!\n\nYour order is now with our delivery partner and on its way to you.\n\nOrder ID: DP001\nCourier: Ekart | Tracking No: AWB123\nExpected Delivery: 26 Oct 2026\n\nTrack your order: /track?awb=AWB123\n\nWe will keep you updated every step of the way.",
    buttons: [],
  },
  {
    name: "out_for_delivery",
    waStatus: "out_for_delivery",
    label: "Out for Delivery",
    trigger: "Triggered when delivery partner is heading to buyer's address",
    color: "#F59E0B",
    body: "Hi *Arjun*, your *Nike Air Max* from *Nike* is arriving today!\n\nOur delivery partner is heading to your address. Please be available to receive your order.\n\nExpected By: 6:00 PM\nCourier: Ekart | Tracking No: AWB123\n\nTrack your order: /track?awb=AWB123\n\nOur team is here if you need any help.",
    buttons: [],
  },
  {
    name: "cod",
    waStatus: "cod_reminder",
    label: "COD Reminder",
    trigger: "Sent for Cash on Delivery orders when out for delivery",
    color: "#8B5CF6",
    body: "Hi *Arjun*, your *Nike Air Max* from *Nike* is arriving tomorrow!\n\nThis is a Cash on Delivery order. Please keep ₹499 ready at the time of delivery.\n\nExpected Delivery: 26 Oct 2026\nCourier: Ekart | Tracking No: AWB123\n\nIf you no longer wish to receive this order, please contact us at 9081301122 today to avoid a return charge.",
    buttons: [],
  },
  {
    name: "ndr",
    waStatus: "ndr",
    label: "Delivery Failed (NDR)",
    trigger: "Triggered when a delivery attempt fails",
    color: "#EF4444",
    body: "Hi *Arjun*, we could not deliver your *Nike Air Max* from *Nike* today.\n\nOur delivery partner visited your address but could not reach you.\n\nOrder ID: DP001\nAttempt Date: 25 Oct 2026\nReason: Customer not available\n\nPlease contact us at 9081301122 and we will arrange the next delivery attempt for you.",
    buttons: [],
  },
  {
    name: "action_required",
    waStatus: "action_required",
    label: "Action Required",
    trigger: "Sent when buyer needs to take immediate action to reschedule delivery",
    color: "#F97316",
    body: "Hi *Arjun*, your *Nike Air Max* from *Nike* needs your attention.\n\nWe attempted delivery but could not complete it. Please choose how you would like to proceed.\n\nOrder ID: DP001\nLast Attempt: 25 Oct 2026\n\nOur team is ready to assist you.",
    buttons: [
      { label: "Update Delivery Address", type: "url" },
      { label: "Reschedule Date & Time", type: "url" },
      { label: "See all options", type: "list" },
    ],
  },
  {
    name: "delivered",
    waStatus: "delivered",
    label: "Delivered",
    trigger: "Triggered when order is successfully delivered to buyer",
    color: "#10B981",
    body: "Hi *Arjun*, your *Nike Air Max* from *Nike* has been delivered!\n\nWe hope you love your order.\n\nOrder ID: DP001\nDelivered On: 25 Oct 2026\n\nIf you did not receive your parcel, please contact us at 9081301122 within 24 hours.",
    buttons: [],
  },
  {
    name: "rto_warning",
    waStatus: "rto_warning",
    label: "RTO Warning",
    trigger: "Sent when order is about to be returned to seller after failed attempts",
    color: "#DC2626",
    body: "Hi *Arjun*, your *Nike Air Max* from *Nike* is about to be returned.\n\nWe have made *3* delivery attempts and were unable to reach you. If we do not hear from you by *27 Oct 2026*, your order will be returned to the seller.\n\nOrder ID: DP001\n\nPlease contact us at 9081301122 before the deadline. We are ready to help you keep your order.",
    buttons: [],
  },
];

// ── WhatsApp message bubble ──

function WhatsappBubble({ body, buttons }: { body: string; buttons: TemplatePreview["buttons"] }) {
  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ background: "url(\"data:image/svg+xml,%3Csvg width='40' height='40' viewBox='0 0 40 40' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='%23c9e6b0' fill-opacity='0.4' fill-rule='evenodd'%3E%3Cpath d='M0 20L20 0 40 20 20 40z'/%3E%3C/g%3E%3C/svg%3E\"), #d9fdd3" }}
    >
      {/* Chat header */}
      <div className="flex items-center gap-2 px-3 py-2 bg-[#075E54]">
        <div className="flex h-7 w-7 items-center justify-center">
          <img
            src="/whatsapp.svg"
            alt="WhatsApp"
            className="h-7 w-7 object-contain"
          />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[12px] font-semibold text-white truncate">SearchCraft</p>
        </div>
        <span className="text-[9px] bg-[#25D366] text-white px-1.5 py-0.5 rounded-full font-medium">Official</span>
      </div>

      {/* Message area */}
      <div className="p-3 space-y-1">
        <div className="max-w-[90%]">
          {/* Bubble */}
          <div className="bg-white rounded-xl rounded-tl-none shadow-sm overflow-hidden">
            <div className="px-3 pt-2.5 pb-2">
              <p className="text-[12px] text-gray-800 leading-relaxed">
                {renderWaText(body)}
              </p>
              <p className="text-[9px] text-gray-400 text-right mt-1.5">10:30 AM ✓✓</p>
            </div>

            {/* Buttons inside bubble */}
            {buttons.length > 0 && (
              <div className="border-t border-gray-100">
                {buttons.map((btn, i) => (
                  <div
                    key={i}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2.5 cursor-pointer hover:bg-gray-50 transition-colors ${i > 0 ? "border-t border-gray-100" : ""}`}
                  >
                    {btn.type === "url"
                      ? <ExternalLink className="w-3.5 h-3.5 text-[#0073B3] shrink-0" />
                      : <List className="w-3.5 h-3.5 text-[#0073B3] shrink-0" />
                    }
                    <span className="text-[12px] font-medium text-[#0073B3]">{btn.label}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Template card ──

function TemplateCard({ tmpl, enabled }: { tmpl: TemplatePreview; enabled: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="bg-background-elevated border border-border-light rounded-xl overflow-hidden">
      <button
        onClick={() => setOpen((p) => !p)}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-background transition-colors text-left"
      >
        <div
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: tmpl.color }}
        />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-foreground">{tmpl.label}</p>
          <p className="text-xs text-muted mt-0.5 truncate">{tmpl.trigger}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {tmpl.buttons.length > 0 && (
            <span className="text-xs font-semibold bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-700 px-2 py-0.5 rounded-full">
              {tmpl.buttons.length} BUTTONS
            </span>
          )}
          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${enabled
            ? "bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 border border-green-200 dark:border-green-700"
            : "bg-gray-50 dark:bg-gray-900/20 text-gray-500 border border-gray-200 dark:border-gray-700"
            }`}>
            {enabled ? "ON" : "OFF"}
          </span>
          <span className={`text-muted transition-transform ${open ? "rotate-180" : ""} text-xs`}>▼</span>
        </div>
      </button>

      {open && (
        <div className="border-t border-border-light">
          <WhatsappBubble body={tmpl.body} buttons={tmpl.buttons} />
        </div>
      )}
    </div>
  );
}

// ── Templates tab ──

function TemplatesTab({ enabledStatuses }: { enabledStatuses: WaStatus[] }) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">
        Click any template to preview the exact message your buyers will receive. The example uses sample data — your brand name and order details are filled in automatically.
      </p>
      {TEMPLATE_PREVIEWS.map((tmpl) => (
        <TemplateCard
          key={tmpl.name}
          tmpl={tmpl}
          enabled={enabledStatuses.includes(tmpl.waStatus)}
        />
      ))}
    </div>
  );
}

// ── Landing screen ──

function LandingScreen({ onGetStarted }: { onGetStarted: () => void }) {
  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div className="bg-background-elevated border border-border-light rounded-2xl overflow-hidden">
        <div className="p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center gap-6">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-2">
              <div className="flex h-7 w-7 items-center justify-center">
                <img
                  src="/whatsapp.svg"
                  alt="WhatsApp"
                  className="h-7 w-7 object-contain"
                />
              </div>
              <h1 className="text-xl font-bold text-foreground">WhatsApp Notifications</h1>
            </div>
            <p className="text-sm text-muted leading-relaxed">
              Send real-time order tracking updates directly to your buyers via WhatsApp — straight to their phone.
            </p>
            <div className="mt-4 inline-flex items-center gap-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-lg px-3 py-2">
              <span className="text-lg font-bold text-amber-700 dark:text-amber-400">₹0.99</span>
              <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">per tracking message</span>
            </div>
          </div>
          <button
            onClick={onGetStarted}
            className="shrink-0 px-6 py-2.5 bg-[#25D366] hover:bg-[#1ebe5d] text-white font-semibold rounded-xl text-sm transition-colors"
          >
            Get Started
          </button>
        </div>
      </div>

      <div>
        <h2 className="text-xs font-bold text-muted uppercase tracking-wider mb-3">How it helps you</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            { icon: TrendingUp, title: "Reduce NDR Rate", desc: "Buyers who know when to expect delivery stay home and receive it." },
            { icon: Users, title: "Improved Brand Loyalty", desc: "Branded messages build buyer trust and repeat purchases." },
            { icon: BookOpen, title: "Personalized Communication", desc: "Buyer's name, product, and brand in every message — not generic alerts." },
            { icon: ShieldCheck, title: "Fewer Support Queries", desc: "Proactive updates eliminate 'where is my order?' calls." },
          ].map(({ icon: Icon, title, desc }) => (
            <div key={title} className="flex items-start gap-3 p-4 bg-background-elevated border border-border-light rounded-xl">
              <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                <Icon className="w-4 h-4 text-primary" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">{title}</p>
                <p className="text-xs text-muted mt-0.5 leading-relaxed">{desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      <p className="text-xs text-muted text-center">
        Messages are charged at ₹0.99 per message, deducted automatically from your SearchCraft wallet.
      </p>
    </div>
  );
}

// ── Bot Config tab ──

function BotConfigTab({ settings }: { settings: ReturnType<typeof useWaSettings>["data"] }) {
  const existing = settings?.settings;
  const [brandName, setBrandName] = useState(existing?.brandName ?? "");
  const [selected, setSelected] = useState<Set<WaStatus>>(
    new Set((existing?.enabledStatuses as WaStatus[]) ?? WA_STATUSES),
  );
  const save = useSaveWaSettings();

  const toggle = (s: WaStatus) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(s) ? next.delete(s) : next.add(s);
      return next;
    });

  const handleSave = async () => {
    await save.mutateAsync({
      brandName,
      enabledStatuses: [...selected],
      enabled: true,
    });
  };

  return (
    <div className="space-y-6">
      {/* Status selection */}
      <div className="bg-background-elevated border border-border-light rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-border-light">
          <h2 className="text-sm font-semibold text-foreground">Notification Triggers</h2>
          <p className="text-xs text-muted mt-0.5">Select the shipment events that send a WhatsApp message to your buyer.</p>
        </div>
        <div className="divide-y divide-border-light">
          {WA_STATUSES.map((s) => (
            <label key={s} className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-background transition-colors">
              <span className="text-sm text-foreground">{WA_STATUS_LABELS[s]}</span>
              <input
                type="checkbox"
                checked={selected.has(s)}
                onChange={() => toggle(s)}
                className="w-4 h-4 accent-primary rounded"
              />
            </label>
          ))}
        </div>
      </div>

      {/* Brand name */}
      <div className="bg-background-elevated border border-border-light rounded-xl p-4">
        <label className="block text-sm font-semibold text-foreground mb-1">
          Brand Name <span className="text-red-500">*</span>
        </label>
        <p className="text-xs text-muted mb-2">Shown inside every WhatsApp message, e.g. "your <em>Nike</em> order".</p>
        <input
          type="text"
          value={brandName}
          onChange={(e) => setBrandName(e.target.value)}
          placeholder="Enter your brand name"
          maxLength={60}
          className="w-full max-w-sm px-3 py-2 rounded-lg border border-border-light bg-background text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition"
        />
      </div>

      {/* Save */}
      <div className="flex items-center gap-3">
        <button
          onClick={handleSave}
          disabled={save.isPending || !brandName.trim()}
          className="flex items-center gap-2 px-5 py-2.5 bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-white font-semibold rounded-xl text-sm transition-colors"
        >
          {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
          {existing ? "Save Changes" : "Activate Now"}
        </button>
        {save.isSuccess && <span className="text-xs text-green-600 font-medium">Saved successfully</span>}
        {save.isError && <span className="text-xs text-red-500 font-medium">Save failed — please try again</span>}
      </div>
    </div>
  );
}

// ── Performance tab ──

function PerformanceTab() {
  const [page, setPage] = useState(1);
  const [orderId, setOrderId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const { data, isLoading } = useWaPerformance({ page, dateFrom: dateFrom || undefined, dateTo: dateTo || undefined, orderId: orderId || undefined });
  const stats = data?.stats;

  const STAT_CARDS = stats ? [
    { label: "Total Messages", value: stats.total.toString(), color: "text-foreground" },
    { label: "Sent", value: pct(stats.sentPct), color: "text-primary" },
    { label: "Delivered", value: pct(stats.deliveredPct), color: "text-amber-500" },
    { label: "Read", value: pct(stats.readPct), color: "text-green-500" },
    { label: "Failed", value: pct(stats.failedPct), color: "text-red-500" },
  ] : [];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {STAT_CARDS.map(({ label, value, color }) => (
          <div key={label} className="bg-background-elevated border border-border-light rounded-xl p-4 text-center">
            <div className={`text-2xl font-bold ${color}`}>{value}</div>
            <div className="text-xs text-muted mt-1 uppercase tracking-wide">{label}</div>
          </div>
        ))}
        {!stats && isLoading && (
          <div className="col-span-5 flex items-center justify-center py-8">
            <Loader2 className="w-5 h-5 animate-spin text-muted" />
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs text-muted mb-1">From</label>
          <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
            className="px-3 py-2 rounded-lg border border-border-light bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary" />
        </div>
        <div>
          <label className="block text-xs text-muted mb-1">To</label>
          <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
            className="px-3 py-2 rounded-lg border border-border-light bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary" />
        </div>
        <div>
          <label className="block text-xs text-muted mb-1">Order ID</label>
          <input type="text" placeholder="Search order ID…" value={orderId} onChange={(e) => { setOrderId(e.target.value); setPage(1); }}
            className="px-3 py-2 rounded-lg border border-border-light bg-background text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary" />
        </div>
        {(dateFrom || dateTo || orderId) && (
          <button onClick={() => { setDateFrom(""); setDateTo(""); setOrderId(""); setPage(1); }}
            className="text-xs text-muted hover:text-foreground underline pb-2">Reset</button>
        )}
      </div>

      {/* Table */}
      <div className="bg-background-elevated border border-border-light rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-light bg-background">
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase tracking-wide">Order ID</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase tracking-wide">Status</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase tracking-wide">Message</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase tracking-wide">Buyer</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase tracking-wide">Sent At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center">
                    <Loader2 className="w-5 h-5 animate-spin text-muted mx-auto" />
                  </td>
                </tr>
              ) : (data?.items.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center">

                    <div className="flex h-7 w-7 items-center justify-center">
                      <img
                        src="/whatsapp.svg"
                        alt="WhatsApp"
                        className="h-7 w-7 object-contain"
                      />
                    </div>
                    <p className="text-xs text-muted">No messages found</p>
                  </td>
                </tr>
              ) : (
                data?.items.map((msg) => (
                  <tr key={msg._id} className="hover:bg-background transition-colors">
                    <td className="px-4 py-3 text-xs font-mono font-semibold text-foreground">{msg.orderDisplayId}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS_STYLE[msg.status]}`}>
                        {msg.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs text-foreground font-medium capitalize">{msg.templateName.replace(/_/g, " ")}</p>
                      <p className="text-xs text-muted">{msg.buyerPhone}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs text-foreground truncate max-w-[140px]">{msg.productName || "—"}</p>
                      <p className="text-xs text-muted">{msg.buyerName || "—"}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted whitespace-nowrap">{fmtDate(msg.sentAt ?? msg.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {(data?.pagination?.pages ?? 0) > 1 && (
          <div className="px-4 py-3 border-t border-border-light flex items-center justify-between">
            <span className="text-xs text-muted">
              Page {data!.pagination.page} of {data!.pagination.pages} — {data!.pagination.total} messages
            </span>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1.5 text-xs rounded-lg border border-border-light text-foreground hover:bg-background disabled:opacity-40 transition-colors">Prev</button>
              <button disabled={page >= data!.pagination.pages} onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 text-xs rounded-lg border border-border-light text-foreground hover:bg-background disabled:opacity-40 transition-colors">Next</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main Page ──

type Tab = "config" | "templates" | "performance";

export default function WhatsappNotificationsPage() {
  const { data, isLoading } = useWaSettings();
  const [showSetup, setShowSetup] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("config");

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="w-6 h-6 animate-spin text-muted" />
      </div>
    );
  }

  const isActivated = data?.settings?.enabled || showSetup;
  const enabledStatuses = (data?.settings?.enabledStatuses as WaStatus[]) ?? [...WA_STATUSES];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Back link */}
      <Link to="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground transition-colors">
        <ChevronLeft className="w-4 h-4" />
        Settings
      </Link>

      {!isActivated ? (
        <LandingScreen onGetStarted={() => setShowSetup(true)} />
      ) : (
        <>
          {/* Header */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#25D366]/10 flex items-center justify-center shrink-0">
              <div className="flex h-7 w-7 items-center justify-center">
                <img
                  src="/whatsapp.svg"
                  alt="WhatsApp"
                  className="h-7 w-7 object-contain"
                />
              </div>
            </div>
            <div>
              <h1 className="text-lg font-bold text-foreground">WhatsApp Notifications</h1>
              <p className="text-xs text-muted">Manage WhatsApp order updates for your customers.</p>
            </div>
            {data?.settings?.enabled && (
              <span className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-green-600 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-700 px-3 py-1 rounded-full">
                <CheckCircle2 className="w-3.5 h-3.5" /> Active
              </span>
            )}
          </div>

          {/* Tabs */}
          <div className="flex gap-1 border-b border-border-light">
            {([
              { id: "config" as Tab, label: "Bot Config", icon: Settings2 },
              { id: "templates" as Tab, label: "Templates", icon: LayoutTemplate },
              { id: "performance" as Tab, label: "Performance", icon: BarChart3 },
            ]).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${activeTab === id
                  ? "border-primary text-primary"
                  : "border-transparent text-muted hover:text-foreground"
                  }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </div>

          {activeTab === "config" && <BotConfigTab settings={data} />}
          {activeTab === "templates" && <TemplatesTab enabledStatuses={enabledStatuses} />}
          {activeTab === "performance" && <PerformanceTab />}
        </>
      )
      }
    </div >
  );
}
