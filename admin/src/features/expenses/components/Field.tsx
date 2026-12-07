import type { ReactNode } from "react";

/** Label + control + error line, matching the admin-staff form layout. */
export default function Field({
  label,
  required,
  error,
  hint,
  className = "",
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <label className="text-xs font-medium text-muted block mb-1.5">
        {label} {required && <span className="text-error">*</span>}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-error mt-1">{error}</p>
      ) : (
        hint && <p className="text-xs text-muted mt-1">{hint}</p>
      )}
    </div>
  );
}
