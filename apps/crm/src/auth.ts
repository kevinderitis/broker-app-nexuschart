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
  if (isDemoSession()) {
    const code = (error.response?.data as any)?.code;
    if (code === 'DEMO_EXPIRED' || code === 'DEMO_REVOKED' || code === 'DEMO_SESSION_INVALID' || code === 'DEMO_DISABLED') {
      accessToken = undefined;
      setDemoSession(null);
      if (window.location.pathname !== '/login') window.location.replace('/login');
    }
    throw error;
  }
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
  try {
    if (isDemoSession()) { await api.post('/demo/access/logout').catch(() => undefined); }
    else { await api.post('/auth/logout'); }
  } finally { accessToken = undefined; setDemoSession(null); }
}
export function clearAccessToken() { accessToken = undefined; }
export function getAccessToken() { return accessToken; }
export function setAccessToken(token: string | undefined) { accessToken = token; }
export function isDemoSession() { return localStorage.getItem('nexus_demo') === '1'; }
export function setDemoSession(meta: { token: string; demoSessionId: string; name: string; kind: string; expiresAt: string | null; role?: string; email?: string } | null) {
  if (!meta) {
    localStorage.removeItem('nexus_demo');
    localStorage.removeItem('nexus_demo_meta');
    return;
  }
  localStorage.setItem('nexus_demo', '1');
  localStorage.setItem('nexus_demo_meta', JSON.stringify(meta));
}
export function getDemoMeta(): { token: string; demoSessionId: string; name: string; kind: string; expiresAt: string | null; role?: string; email?: string } | null {
  try { const raw = localStorage.getItem('nexus_demo_meta'); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
export async function me() {
  const { data } = await api.get<SessionUser>('/auth/me');
  return data;
}
export async function bootstrapManager(email: string, password: string, setupToken: string) {
  const { data } = await api.post('/auth/bootstrap', { email, password, setupToken });
  return data as { id: string; email: string; role: Role };
}
export { api };
