import { useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { regex } from "../../../../lib/constants";
import { useUpdateGstin } from "../queries";

interface GstinRowProps {
  gstin?: string;
  /** A verified KYC goes back to review when GSTIN changes — warn before saving. */
  verified: boolean;
}

export function GstinRow({ gstin, verified }: GstinRowProps) {
  const updateGstin = useUpdateGstin();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const startEditing = () => {
    setValue(gstin || "");
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    const next = value.trim().toUpperCase();
    if (!regex.gstin.test(next)) {
      setError("Enter a valid 15-character GSTIN, e.g. 22AAAAA0000A1Z5");
      return;
    }
    if (next === gstin) {
      setEditing(false);
      return;
    }
    try {
      await updateGstin.mutateAsync(next);
      toast.success(verified ? "GSTIN updated — sent to our team for re-verification" : "GSTIN updated");
      setEditing(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.message || "Could not update GSTIN");
    }
  };

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <span className="font-semibold text-foreground">GSTIN:</span>
        {gstin ? <span className="font-mono">{gstin}</span> : <span className="italic">Not added</span>}
        <button
          type="button"
          onClick={startEditing}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
        >
          <Pencil className="w-3 h-3" />
          {gstin ? "Edit" : "Add"}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-foreground">GSTIN:</span>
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
          maxLength={15}
          placeholder="22AAAAA0000A1Z5"
          autoFocus
          className="w-44 px-2.5 py-1 rounded-md border border-border-light bg-background font-mono text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
        <button
          type="button"
          onClick={save}
          disabled={updateGstin.isPending}
          className="inline-flex items-center gap-1 px-3 py-1 rounded-md text-xs font-medium bg-primary text-white hover:bg-primary/90 disabled:opacity-50"
        >
          {updateGstin.isPending && <Loader2 className="w-3 h-3 animate-spin" />}
          Save
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          disabled={updateGstin.isPending}
          className="px-3 py-1 rounded-md text-xs font-medium text-muted hover:text-foreground hover:bg-surface-muted"
        >
          Cancel
        </button>
      </div>
      {error && <p className="text-xs text-error">{error}</p>}
      {verified && !error && (
        <p className="text-xs text-muted">
          Changing your GSTIN sends your KYC back to our team for a quick re-verification.
        </p>
      )}
    </div>
  );
}
