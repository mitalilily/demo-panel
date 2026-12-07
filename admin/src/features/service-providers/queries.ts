import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { serviceProvidersApi } from "./api";
import type { ListProvidersResponse, ProviderCredentialsResponse } from "./types";

export const SP_LIST_KEY = ["service-providers"] as const;

export function useServiceProviders(page?: number, limit?: number) {
  return useQuery<ListProvidersResponse>({
    queryKey: [...SP_LIST_KEY, { page, limit }],
    placeholderData: keepPreviousData,
    queryFn: () => serviceProvidersApi.list({ page, limit }),
  });
}

export function useUpdateProvider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...payload
    }: {
      id: string;
      status?: "active" | "inactive";
      isEnabled?: boolean;
      b2bSameAsB2c?: boolean;
    }) => serviceProvidersApi.update(id, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SP_LIST_KEY });
    },
  });
}

export function useUpdateCredentials() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      type,
      credentials,
    }: {
      id: string;
      type: "b2c" | "b2b";
      credentials: Record<string, string>;
    }) => serviceProvidersApi.updateCredentials(id, type, credentials),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SP_LIST_KEY });
    },
  });
}

export function useProviderCredentials(id: string | null) {
  return useQuery<ProviderCredentialsResponse>({
    queryKey: ["service-providers", id, "credentials"],
    queryFn: () => serviceProvidersApi.getCredentials(id!),
    enabled: !!id,
    staleTime: 0,
  });
}

export function useEkartWebhooks(id: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["service-providers", id, "ekart-webhook"],
    queryFn: () => serviceProvidersApi.listEkartWebhooks(id!),
    enabled: !!id && enabled,
    staleTime: 0,
  });
}

export function useRegisterEkartWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => serviceProvidersApi.registerEkartWebhook(id),
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: ["service-providers", id, "ekart-webhook"] });
    },
  });
}

export function useUploadBrandLogo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ brandSlug, file }: { brandSlug: string; file: File }) =>
      serviceProvidersApi.uploadBrandLogo(brandSlug, file),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SP_LIST_KEY });
    },
  });
}
