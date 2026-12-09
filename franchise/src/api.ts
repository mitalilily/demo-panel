import axios from "axios";
export const api = axios.create({
  baseURL: "/api/franchise",
  withCredentials: true,
  timeout: 60000,
});
let token: string | null = null;
let refreshPromise: Promise<any> | null = null;
export function setToken(value: string | null) {
  token = value;
}
export function refresh() {
  if (!refreshPromise)
    refreshPromise = api
      .post("/auth/refresh")
      .then((r) => {
        setToken(r.data.accessToken);
        return r.data.partner;
      })
      .finally(() => {
        refreshPromise = null;
      });
  return refreshPromise;
}
api.interceptors.request.use((c) => {
  if (token) c.headers.Authorization = `Bearer ${token}`;
  return c;
});
api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const c = error.config;
    if (
      error.response?.status === 401 &&
      c &&
      !c.url?.startsWith("/auth/") &&
      !c.retried
    ) {
      c.retried = true;
      try {
        await refresh();
        return api(c);
      } catch {
        setToken(null);
        window.dispatchEvent(new Event("franchise-session-expired"));
      }
    }
    throw error;
  },
);
