import { useState, useRef } from "react";
import { Switch, Typography, message } from "antd";
import {
  CheckCircle2,
  XCircle,
  ShieldCheck,
  ShieldX,
  Info,
  ChevronDown,
  ChevronRight,
  Truck,
  Camera,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import {
  useServiceProviders,
  useUpdateProvider,
  useUploadBrandLogo,
} from "./queries";
import type { ProviderListItem } from "./types";
import ProviderCredentialsExpanded from "./components/ProviderCredentialsExpanded";

const { Text } = Typography;

// Brand groupings — order controls display order on page
const BRAND_GROUPS: { brand: string; logo: string; bg: string; fg: string; slugs: string[] }[] = [
  { brand: "Ekart", logo: "E", bg: "#2874f0", fg: "#ffffff", slugs: ["ekart", "ekart_1kg", "ekart_surface", "ekart_express"] },
  { brand: "Delhivery", logo: "D", bg: "#e31e24", fg: "#ffffff", slugs: ["delhivery", "delhivery_1kg", "delhivery_surface", "delhivery_express"] },
  { brand: "Shadowfax", logo: "SFX", bg: "#5f2eea", fg: "#ffffff", slugs: ["shadowfax", "shadowfax_1kg", "shadowfax_surface", "shadowfax_express"] },
  { brand: "Amazon Shipping", logo: "A", bg: "#ff9900", fg: "#111827", slugs: ["amazon", "amazon_1kg", "amazon_surface", "amazon_express"] },
  { brand: "F_BD", logo: "FB", bg: "#0f766e", fg: "#ffffff", slugs: ["fship", "fship_1kg", "fship_surface", "fship_express"] },
  { brand: "Xpressbees", logo: "XB", bg: "#f6c343", fg: "#111827", slugs: ["xpressbees", "xpressbees_1kg", "xpressbees_surface", "xpressbees_express"] },
  { brand: "N_XB", logo: "NX", bg: "#111827", fg: "#ffffff", slugs: ["nimbuspost", "nimbuspost_1kg", "nimbuspost_surface", "nimbuspost_express"] },
];

function BrandLogo({ logo, bg, fg, size = "md" }: { logo: string; bg: string; fg: string; size?: "sm" | "md" | "lg" }) {
  const sizeClass = size === "lg" ? "w-11 h-11 text-sm" : size === "sm" ? "w-7 h-7 text-xs" : "w-9 h-9 text-xs";
  return (
    <div
      className={`${sizeClass} rounded-xl flex items-center justify-center font-bold shrink-0`}
      style={{ backgroundColor: bg, color: fg }}
    >
      {logo}
    </div>
  );
}

function ProviderLogo({ provider }: { provider: ProviderListItem }) {
  const [imgError, setImgError] = useState(false);
  const [renderedUrl, setRenderedUrl] = useState<string | null>(null);
  const group = BRAND_GROUPS.find((g) => g.slugs.includes(provider.serviceProvider));

  if (provider.logoUrl !== renderedUrl) {
    setRenderedUrl(provider.logoUrl ?? null);
    if (imgError) setImgError(false);
  }

  const showImg = !!provider.logoUrl && !imgError;

  return (
    <div className="w-8 h-8 rounded-lg border border-border-light flex items-center justify-center shrink-0 overflow-hidden bg-background-elevated shadow-sm">
      {showImg ? (
        <img
          src={provider.logoUrl!}
          alt={provider.displayName}
          className="w-full h-full object-contain bg-white p-0.5"
          onError={() => setImgError(true)}
        />
      ) : group ? (
        <span
          className="w-full h-full flex items-center justify-center font-bold text-xs"
          style={{ backgroundColor: group.bg, color: group.fg }}
        >
          {group.logo}
        </span>
      ) : (
        <span className="w-full h-full flex items-center justify-center font-bold text-xs bg-surface-muted text-muted">
          {provider.displayName.slice(0, 2).toUpperCase()}
        </span>
      )}
    </div>
  );
}

function StatusBadge({ active }: { active: boolean }) {
  return active ? (
    <span className="badge-success inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-md whitespace-nowrap">
      <CheckCircle2 size={12} /> Active
    </span>
  ) : (
    <span className="badge-muted inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-md whitespace-nowrap">
      <XCircle size={12} /> Inactive
    </span>
  );
}

function CredentialBadge({ configured }: { configured: boolean }) {
  return configured ? (
    <span className="badge-success inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-md whitespace-nowrap">
      <ShieldCheck size={12} /> Configured
    </span>
  ) : (
    <span className="badge-muted inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-md whitespace-nowrap">
      <ShieldX size={12} /> Not set
    </span>
  );
}

interface ProviderRowProps {
  provider: ProviderListItem;
  expanded: boolean;
  onToggleExpand: () => void;
  onToggleStatus: (provider: ProviderListItem) => void;
  statusPending: boolean;
  isLast: boolean;
}

function ProviderRow({ provider, expanded, onToggleExpand, onToggleStatus, statusPending, isLast }: ProviderRowProps) {
  const isActive = provider.status === "active";
  return (
    <div className={!isLast ? "border-b border-border-light" : ""}>
      <div
        className="flex items-center gap-3 px-4 py-3 hover:bg-surface-muted/50 cursor-pointer transition-colors"
        onClick={onToggleExpand}
      >
        {/* Indent line */}
        <div className="w-4 shrink-0 flex justify-center">
          <div className="w-px h-full bg-border-light" />
        </div>

        <ProviderLogo provider={provider} />

        <div className="flex-1 min-w-0">
          <Text strong className="!text-foreground text-sm block leading-tight truncate">
            {provider.displayName}
          </Text>
          <Text className="text-muted text-xs">
            {provider.enabledCouriers} / {provider.totalCouriers} couriers
          </Text>
        </div>

        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <CredentialBadge configured={provider.b2c.configured} />
          <StatusBadge active={isActive} />
        </div>

        <Switch
          size="small"
          checked={isActive}
          onChange={(_checked, e) => {
            e.stopPropagation();
            onToggleStatus(provider);
          }}
          loading={statusPending}
          onClick={(_, e) => e.stopPropagation()}
        />

        <div className="text-muted shrink-0">
          {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </div>
      </div>

      {/* Mobile badges */}
      <div className="sm:hidden flex items-center gap-2 px-4 pb-2 pl-11">
        <CredentialBadge configured={provider.b2c.configured} />
        <StatusBadge active={isActive} />
      </div>

      {expanded && (
        <div className="px-4 pb-4 pt-1 pl-12 bg-surface-muted/30">
          <ProviderCredentialsExpanded provider={provider} />
        </div>
      )}
    </div>
  );
}

interface BrandSectionProps {
  brand: (typeof BRAND_GROUPS)[number];
  providers: ProviderListItem[];
  onToggleStatus: (provider: ProviderListItem) => void;
  onToggleBrand: (providers: ProviderListItem[], activate: boolean) => void;
  statusPending: boolean;
}

function BrandLogoWithUpload({
  brand,
  providers,
}: {
  brand: (typeof BRAND_GROUPS)[number];
  providers: ProviderListItem[];
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadLogo = useUploadBrandLogo();
  const [imgError, setImgError] = useState(false);
  const [renderedUrl, setRenderedUrl] = useState<string | null>(null);

  // Use logoUrl from any provider in this brand (they're all the same after upload)
  const logoUrl = providers.find((p) => p.logoUrl)?.logoUrl ?? null;

  // Reset error state whenever the URL changes (new upload → new ?v= timestamp)
  if (logoUrl !== renderedUrl) {
    setRenderedUrl(logoUrl);
    if (imgError) setImgError(false);
  }

  const showImg = !!logoUrl && !imgError;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Reset so same file can be re-selected
    e.target.value = "";
    setImgError(false);
    uploadLogo.mutate(
      { brandSlug: brand.slugs[0], file },
      { onError: () => message.error("Logo upload failed") },
    );
  }

  return (
    <div
      className="relative group shrink-0"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Logo display */}
      <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0 border border-border-light/60">
        {showImg ? (
          <img
            src={logoUrl!}
            alt={brand.brand}
            className="w-full h-full object-contain bg-white p-0.5"
            onError={() => setImgError(true)}
          />
        ) : (
          <BrandLogo logo={brand.logo} bg={brand.bg} fg={brand.fg} size="md" />
        )}
      </div>

      {/* Upload overlay — shows on hover */}
      <button
        type="button"
        title="Upload logo"
        onClick={() => fileRef.current?.click()}
        disabled={uploadLogo.isPending}
        className="absolute inset-0 rounded-xl bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
      >
        <Camera size={14} className="text-white" />
      </button>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />
    </div>
  );
}

function BrandSection({ brand, providers, onToggleStatus, onToggleBrand, statusPending }: BrandSectionProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (providers.length === 0) return null;

  const activeCount = providers.filter((p) => p.status === "active").length;
  const allActive = activeCount === providers.length;

  return (
    <div className="border border-border-light rounded-xl overflow-hidden">
      {/* Brand header */}
      <div
        className="flex items-center gap-3 px-4 py-3 bg-background-elevated cursor-pointer hover:bg-surface-muted/50 transition-colors"
        onClick={() => setCollapsed((c) => !c)}
      >
        <BrandLogoWithUpload brand={brand} providers={providers} />
        <div className="flex-1 min-w-0">
          <Text strong className="!text-foreground text-sm block">{brand.brand}</Text>
          <Text className="text-muted text-xs">
            {providers.length} account{providers.length !== 1 ? "s" : ""} · {activeCount} active
          </Text>
        </div>
        <Switch
          checked={allActive}
          onChange={(checked, e) => {
            e.stopPropagation();
            onToggleBrand(providers, checked);
          }}
          onClick={(_, e) => e.stopPropagation()}
          loading={statusPending}
        />
        <div className="text-muted shrink-0">
          {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
        </div>
      </div>

      {/* Provider rows */}
      {!collapsed && (
        <div className="bg-background">
          {providers.map((provider, idx) => (
            <ProviderRow
              key={provider.id}
              provider={provider}
              expanded={expandedId === provider.id}
              onToggleExpand={() => setExpandedId((id) => (id === provider.id ? null : provider.id))}
              onToggleStatus={onToggleStatus}
              statusPending={statusPending}
              isLast={idx === providers.length - 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function ServiceProvidersPage() {
  const { data, isLoading } = useServiceProviders();
  const updateProvider = useUpdateProvider();

  const providers = data?.providers ?? [];

  function handleStatusToggle(provider: ProviderListItem) {
    const activate = provider.status !== "active";
    updateProvider.mutate({
      id: provider.id,
      status: activate ? "active" : "inactive",
      isEnabled: activate,
    });
  }

  function handleBrandToggle(brandProviders: ProviderListItem[], activate: boolean) {
    const toChange = brandProviders.filter((p) => (p.status === "active") !== activate);
    toChange.forEach((p) =>
      updateProvider.mutate({
        id: p.id,
        status: activate ? "active" : "inactive",
        isEnabled: activate,
      }),
    );
  }

  // Group providers by brand; ungrouped providers go at the end
  const knownSlugs = new Set(BRAND_GROUPS.flatMap((g) => g.slugs));
  const ungrouped = providers.filter((p) => !knownSlugs.has(p.serviceProvider));

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Truck}
        title="Service Providers"
        subtitle="Manage courier integrations and API credentials"
        size="default"
        card={false}
      />

      <div className="flex items-center gap-2 text-sm text-muted bg-primary-bg border border-primary/10 rounded-lg px-3.5 py-2.5">
        <Info size={15} className="text-primary shrink-0" />
        <span>Click a provider row to expand and edit credentials. Toggle the switch to activate or deactivate a provider.</span>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="border border-border-light rounded-xl h-16 animate-pulse bg-surface-muted" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {BRAND_GROUPS.map((brand) => (
            <BrandSection
              key={brand.brand}
              brand={brand}
              providers={providers.filter((p) => brand.slugs.includes(p.serviceProvider))}
              onToggleStatus={handleStatusToggle}
              onToggleBrand={handleBrandToggle}
              statusPending={updateProvider.isPending}
            />
          ))}

          {ungrouped.length > 0 && (
            <BrandSection
              brand={{ brand: "Other", logo: "?", bg: "#6b7280", fg: "#ffffff", slugs: ungrouped.map((p) => p.serviceProvider) }}
              providers={ungrouped}
              onToggleStatus={handleStatusToggle}
              onToggleBrand={handleBrandToggle}
              statusPending={updateProvider.isPending}
            />
          )}
        </div>
      )}
    </div>
  );
}
