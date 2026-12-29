const BASE = import.meta.env.VITE_API_BASE || '';
const TIMEOUT_MS = 20000;
const AUTH_KEY = 'civiclens-auth';

export function loadAuth() {
  try {
    const v = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null');
    return v && v.token && v.user ? v : null;
  } catch { return null; }
}
export function saveAuth(auth) {
  try {
    if (auth) localStorage.setItem(AUTH_KEY, JSON.stringify(auth));
    else localStorage.removeItem(AUTH_KEY);
  } catch { /* storage blocked */ }
}

async function request(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const auth = loadAuth();
  const headers = { ...(options.headers || {}) };
  if (auth?.token) headers.Authorization = `Bearer ${auth.token}`;
  let res;
  try {
    res = await fetch(`${BASE}${path}`, { ...options, headers, signal: controller.signal });
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('Request timed out. Check the backend is running, then retry.');
    throw new Error('Could not reach the backend. Is it running on port 8000?');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) detail = typeof body.detail === 'string' ? body.detail : 'Invalid input — please check the form.';
    } catch { /* keep default */ }
    const err = new Error(detail);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  try { return await res.json(); } catch { throw new Error('Backend returned an unreadable response. Please retry.'); }
}

const qs = (params = {}) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== false));
const jsonPost = (path, body) => request(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

export const api = {
  health: () => request('/api/health'),
  register: (name, identifier, password) => jsonPost('/api/auth/register', { name, identifier, password }),
  login: (identifier, password) => jsonPost('/api/auth/login', { identifier, password }),
  adminLogin: (identifier, password) => jsonPost('/api/auth/admin-login', { identifier, password }),
  me: () => request('/api/auth/me'),
  myReports: () => request('/api/my/reports'),
  stats: () => request('/api/stats'),
  reports: (params = {}) => request(`/api/reports?${qs(params)}`),
  priorityQueue: (limit = 8) => request(`/api/priority-queue?limit=${limit}`),
  areaAnalytics: () => request('/api/analytics/areas'),
  duplicates: (category, latitude, longitude) =>
    request(`/api/reports/duplicates?${qs({ category, latitude, longitude })}`),
  history: (id) => request(`/api/reports/${id}/history`),
  feed: (params = {}) => request(`/api/feed?${qs(params)}`),
  support: (id, device_token) => jsonPost(`/api/reports/${id}/support`, { device_token }),
  unsupport: (id, device_token) => request(`/api/reports/${id}/support?${qs({ device_token })}`,
    { method: 'DELETE' }),
  comments: (id) => request(`/api/reports/${id}/comments`),
  addComment: (id, author_name, body) => jsonPost(`/api/reports/${id}/comments`, { author_name, body }),
  exportCsv: async (params = {}) => {
    const auth = loadAuth();
    const res = await fetch(`${BASE}/api/reports/export.csv?${qs(params)}`, {
      headers: auth?.token ? { Authorization: `Bearer ${auth.token}` } : {},
    });
    if (!res.ok) throw new Error(`Export failed (${res.status}). Authority login required.`);
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'civiclens-reports.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  },
  predict: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request('/api/predict', { method: 'POST', body: fd });
  },
  createReport: (form) => {
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => { if (v !== '' && v != null) fd.append(k, v); });
    return request('/api/reports', { method: 'POST', body: fd });
  },
  patchReport: (id, patch) => request(`/api/reports/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
  }),
  deleteReport: (id) => request(`/api/reports/${id}`, { method: 'DELETE' }),
  clearDemo: () => request('/api/reports/demo', { method: 'DELETE' }),
  imageUrl: (path) => (path ? `${BASE}${path}` : ''),
};
