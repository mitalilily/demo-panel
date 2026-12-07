import { useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { regex } from "@/lib/constants";
import { useUpdatePanNumber } from "../queries";

interface PanNumberRowProps {
  panNumber?: string;
  /** A verified KYC goes back to review when the PAN changes — warn before saving. */
  verified: boolean;
}

export function PanNumberRow({ panNumber, verified }: PanNumberRowProps) {
  const updatePan = useUpdatePanNumber();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const startEditing = () => {
    setValue(panNumber || "");
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    const next = value.trim().toUpperCase();
    if (!regex.pan.test(next)) {
      setError("Enter the 10-character PAN, e.g. ABCDE1234F");
      return;
    }
    if (next === panNumber) {
      setEditing(false);
      return;
    }
    try {
      await updatePan.mutateAsync(next);
      toast.success(verified ? "PAN updated — sent to our team for re-verification" : "PAN updated");
      setEditing(false);
    } catch (err: any) {
      toast.error(err?.message || "Could not update PAN");
    }
  };

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <span className="font-semibold text-foreground">PAN:</span>
        {panNumber ? <span className="font-mono">{panNumber}</span> : <span className="italic">Not added</span>}
        <button
          type="button"
          onClick={startEditing}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
        >
          <Pencil className="w-3 h-3" />
          {panNumber ? "Edit" : "Add"}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-foreground">PAN:</span>
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value.toUpperCase());
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
          maxLength={10}
          placeholder="ABCDE1234F"
          autoFocus
          className="w-36 px-2.5 py-1 rounded-md border border-border-light bg-background font-mono text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
        <button
          type="button"
          onClick={save}
          disabled={updatePan.isPending}
          className="inline-flex items-center gap-1 px-3 py-1 rounded-md text-xs font-medium bg-primary text-white hover:bg-primary/90 disabled:opacity-50"
        >
          {updatePan.isPending && <Loader2 className="w-3 h-3 animate-spin" />}
          Save
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          disabled={updatePan.isPending}
          className="px-3 py-1 rounded-md text-xs font-medium text-muted hover:text-foreground hover:bg-surface-muted"
        >
          Cancel
        </button>
      </div>
      {error && <p className="text-xs text-error">{error}</p>}
      {verified && !error && (
        <p className="text-xs text-muted">
          Changing your PAN sends your KYC back to our team for a quick re-verification.
        </p>
      )}
    </div>
  );
}
