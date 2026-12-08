import { api } from "./api";

export interface ShopifyStoreItem {
  _id: string;
  userId: string;
  shopDomain: string;
  storeName?: string;
  isActive: boolean;
  defaultPickupAddressId?: string;
  storeToken?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GenerateTokenPayload {
  shopDomain: string;
  storeName?: string;
  defaultPickupAddressId?: string;
}

export interface GenerateTokenResponse {
  success: boolean;
  message: string;
  storeToken: string;
  shopDomain?: string;
  store?: ShopifyStoreItem;
}

export interface GetStoresResponse {
  success: boolean;
  stores: ShopifyStoreItem[];
}

export interface GetTokenResponse {
  success: boolean;
  storeToken: string;
  shopDomain?: string;
  storeName?: string;
  isNew?: boolean;
}

export const shopifyApi = {
  /** Fetch all connected Shopify stores for the current seller */
  getStores: async (): Promise<ShopifyStoreItem[]> => {
    const { data } = await api.get<GetStoresResponse>("/channels/shopify/stores");
    return data.stores || [];
  },

  /** Get active SearchCraft Store Token (UUID) for a shop */
  getToken: async (shop?: string): Promise<GetTokenResponse> => {
    const { data } = await api.get<GetTokenResponse>("/channels/shopify/token", {
      params: shop ? { shop } : undefined,
    });
    return data;
  },

  /** Generate or regenerate a fresh SearchCraft Store Token (UUID) */
  generateToken: async (payload: GenerateTokenPayload): Promise<GenerateTokenResponse> => {
    const { data } = await api.post<GenerateTokenResponse>("/channels/shopify/token/generate", payload);
    return data;
  },

  /** Update store settings (e.g. default warehouse, store name) */
  updateStore: async (id: string, payload: Partial<ShopifyStoreItem>): Promise<ShopifyStoreItem> => {
    const { data } = await api.patch<{ success: boolean; store: ShopifyStoreItem }>(
      `/channels/shopify/stores/${id}`,
      payload
    );
    return data.store;
  },

  /** Save / connect a Shopify store */
  saveStore: async (payload: { shopDomain: string; storeName?: string; defaultPickupAddressId?: string; storeToken?: string }): Promise<GenerateTokenResponse> => {
    const { data } = await api.post<GenerateTokenResponse>("/channels/shopify/stores", payload);
    return data;
  },

  /** Disconnect / deactivate a connected Shopify store */
  disconnectStore: async (id: string): Promise<void> => {
    await api.delete(`/channels/shopify/stores/${id}`);
  },
};
