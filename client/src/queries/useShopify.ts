import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { shopifyApi, type GenerateTokenPayload } from "@/lib/shopifyApi";

export const SHOPIFY_STORES_QUERY_KEY = ["shopify", "stores"] as const;

export function useShopifyStores() {
  return useQuery({
    queryKey: SHOPIFY_STORES_QUERY_KEY,
    queryFn: shopifyApi.getStores,
    staleTime: 30_000,
  });
}

export function useGenerateShopifyToken() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: GenerateTokenPayload) => shopifyApi.generateToken(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: SHOPIFY_STORES_QUERY_KEY });
    },
  });
}

export function useDisconnectShopifyStore() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (storeId: string) => shopifyApi.disconnectStore(storeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: SHOPIFY_STORES_QUERY_KEY });
    },
  });
}
