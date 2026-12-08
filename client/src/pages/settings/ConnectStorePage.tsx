import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  CheckCircle2,
  Link2,
  KeyRound,
  Copy,
  RefreshCw,
} from "lucide-react";
import { Modal, Input, Button, Tag } from "antd";
import { toast } from "sonner";
import { ChannelLogo } from "@/components/ChannelLogos";
import { shopifyApi } from "@/lib/shopifyApi";
import { CONNECTED_STORES_STORAGE_KEY } from "@/lib/constants";
import { useTheme } from "@/contexts/ThemeContext";
import { getThemeVarsStyle } from "@/theme";

export interface ChannelItem {
  id: string;
  name: string;
  category: "ecommerce" | "oms";
  domain: string;
  color: string;
  description: string;
  isAvailable: boolean;
  tag?: string;
  features: string[];
}

export interface ConnectedStore {
  id: string;
  channelId: string;
  channelName: string;
  storeName: string;
  storeUrl: string;
  connectedAt: string;
  pickupAddressId?: string;
  storeToken?: string;
}

const CHANNELS: ChannelItem[] = [
  {
    id: "shopify",
    name: "Shopify",
    category: "ecommerce",
    domain: "shopify.com",
    color: "#96BF48",
    description: "Sync unfulfilled orders automatically and push tracking AWBs back to Shopify.",
    isAvailable: true,
    tag: "Instant Connect",
    features: ["Real-time Order Sync", "Auto-Fulfillment & AWB Push", "COD / Prepaid Detection"],
  },
  {
    id: "woocommerce",
    name: "WooCommerce",
    category: "ecommerce",
    domain: "woocommerce.com",
    color: "#96588A",
    description: "Integrate with your WordPress WooCommerce store via REST API keys.",
    isAvailable: false,
    tag: "Coming Soon",
    features: ["REST API Sync", "Automated Tracking Notes", "Order Status Webhooks"],
  },
  {
    id: "unicommerce",
    name: "Unicommerce",
    category: "oms",
    domain: "unicommerce.com",
    color: "#FF6B00",
    description: "Enterprise multi-channel inventory, warehouse, and order management routing.",
    isAvailable: false,
    tag: "Coming Soon",
    features: ["Uniware ERP Bridge", "B2B/B2C Manifest Sync", "Multi-warehouse Routing"],
  },
  {
    id: "clickpost",
    name: "ClickPost",
    category: "oms",
    domain: "clickpost.ai",
    color: "#2B59FF",
    description: "Automated logistics tracking and courier aggregation management.",
    isAvailable: false,
    tag: "Coming Soon",
    features: ["Unified NDR Sync", "Real-time Tracking Feeds", "Multi-carrier Aggregation"],
  },
  {
    id: "omsguru",
    name: "OMS Guru",
    category: "oms",
    domain: "omsguru.com",
    color: "#0A84FF",
    description: "Omnichannel order management, barcode scanning, and multi-marketplace sync.",
    isAvailable: false,
    tag: "Coming Soon",
    features: ["Marketplace Order Pull", "Inventory Reconciliation", "Bulk Dispatch"],
  },
  {
    id: "amazon",
    name: "Amazon Channel",
    category: "ecommerce",
    domain: "amazon.in",
    color: "#FF9900",
    description: "Direct SP-API sync for Amazon Easy Ship, Self Ship, and marketplace seller orders.",
    isAvailable: false,
    tag: "Coming Soon",
    features: ["SP-API Direct Sync", "Self-Ship Order Import", "Automated Dispatch Confirms"],
  },
  {
    id: "vinculum",
    name: "Vinculum",
    category: "oms",
    domain: "vinculumgroup.com",
    color: "#E31B23",
    description: "Vin eRetail omnichannel retail ERP, warehouse, and cross-border fulfillment.",
    isAvailable: false,
    tag: "Coming Soon",
    features: ["Vin eRetail Sync", "B2B Bulk Invoicing", "WMS Inventory Locking"],
  },
];


export function ConnectStorePage() {
  const { mode } = useTheme();
  const [searchParams] = useSearchParams();
  const [activeFilter, setActiveFilter] = useState<"all" | "ecommerce" | "oms">("all");
  const [shopifyModalOpen, setShopifyModalOpen] = useState(false);

  // Load connected stores from localStorage initially, then sync with backend
  const [connectedStores, setConnectedStores] = useState<ConnectedStore[]>(() => {
    try {
      const saved = localStorage.getItem(CONNECTED_STORES_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Shopify form state
  const [storeUrl, setStoreUrl] = useState("");

  // SearchCraft Store Token (UUID) state
  const [generatedUuid, setGeneratedUuid] = useState<string>("");
  const [savingStore, setSavingStore] = useState(false);

  const fetchBackendStores = async () => {
    try {
      const stores = await shopifyApi.getStores();
      if (stores && Array.isArray(stores)) {
        const mapped = stores.map((s) => ({
          id: s._id,
          channelId: "shopify",
          channelName: "Shopify",
          storeName: s.storeName || s.shopDomain.split(".")[0],
          storeUrl: s.shopDomain,
          connectedAt: new Date(s.createdAt).toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          }),
          pickupAddressId: s.defaultPickupAddressId,
          storeToken: s.storeToken,
        }));
        setConnectedStores(mapped);
        localStorage.setItem(CONNECTED_STORES_STORAGE_KEY, JSON.stringify(mapped));
      }
    } catch {
      // Offline or local fallback
    }
  };

  useEffect(() => {
    fetchBackendStores();

    const status = searchParams.get("status");
    const shop = searchParams.get("shop");
    const message = searchParams.get("message");

    if (status === "success" && shop) {
      toast.success("Shopify Store Connected!", {
        description: `Successfully linked ${shop}. Orders will sync automatically.`,
      });
      fetchBackendStores();
    } else if (status === "error" && message) {
      toast.error("Shopify Connection Failed", { description: message });
    }
  }, [searchParams]);

  const filteredChannels = CHANNELS.filter((c) => {
    if (activeFilter === "all") return true;
    return c.category === activeFilter;
  });

  const handleOpenShopifyModal = () => {
    const existingShopify = connectedStores.find((s) => s.channelId === "shopify");
    if (existingShopify) {
      setStoreUrl(existingShopify.storeUrl.replace(/\.myshopify\.com$/, ""));
      setGeneratedUuid(existingShopify.storeToken || "");
    } else {
      setStoreUrl("");
      setGeneratedUuid("");
    }
    setShopifyModalOpen(true);
  };

  const handleGenerateUuid = () => {
    if (!storeUrl.trim()) {
      toast.error("Please enter your Shopify store URL");
      return;
    }
    const newUuid = crypto.randomUUID();
    setGeneratedUuid(newUuid);
    toast.success("SearchCraft Store Token (UUID) Generated!", {
      description: "Click 'Done & Save' to link and save your store in SearchCraft.",
    });
  };

  const handleSaveStore = async () => {
    if (!storeUrl.trim()) {
      toast.error("Please enter your Shopify store URL");
      return;
    }
    let cleanUrl = storeUrl.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!cleanUrl.includes(".")) cleanUrl = `${cleanUrl}.myshopify.com`;

    const tokenToSave = generatedUuid || crypto.randomUUID();

    setSavingStore(true);
    try {
      const res = await shopifyApi.saveStore({
        shopDomain: cleanUrl,
        storeToken: tokenToSave,
      });
      if (res?.storeToken) {
        setGeneratedUuid(res.storeToken);
      }
      toast.success("Shopify Store Saved Successfully!", {
        description: `Linked ${cleanUrl}. Store Token is active in SearchCraft.`,
      });
      await fetchBackendStores();
      setShopifyModalOpen(false);
    } catch (err: any) {
      toast.error("Failed to save store", {
        description: err.response?.data?.message || err.message,
      });
    } finally {
      setSavingStore(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      {/* Header & Back link */}
      <div>
        <Link
          to="/settings"
          className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-foreground transition-colors mb-3"
        >
          <ArrowLeft size={14} /> Back to Settings
        </Link>
      </div>

      {/* Connected Stores Section if any exist */}
      {connectedStores.length > 0 && (
        <div className="bg-background-elevated rounded-2xl border border-border-light p-5 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              Active Connected Stores ({connectedStores.length})
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {connectedStores.map((store) => (
              <div
                key={store.id}
                className="p-4 rounded-xl border border-border-light bg-background flex flex-col justify-between space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <ChannelLogo channelId={store.channelId || "shopify"} size={36} />
                    <div>
                      <div className="font-semibold text-sm text-foreground flex items-center gap-2">
                        {store.storeName}
                        <Tag color="green" className="text-xs leading-tight px-1.5 py-0.5">
                          ACTIVE
                        </Tag>
                      </div>
                      <div className="text-xs text-muted font-mono">{store.storeUrl}</div>
                    </div>
                  </div>
                  {/* <Button
                    danger
                    type="text"
                    size="small"
                    icon={<Trash2 size={14} />}
                    onClick={() => handleDisconnectStore(store.id, store.storeName)}
                  /> */}
                </div>

                {store.storeToken && (
                  <div className="px-3 py-2 rounded-lg bg-background-elevated border border-border-light flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs uppercase font-bold text-muted tracking-wider">SearchCraft Store Token (UUID)</div>
                      <div className="text-xs font-mono font-medium text-primary select-all truncate">{store.storeToken}</div>
                    </div>
                    <Button
                      size="small"
                      type="default"
                      className="text-xs shrink-0"
                      onClick={() => {
                        navigator.clipboard.writeText(store.storeToken!);
                        toast.success("Store Token copied to clipboard!");
                      }}
                    >
                      Copy
                    </Button>
                  </div>
                )}


              </div>
            ))}
          </div>
        </div>
      )}

      {/* Channel Filters */}
      <div className="flex items-center gap-2 border-b border-border-light pb-3">
        <button
          onClick={() => setActiveFilter("all")}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${activeFilter === "all"
              ? "bg-primary text-white shadow-sm"
              : "text-muted hover:text-foreground hover:bg-background-elevated"
            }`}
        >
          All Channels ({CHANNELS.length})
        </button>
        <button
          onClick={() => setActiveFilter("ecommerce")}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${activeFilter === "ecommerce"
              ? "bg-primary text-white shadow-sm"
              : "text-muted hover:text-foreground hover:bg-background-elevated"
            }`}
        >
          E-Commerce Stores
        </button>
        <button
          onClick={() => setActiveFilter("oms")}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${activeFilter === "oms"
              ? "bg-primary text-white shadow-sm"
              : "text-muted hover:text-foreground hover:bg-background-elevated"
            }`}
        >
          OMS & ERP Systems
        </button>
      </div>

      {/* Channels Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredChannels.map((channel) => {
          const isChannelConnected = connectedStores.some((s) => s.channelId === channel.id);

          return (
            <motion.div
              key={channel.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className={`rounded-2xl border p-5 flex flex-col justify-between transition-all ${
                isChannelConnected
                  ? "border-emerald-500/40 bg-background-elevated hover:shadow-md hover:border-emerald-500/60"
                  : channel.isAvailable
                  ? "border-primary/30 bg-background-elevated hover:shadow-md hover:border-primary/60"
                  : "border-border-light bg-background-elevated/60 opacity-90"
              }`}
            >
              <div>
                {/* Header with Logo and Tag */}
                <div className="flex items-center justify-between mb-3.5">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-background border border-border-light flex items-center justify-center p-1.5 shadow-xs">
                      <ChannelLogo channelId={channel.id} size={32} />
                    </div>
                    <div>
                      <h3 className="font-bold text-base text-foreground leading-snug">
                        {channel.name}
                      </h3>
                      <span className="text-xs text-muted uppercase tracking-wider font-medium">
                        {channel.category === "ecommerce" ? "E-Commerce" : "OMS / ERP"}
                      </span>
                    </div>
                  </div>

                  <Tag
                    color={isChannelConnected ? "green" : channel.isAvailable ? "blue" : "default"}
                    className="font-semibold text-xs px-2 py-0.5"
                  >
                    {isChannelConnected ? "Connected" : channel.tag}
                  </Tag>
                </div>

                {/* Description */}
                <p className="text-xs text-muted leading-relaxed mb-4">
                  {channel.description}
                </p>

                {/* Feature bullet list */}
                <div className="space-y-1.5 mb-5 pt-3 border-t border-border-light">
                  {channel.features.map((feature, idx) => (
                    <div key={idx} className="flex items-center gap-2 text-xs text-muted">
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isChannelConnected || channel.isAvailable ? "text-emerald-500" : "text-muted"
                        }`}
                      />
                      <span>{feature}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Action Button */}
              <div>
                {channel.isAvailable ? (
                  isChannelConnected ? (
                    <Button
                      type="default"
                      block
                      icon={<CheckCircle2 size={16} className="text-[#168594]" />}
                      // onClick={handleOpenShopifyModal}
                      className="font-semibold text-[#168594] dark:text-[#73C6CC] border-[#168594]/40 bg-[#168594]/10 dark:bg-[#168594]/20 hover:bg-[#168594]/20 hover:border-[#168594]"
                    >
                      Connected
                    </Button>
                  ) : (
                    <Button
                      type="primary"
                      block
                      icon={<Link2 size={16} />}
                      onClick={handleOpenShopifyModal}
                      className="font-medium bg-[#168594] hover:bg-[#435634] border-[#168594]"
                    >
                      Connect {channel.name}
                    </Button>
                  )
                ) : (
                  <Button
                    block
                    disabled
                    className="text-xs text-muted cursor-not-allowed bg-background"
                  >
                    Coming Soon
                  </Button>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Shopify Integration Modal */}
      <Modal
        title={
          <div data-theme={mode} style={getThemeVarsStyle(mode)} className="flex items-center gap-3 pt-1">
            <ChannelLogo channelId="shopify" size={28} />
            <div>
              <span className="font-bold text-lg block text-foreground">Connect Shopify Store</span>
              <span className="text-xs font-normal text-muted">
                Pair your store with the DEMO_PANEL app using a secure Store Token (UUID)
              </span>
            </div>
          </div>
        }
        open={shopifyModalOpen}
        onCancel={() => setShopifyModalOpen(false)}
        footer={null}
        width={540}
        destroyOnClose
      >
        <div data-theme={mode} style={getThemeVarsStyle(mode)} className="space-y-4 pt-3 pb-1">
          <div>
            <span className="block text-xs font-semibold text-foreground dark:text-gray-200 mb-1">
              Shopify Store URL <span className="text-red-500">*</span>
            </span>
            <Input
              placeholder="e.g. your-store-name"
              value={storeUrl}
              onChange={(e) => setStoreUrl(e.target.value)}
              addonAfter=".myshopify.com"
            />
            <span className="text-xs text-muted mt-1 block">
              Enter your store handle (e.g. <strong>your-store-name</strong>)
            </span>
          </div>

          {!generatedUuid ? (
            <div className="pt-1">
              <Button
                type="dashed"
                block
                size="large"
                onClick={handleGenerateUuid}
                className="font-medium text-[#168594] dark:text-[#73C6CC] border-[#168594]/50 dark:border-[#73C6CC]/50 hover:border-[#168594] dark:hover:border-[#73C6CC] hover:text-[#168594] dark:hover:text-[#73C6CC]"
                icon={<KeyRound size={16} />}
              >
                Generate SearchCraft Store Token (UUID)
              </Button>
            </div>
          ) : (
            <div className="space-y-1.5 pt-1">
              <label className="block text-xs font-semibold text-foreground dark:text-gray-200">
                SearchCraft Store Token (UUID)
              </label>
              <div className="flex items-center gap-2 p-2.5 rounded-xl border border-border-light bg-background-elevated">
                <span className="flex-1 font-mono text-xs font-semibold text-primary truncate select-all px-1">
                  {generatedUuid}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="text"
                    size="small"
                    icon={<Copy size={13} />}
                    onClick={() => {
                      navigator.clipboard.writeText(generatedUuid);
                      toast.success("Token copied to clipboard!");
                    }}
                    className="text-xs font-medium"
                  >
                    Copy
                  </Button>
                  <Button
                    type="text"
                    size="small"
                    icon={<RefreshCw size={13} />}
                    onClick={handleGenerateUuid}
                    className="text-xs text-muted hover:text-foreground"
                  >
                    Regenerate
                  </Button>
                </div>
              </div>
              <span className="text-xs text-muted block">
                Paste this token into the <strong>DEMO_PANEL</strong> app settings in your Shopify admin.
              </span>
            </div>
          )}

          {/* Modal Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-4 border-t border-border-light">
            <Button onClick={() => setShopifyModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="primary"
              loading={savingStore}
              onClick={handleSaveStore}
              className="font-medium bg-[#168594] hover:bg-[#435634] border-[#168594] text-white px-6 shadow-xs"
            >
              Done & Save
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
