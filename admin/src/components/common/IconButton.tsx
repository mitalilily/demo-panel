import type { ReactNode } from "react";
import { Tooltip } from "antd";
import { Loader2 } from "lucide-react";

type Variant = "primary" | "default" | "danger";
type Size = "md" | "sm";

const VARIANT_CLASSES: Record<Variant, string> = {
  primary: "text-white bg-primary border-primary hover:bg-primary-hover shadow-sm hover:shadow-md",
  default: "text-foreground bg-background-elevated border-border-light hover:bg-surface-muted hover:border-primary/40",
  danger: "text-red-500 bg-background-elevated border-border-light hover:bg-red-500/10 hover:border-red-500/40",
};

const SIZE_CLASSES: Record<Size, string> = {
  md: "w-10 h-10 rounded-xl",
  sm: "w-8 h-8 rounded-lg",
};

interface IconButtonProps {
  icon: ReactNode;
  /** Shown as the hover tooltip and used as the accessible name. */
  label: string;
  onClick?: () => void;
  variant?: Variant;
  size?: Size;
  disabled?: boolean;
  loading?: boolean;
}

/** Square icon-only action button with a hover tooltip — the standard page/toolbar action style. */
export default function IconButton({
  icon,
  label,
  onClick,
  variant = "default",
  size = "md",
  disabled = false,
  loading = false,
}: IconButtonProps) {
  return (
    <Tooltip title={label}>
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        disabled={disabled || loading}
        className={`inline-flex shrink-0 items-center justify-center border transition-all disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]}`}
      >
        {loading ? <Loader2 size={size === "md" ? 18 : 15} className="animate-spin" /> : icon}
      </button>
    </Tooltip>
  );
}
