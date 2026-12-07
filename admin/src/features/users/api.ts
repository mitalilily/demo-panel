import { api } from "@/lib/api";
import type {
  ListUsersResponse,
  UserListItem,
  ListTeamMembersResponse,
  CreateTeamMemberPayload,
  TeamMember,
  ResetPasswordResponse,
  UserSummary,
  SellerPricingResponse,
  SellerPricingPayload,
  SellerPricingImportRow,
  SellerPricingImportError,
  SellerCourierAccess,
  SellerCouriersResponse,
} from "./types";

export const usersApi = {
  list: async (params?: {
    search?: string;
    onboardingComplete?: string;
    isVerified?: string;
    isActive?: string;
    plan?: string;
    kycStatus?: string;
    page?: number;
    limit?: number;
    sortField?: string;
    sortOrder?: string;
  }): Promise<ListUsersResponse> => {
    const { data } = await api.get("/users", { params });
    return data as ListUsersResponse;
  },

  getById: async (id: string): Promise<{ user: UserListItem }> => {
    const { data } = await api.get(`/users/${id}`);
    return data as { user: UserListItem };
  },

  toggleActive: async (id: string): Promise<{ message: string }> => {
    const { data } = await api.patch(`/users/${id}/toggle-active`);
    return data as { message: string };
  },

  updatePlan: async (id: string, plan: string): Promise<{ message: string }> => {

    const { data } = await api.patch(`/users/${id}/plan`, { plan });
    return data as { message: string };
  },

  updateCodPayoutCycle: async (id: string, cycleId: string): Promise<{ message: string }> => {
    const { data } = await api.patch(`/users/${id}/cod-payout-cycle`, { cycleId });
    return data as { message: string };
  },

  // ── Team members ──

  listTeamMembers: async (id: string): Promise<ListTeamMembersResponse> => {
    const { data } = await api.get(`/users/${id}/team-members`);
    return data as ListTeamMembersResponse;
  },

  createTeamMember: async (
    id: string,
    payload: CreateTeamMemberPayload,
  ): Promise<{ member: TeamMember }> => {
    const { data } = await api.post(`/users/${id}/team-members`, payload);
    return data as { member: TeamMember };
  },

  deleteTeamMember: async (id: string, memberId: string): Promise<void> => {
    await api.delete(`/users/${id}/team-members/${memberId}`);
  },

  resetPassword: async (id: string): Promise<ResetPasswordResponse> => {
    const { data } = await api.post(`/users/${id}/reset-password`);
    return data as ResetPasswordResponse;
  },

  // ── Per-seller courier on/off ──

  listSellerCouriers: async (id: string): Promise<SellerCourierAccess[]> => {
    const { data } = await api.get<SellerCouriersResponse>(`/users/${id}/couriers`);
    return data.data.couriers;
  },

  setSellerCourierEnabled: async (
    id: string,
    courierId: string,
    enabled: boolean,
  ): Promise<{ message: string }> => {
    const { data } = await api.patch<{ message: string }>(`/users/${id}/couriers/${courierId}`, { enabled });
    return data;
  },

  // ── Custom (per-seller) pricing ──

  getSellerPricing: async (id: string): Promise<SellerPricingResponse> => {
    const { data } = await api.get(`/seller-pricing/${id}`);
    return data as SellerPricingResponse;
  },

  upsertSellerPricing: async (
    id: string,
    payload: SellerPricingPayload,
  ): Promise<{ message: string }> => {
    const { data } = await api.post(`/seller-pricing/${id}`, payload);
    return data as { message: string };
  },

  importSellerPricing: async (
    id: string,
    rows: SellerPricingImportRow[],
  ): Promise<{ saved: number; rowErrors: SellerPricingImportError[] }> => {
    // A 400 carries the per-row errors in its body, which the shared error
    // interceptor would drop — so accept it here and return the errors as data.
    const { data, status } = await api.post(
      `/seller-pricing/${id}/import`,
      { rows },
      { validateStatus: (s) => (s >= 200 && s < 300) || s === 400 },
    );
    if (status === 400) {
      const fallback = data?.error ?? data?.errors?.[0]?.msg ?? "The CSV could not be imported";
      return { saved: 0, rowErrors: data?.rowErrors ?? [{ row: 0, message: fallback }] };
    }
    return { saved: data.saved as number, rowErrors: [] };
  },

  toggleSellerPricing: async (id: string, pricingId: string): Promise<{ message: string }> => {
    const { data } = await api.patch(`/seller-pricing/${id}/${pricingId}/toggle`);
    return data as { message: string };
  },

  deleteSellerPricing: async (id: string, pricingId: string): Promise<void> => {
    await api.delete(`/seller-pricing/${id}/${pricingId}`);
  },

  // ── Summary ──

  getSummary: async (id: string): Promise<UserSummary> => {
    const { data } = await api.get(`/users/${id}/summary`);
    return data as UserSummary;
  },
};
