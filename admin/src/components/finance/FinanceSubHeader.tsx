import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, type LucideIcon } from "lucide-react";
import { TitleCard } from "./FinanceCards";

/** Back link to the module dashboard plus the Finance-style title card. */
export default function FinanceSubHeader({
  backTo,
  backLabel,
  icon,
  title,
  subtitle,
  right,
}: {
  backTo: string;
  backLabel: string;
  icon: LucideIcon;
  title: string;
  subtitle: string;
  right?: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <button
        onClick={() => navigate(backTo)}
        className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors bg-transparent border-none cursor-pointer p-0"
      >
        <ChevronLeft size={13} /> {backLabel}
      </button>
      <TitleCard icon={icon} title={title} subtitle={subtitle} right={right} />
    </div>
  );
}
