import axios from 'axios';

export type Role = 'MANAGER' | 'TEAM_LEADER' | 'OPERATOR' | 'CUSTOMER';
export interface SessionUser { id: string; email: string; role: Role; permissions: string[]; }
interface AuthResponse { accessToken: string; user: SessionUser; }

const api = axios.create({ baseURL: '/api/v1', withCredentials: true });
let accessToken: string | undefined;
let refreshPromise: Promise<AuthResponse> | undefined;

api.interceptors.request.use((request) => {
  if (accessToken) request.headers.Authorization = `Bearer ${accessToken}`;
  return request;
});
api.interceptors.response.use((response) => response, async (error: unknown) => {
  if (!axios.isAxiosError(error) || error.response?.status !== 401 || error.config?.url?.includes('/auth/')) throw error;
  const request = error.config;
  if (!request || request.headers['x-auth-retry']) throw error;
  request.headers['x-auth-retry'] = 'true';
  const refreshed = await refresh();
  request.headers.Authorization = `Bearer ${refreshed.accessToken}`;
  return api(request);
});

export async function login(email: string, password: string) {
  const { data } = await api.post<AuthResponse>('/auth/login', { email, password });
  accessToken = data.accessToken;
  return data.user;
}
export async function refresh() {
  refreshPromise ??= api.post<AuthResponse>('/auth/refresh').then(({ data }) => {
    accessToken = data.accessToken;
    return data;
  }).finally(() => { refreshPromise = undefined; });
  return refreshPromise;
}
export async function logout() {
  try { await api.post('/auth/logout'); } finally { accessToken = undefined; }
}
export function clearAccessToken() { accessToken = undefined; }
export function getAccessToken() { return accessToken; }
export async function me() {
  const { data } = await api.get<SessionUser>('/auth/me');
  return data;
}
export async function bootstrapManager(email: string, password: string, setupToken: string) {
  const { data } = await api.post('/auth/bootstrap', { email, password, setupToken });
  return data as { id: string; email: string; role: Role };
}
export { api };
