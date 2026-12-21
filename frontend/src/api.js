const BASE = import.meta.env.VITE_API_BASE || '';

async function handle(res) {
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body.detail) detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
    } catch { /* keep default */ }
    throw new Error(detail);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  health: () => fetch(`${BASE}/api/health`).then(handle),
  stats: () => fetch(`${BASE}/api/stats`).then(handle),
  reports: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null));
    return fetch(`${BASE}/api/reports?${qs}`).then(handle);
  },
  predict: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return fetch(`${BASE}/api/predict`, { method: 'POST', body: fd }).then(handle);
  },
  createReport: (form) => {
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => { if (v !== '' && v != null) fd.append(k, v); });
    return fetch(`${BASE}/api/reports`, { method: 'POST', body: fd }).then(handle);
  },
  patchReport: (id, patch) => fetch(`${BASE}/api/reports/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
  }).then(handle),
  deleteReport: (id) => fetch(`${BASE}/api/reports/${id}`, { method: 'DELETE' }).then(handle),
  clearDemo: () => fetch(`${BASE}/api/reports/demo`, { method: 'DELETE' }).then(handle),
  imageUrl: (path) => (path ? `${BASE}${path}` : ''),
};
