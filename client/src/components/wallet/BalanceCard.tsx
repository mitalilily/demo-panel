import { motion } from "framer-motion";
import { Wallet } from "lucide-react";
import { formatCurrency } from "@/lib/utils";

interface BalanceCardProps {
  balance: number | undefined;
  creditLimit?: number;
  usedCredit?: number;
  availableBalance?: number;
  isLoading: boolean;
}

export function BalanceCard({
  balance,
  creditLimit = 0,
  usedCredit = 0,
  availableBalance,
  isLoading,
}: BalanceCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="lg:col-span-2 bg-gradient-to-br from-primary to-accent rounded-2xl p-6 text-white relative overflow-hidden"
    >
      <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full -translate-y-8 translate-x-8" />
      <div className="absolute bottom-0 left-0 w-24 h-24 bg-white/5 rounded-full translate-y-6 -translate-x-6" />
      <div className="relative">
        <div className="flex items-center gap-2 mb-1">
          <Wallet className="w-5 h-5 text-white/80" />
          <span className="text-sm font-medium text-white/80">Wallet Balance</span>
        </div>
        {isLoading ? (
          // Light pulse instead of the theme shimmer, which would clash with the gradient card
          <div className="h-9 w-44 mt-2 rounded-lg bg-white/20 animate-pulse" aria-label="Loading balance" />
        ) : (
          <p className="text-3xl font-bold mt-2">
            {balance != null ? formatCurrency(balance) : formatCurrency(0)}
          </p>
        )}
        <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg bg-white/10 p-2">
            <p className="text-white/65">Credit limit</p>
            {isLoading ? (
              <div className="h-4 w-16 mt-1 rounded bg-white/20 animate-pulse" />
            ) : (
              <p className="font-semibold">{formatCurrency(creditLimit)}</p>
            )}
          </div>
          <div className="rounded-lg bg-white/10 p-2">
            <p className="text-white/65">Available</p>
            {isLoading ? (
              <div className="h-4 w-16 mt-1 rounded bg-white/20 animate-pulse" />
            ) : (
              <p className="font-semibold">{formatCurrency(availableBalance ?? balance ?? 0)}</p>
            )}
          </div>
        </div>
        {!isLoading && usedCredit > 0 && (
          <p className="text-xs text-white/75 mt-3">Used credit: {formatCurrency(usedCredit)}</p>
        )}
      </div>
    </motion.div>
  );
}
