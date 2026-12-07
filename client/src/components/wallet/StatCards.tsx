import { motion } from "framer-motion";
import { CreditCard, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { Skeleton } from "@/components/common";

function StatCard({
  icon,
  iconBg,
  label,
  value,
  loading = false,
  index,
}: {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  value: string;
  loading?: boolean;
  index: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.08, duration: 0.3 }}
      className="flex items-center gap-3 p-4 rounded-xl border border-border-light bg-background-elevated"
    >
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}>
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted">{label}</p>
        {loading ? (
          <Skeleton className="h-5 w-24 mt-1 rounded" />
        ) : (
          <p className="text-base font-bold text-foreground truncate">{value}</p>
        )}
      </div>
    </motion.div>
  );
}

interface WalletStatCardsProps {
  balance: number | undefined;
  creditLimit?: number;
  usedCredit?: number;
  availableCredit?: number;
  balanceLoading: boolean;
}

export function WalletStatCards({
  balance,
  creditLimit = 0,
  usedCredit = 0,
  availableCredit = 0,
  balanceLoading,
}: WalletStatCardsProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 mb-6">
      <StatCard
        index={0}
        icon={<Wallet size={20} className="text-primary" />}
        iconBg="bg-primary/10"
        label="Wallet Balance"
        loading={balanceLoading}
        value={formatCurrency(balance ?? 0)}
      />
      <StatCard
        index={1}
        icon={<CreditCard size={20} className="text-primary" />}
        iconBg="bg-primary/10"
        label="Credit Limit"
        loading={balanceLoading}
        value={formatCurrency(creditLimit)}
      />
      <StatCard
        index={2}
        icon={<TrendingDown size={20} className="text-amber-600" />}
        iconBg="bg-amber-500/10"
        label="Used Credit"
        loading={balanceLoading}
        value={formatCurrency(usedCredit)}
      />
      <StatCard
        index={3}
        icon={<TrendingUp size={20} className="text-emerald-600" />}
        iconBg="bg-emerald-500/10"
        label="Available Credit"
        loading={balanceLoading}
        value={formatCurrency(availableCredit)}
      />

    </div>
  );
}
