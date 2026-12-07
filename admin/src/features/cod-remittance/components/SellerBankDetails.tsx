import { Alert, Spin, Tag, Tooltip, message } from "antd";
import { Copy, Landmark } from "lucide-react";
import { useAdminBankAccounts } from "@/features/bank-accounts/queries";
import type { BankAccount } from "@/features/bank-accounts/types";

interface Props {
  userId: string;
}

const STATUS_COLOR: Record<BankAccount["status"], string> = {
  approved: "green",
  pending: "orange",
  rejected: "red",
};

function CopyValue({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted">{label}</span>
      <Tooltip title="Click to copy">
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(value);
            message.success(`${label} copied`);
          }}
          className="inline-flex items-center gap-1 font-mono font-semibold text-foreground hover:text-primary transition-colors"
        >
          {value}
          <Copy size={11} className="text-muted" />
        </button>
      </Tooltip>
    </div>
  );
}

// Approved primary first, then other approved, then pending/rejected
function sortAccounts(accounts: BankAccount[]): BankAccount[] {
  const rank = (a: BankAccount) => (a.status === "approved" ? 0 : a.status === "pending" ? 2 : 3) - (a.isPrimary ? 1 : 0);
  return [...accounts].sort((a, b) => rank(a) - rank(b));
}

/** Seller payout accounts, shown while recording a direct bank settlement. */
export default function SellerBankDetails({ userId }: Props) {
  const { data: accounts, isLoading, isError, error } = useAdminBankAccounts(userId);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border-light bg-background-elevated p-3 text-xs text-muted">
        <Spin size="small" /> Loading seller bank details…
      </div>
    );
  }

  if (isError) {
    return (
      <Alert
        type="error"
        showIcon
        message="Could not load seller bank details"
        description={(error as Error)?.message || "You may not have permission to view bank accounts."}
      />
    );
  }

  const list = sortAccounts(accounts ?? []);
  const hasApproved = list.some((a) => a.status === "approved");

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
        <Landmark size={13} className="text-primary" />
        Seller Bank Details
      </div>

      {list.length === 0 && (
        <Alert type="warning" showIcon message="This seller has not added any bank account or UPI ID." />
      )}

      {list.length > 0 && !hasApproved && (
        <Alert type="warning" showIcon message="No approved bank account — verify details before paying." />
      )}

      {list.map((account) => (
        <div
          key={account._id}
          className={`rounded-lg border p-3 text-xs space-y-1.5 ${
            account.status === "approved" && account.isPrimary
              ? "border-primary/40 bg-primary/5"
              : "border-border-light bg-background-elevated"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground truncate">
              {account.accountHolderName}
              {account.type === "bank_account" && account.bankName ? ` · ${account.bankName}` : ""}
              {account.type === "upi" ? " · UPI" : ""}
            </span>
            <span className="flex items-center gap-1 shrink-0">
              {account.isPrimary && (
                <Tag color="blue" bordered={false} className="m-0">
                  Primary
                </Tag>
              )}
              <Tag color={STATUS_COLOR[account.status]} bordered={false} className="m-0 capitalize">
                {account.status}
              </Tag>
            </span>
          </div>

          {account.type === "bank_account" ? (
            <>
              <CopyValue label="Account No." value={account.accountNumber} />
              <CopyValue label="IFSC" value={account.ifscCode} />
              {account.branchName && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Branch</span>
                  <span className="text-foreground">{account.branchName}</span>
                </div>
              )}
              {account.accountType && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Account Type</span>
                  <span className="text-foreground capitalize">{account.accountType}</span>
                </div>
              )}
            </>
          ) : (
            <CopyValue label="UPI ID" value={account.upiId} />
          )}

          {account.status === "rejected" && account.rejectionReason && (
            <div className="text-red-500">Rejected: {account.rejectionReason}</div>
          )}
        </div>
      ))}
    </div>
  );
}
