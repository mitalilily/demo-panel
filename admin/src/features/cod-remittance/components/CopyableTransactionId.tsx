import { useState } from "react";
import { Tooltip, message } from "antd";
import { Copy, Check } from "lucide-react";

export default function CopyableTransactionId({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(value);
    setCopied(true);
    message.success("Transaction ID copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Tooltip title={copied ? "Copied!" : "Click to copy"}>
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-border-light bg-surface-muted/60 hover:bg-surface-muted text-xs font-mono font-medium text-foreground hover:border-primary/40 hover:text-primary transition-all max-w-[155px] group cursor-pointer text-left"
      >
        <span className="truncate">{value}</span>
        {copied ? (
          <Check size={12} className="text-emerald-500 shrink-0" />
        ) : (
          <Copy size={12} className="text-muted group-hover:text-primary shrink-0 opacity-70 group-hover:opacity-100" />
        )}
      </button>
    </Tooltip>
  );
}
