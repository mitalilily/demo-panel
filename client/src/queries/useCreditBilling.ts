import { keepPreviousData, useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { creditBillingApi, type CreditStatementStatus } from "@/lib/creditBillingApi";

export const CREDIT_BILLING_KEY = ["credit-billing"];

export function useCreditSummary() {
  return useQuery({
    queryKey: [...CREDIT_BILLING_KEY, "summary"],
    queryFn: creditBillingApi.summary,
  });
}

export function useCreditStatements(params?: { status?: CreditStatementStatus; page?: number; limit?: number }) {
  return useQuery({
    queryKey: [...CREDIT_BILLING_KEY, "statements", params],
    queryFn: () => creditBillingApi.statements(params),
    placeholderData: keepPreviousData,
  });
}

export function useCreateCreditRazorpayOrder() {
  return useMutation({
    mutationFn: ({ statementId, amount }: { statementId: string; amount?: number }) =>
      creditBillingApi.createRazorpayOrder(statementId, amount),
  });
}

export function useVerifyCreditRazorpay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      statementId,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    }: {
      statementId: string;
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    }) =>
      creditBillingApi.verifyRazorpay(statementId, {
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: CREDIT_BILLING_KEY }),
  });
}

export function useBankAdvances(params?: { page?: number; limit?: number }) {
  return useQuery({
    queryKey: [...CREDIT_BILLING_KEY, "bank-advances", params],
    queryFn: () => creditBillingApi.bankAdvances(params),
    placeholderData: keepPreviousData,
  });
}
