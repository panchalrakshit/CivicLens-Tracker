import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import MapView from './components/MapView.jsx';
import { BarChart, CATEGORY_META, Donut, SeverityBadge } from './components/Charts.jsx';

const STATUSES = ['pending', 'in_progress', 'resolved'];

function useToast() {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, kind = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  return { toasts, push };
}

export default function App() {
  const [view, setView] = useState('dashboard');
  const [reports, setReports] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dark, setDark] = useState(() => localStorage.getItem('civiclens-theme') === 'dark');
  const [selected, setSelected] = useState(null);
  const [filters, setFilters] = useState({ category: '', status: '', search: '', min_severity: '' });
  const { toasts, push } = useToast();

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('civiclens-theme', dark ? 'dark' : 'light');
  }, [dark]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [r, s] = await Promise.all([api.reports(filters), api.stats()]);
      setReports(r); setStats(s); setError('');
    } catch (e) {
      setError(`Could not reach the backend (${e.message}). Is it running on port 8000?`);
    } finally { setLoading(false); }
  }, [filters]);

  useEffect(() => { refresh(); }, [refresh]);

  const urgent = useMemo(() => reports.filter((r) => r.severity >= 4 && r.status !== 'resolved').length, [reports]);

  async function changeStatus(report, status) {
    try {
      const updated = await api.patchReport(report.id, { status });
      setReports((rs) => rs.map((r) => (r.id === report.id ? updated : r)));
      setSelected(updated);
      push(`Report #${report.id} marked ${status.replace('_', ' ')}`);
      api.stats().then(setStats).catch(() => {});
    } catch (e) { push(e.message, 'error'); }
  }

  async function removeReport(report) {
    if (!window.confirm(`Delete report #${report.id} "${report.title}"?`)) return;
    try {
      await api.deleteReport(report.id);
      setSelected(null); push('Report deleted'); refresh();
    } catch (e) { push(e.message, 'error'); }
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand" onClick={() => setView('dashboard')}>
          <span className="logo">🔭</span>
          <div><strong>CivicLens</strong><small>Ahmedabad</small></div>
        </div>
        <nav>
          {[['dashboard', 'Dashboard'], ['report', 'Report Issue'], ['map', 'Map'], ['reports', 'All Reports']].map(([v, label]) => (
            <button key={v} className={view === v ? 'nav active' : 'nav'} onClick={() => setView(v)}>{label}</button>
          ))}
          <button className="nav icon-btn" onClick={() => setDark(!dark)} aria-label="Toggle dark mode">{dark ? '☀️' : '🌙'}</button>
        </nav>
      </header>

      <main>
        {error && <div className="alert error">⚠️ {error} <button onClick={refresh}>Retry</button></div>}

        {view === 'dashboard' && (
          <>
            <section className="hero">
              <div>
                <h1>See it. Snap it. <span className="grad">Fix Ahmedabad.</span></h1>
                <p>Upload a street photo — CivicLens AI identifies the issue, rates its severity,
                   pins it on the map and drafts a complaint to the Ahmedabad Municipal Corporation.</p>
                <button className="btn primary big" onClick={() => setView('report')}>📸 Report an issue</button>
              </div>
              <div className="hero-stats">
                <StatCard label="Total reports" value={stats?.total_reports ?? '—'} icon="📋" />
                <StatCard label="Pending" value={stats?.by_status?.pending ?? '—'} icon="⏳" />
                <StatCard label="Resolved" value={stats?.by_status?.resolved ?? '—'} icon="✅" />
                <StatCard label="Urgent (sev ≥ 4)" value={urgent} icon="🚨" />
              </div>
            </section>

            {loading ? <Skeleton /> : (
              <section className="grid-2">
                <div className="card"><h3>Issues by category</h3>
                  <BarChart data={stats?.by_category} colorFor={(k) => CATEGORY_META[k]?.color} /></div>
                <div className="card"><h3>Reports by status</h3><Donut data={stats?.by_status} /></div>
                <div className="card"><h3>Severity distribution</h3>
                  <BarChart data={Object.fromEntries(Object.entries(stats?.by_severity || {}).map(([k, v]) => [`Severity ${k}`, v]))} /></div>
                <div className="card">
                  <h3>Latest reports</h3>
                  {reports.slice(0, 5).map((r) => (
                    <button key={r.id} className="mini-row" onClick={() => setSelected(r)}>
                      <span>{CATEGORY_META[r.category]?.icon} {r.title}</span>
                      <SeverityBadge severity={r.severity} />
                    </button>
                  ))}
                  {reports.length === 0 && <Empty text="No reports yet. Be the first to report an issue." />}
                </div>
              </section>
            )}
          </>
        )}

        {view === 'report' && <ReportForm push={push} onDone={() => { refresh(); setView('reports'); }} />}

        {view === 'map' && (
          <section className="card">
            <h3>🗺️ Issue map — Ahmedabad</h3>
            <p className="muted">Click a pin for details. {reports.filter((r) => r.latitude != null).length} of {reports.length} reports have a location.</p>
            <MapView reports={reports} onSelect={setSelected} />
          </section>
        )}

        {view === 'reports' && (
          <section>
            <div className="toolbar card">
              <input placeholder="🔍 Search title, area…" value={filters.search}
                onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
              <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
                <option value="">All categories</option>
                {Object.entries(CATEGORY_META).map(([k, m]) => <option key={k} value={k}>{m.icon} {m.label}</option>)}
              </select>
              <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
                <option value="">All statuses</option>
                {STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
              </select>
              <select value={filters.min_severity} onChange={(e) => setFilters({ ...filters, min_severity: e.target.value })}>
                <option value="">Any severity</option>
                {[2, 3, 4, 5].map((s) => <option key={s} value={s}>Severity ≥ {s}</option>)}
              </select>
              {stats?.demo_reports > 0 && (
                <button className="btn ghost" onClick={async () => {
                  const r = await api.clearDemo(); push(`Cleared ${r.deleted_demo_reports} demo reports`); refresh();
                }}>Clear demo data ({stats.demo_reports})</button>
              )}
            </div>
            {loading ? <Skeleton /> : reports.length === 0 ? (
              <Empty text="No reports match these filters." />
            ) : (
              <div className="report-grid">
                {reports.map((r) => (
                  <article key={r.id} className="card report-card" onClick={() => setSelected(r)}>
                    {r.image_url
                      ? <img src={api.imageUrl(r.image_url)} alt={r.title} />
                      : <div className="img-placeholder">{CATEGORY_META[r.category]?.icon}</div>}
                    <div className="report-body">
                      <div className="row-between">
                        <span className="chip" style={{ '--chip': CATEGORY_META[r.category]?.color }}>
                          {CATEGORY_META[r.category]?.label}</span>
                        <span className={`status ${r.status}`}>{r.status.replace('_', ' ')}</span>
                      </div>
                      <h4>{r.title} {r.is_demo && <span className="demo-tag">DEMO</span>}</h4>
                      <p className="muted">📍 {r.area || 'Ahmedabad'} · {new Date(r.created_at).toLocaleDateString('en-IN')}</p>
                      <div className="row-between">
                        <SeverityBadge severity={r.severity} />
                        <span className="muted">{Math.round(r.confidence * 100)}% confidence</span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <footer>CivicLens Ahmedabad · MCA Final Semester Project · AI-assisted civic issue reporting
        {stats?.demo_reports > 0 && ' · Demo reports are marked DEMO and can be cleared from All Reports.'}</footer>

      {selected && (
        <ReportDetail report={selected} onClose={() => setSelected(null)}
          onStatus={changeStatus} onDelete={removeReport} push={push} />
      )}
      <div className="toasts">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.message}</div>)}</div>
    </div>
  );
}

function StatCard({ label, value, icon }) {
  return <div className="stat card"><span className="stat-icon">{icon}</span>
    <div><strong>{value}</strong><small>{label}</small></div></div>;
}
function Skeleton() { return <div className="grid-2">{[1, 2, 3, 4].map((i) => <div key={i} className="card skeleton" />)}</div>; }
function Empty({ text }) { return <div className="empty">🌤️<p>{text}</p></div>; }

function ReportForm({ push, onDone }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [prediction, setPrediction] = useState(null);
  const [busy, setBusy] = useState('');
  const [drag, setDrag] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', area: '', latitude: '', longitude: '', category_override: '' });
  const inputRef = useRef(null);

  async function chooseFile(f) {
    if (!f) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) { push('Please choose a JPEG, PNG or WebP image.', 'error'); return; }
    if (f.size > 8 * 1024 * 1024) { push('Image is larger than 8 MB.', 'error'); return; }
    setFile(f); setPreview(URL.createObjectURL(f)); setPrediction(null);
    setBusy('predict');
    try { setPrediction(await api.predict(f)); }
    catch (e) { push(e.message, 'error'); }
    finally { setBusy(''); }
  }

  function useLocation() {
    if (!navigator.geolocation) { push('Geolocation is not supported by this browser.', 'error'); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((f) => ({ ...f, latitude: pos.coords.latitude.toFixed(6), longitude: pos.coords.longitude.toFixed(6) }));
        push('Location captured 📍');
      },
      () => push('Could not get your location. Enter coordinates manually.', 'error'),
    );
  }

  async function submit(e) {
    e.preventDefault();
    if (!file) { push('Please add a photo first.', 'error'); return; }
    setBusy('submit');
    try {
      await api.createReport({ file, ...form });
      push('Report submitted successfully 🎉');
      onDone();
    } catch (err) { push(err.message, 'error'); }
    finally { setBusy(''); }
  }

  const meta = prediction ? CATEGORY_META[prediction.category] : null;
  return (
    <section className="report-layout">
      <form className="card" onSubmit={submit}>
        <h2>📸 Report a civic issue</h2>
        <div className={`dropzone ${drag ? 'drag' : ''}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); chooseFile(e.dataTransfer.files[0]); }}>
          {preview ? <img src={preview} alt="Issue preview" /> : (
            <div><span className="dz-icon">🖼️</span><p><strong>Drag & drop</strong> a street photo here, or click to browse</p>
            <small>JPEG / PNG / WebP, up to 8 MB</small></div>
          )}
          <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden
            onChange={(e) => chooseFile(e.target.files[0])} />
        </div>
        {busy === 'predict' && <p className="muted pulse">🤖 Analysing photo…</p>}

        <label>Title (optional)<input value={form.title} placeholder="e.g. Big pothole near college gate"
          onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
        <label>Area / landmark<input value={form.area} placeholder="e.g. CG Road, Navrangpura"
          onChange={(e) => setForm({ ...form, area: e.target.value })} /></label>
        <label>Description<textarea rows="3" value={form.description}
          placeholder="Anything the authorities should know…"
          onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <div className="grid-2 tight">
          <label>Latitude<input inputMode="decimal" value={form.latitude} placeholder="23.0225"
            onChange={(e) => setForm({ ...form, latitude: e.target.value })} /></label>
          <label>Longitude<input inputMode="decimal" value={form.longitude} placeholder="72.5714"
            onChange={(e) => setForm({ ...form, longitude: e.target.value })} /></label>
        </div>
        <button type="button" className="btn ghost" onClick={useLocation}>📍 Use my current location</button>
        {prediction && (
          <label>Correct the category if AI got it wrong
            <select value={form.category_override} onChange={(e) => setForm({ ...form, category_override: e.target.value })}>
              <option value="">Keep AI prediction ({meta.label})</option>
              {Object.entries(CATEGORY_META).map(([k, m]) => <option key={k} value={k}>{m.icon} {m.label}</option>)}
            </select></label>
        )}
        <button className="btn primary big full" disabled={busy === 'submit' || !file}>
          {busy === 'submit' ? 'Submitting…' : 'Submit report'}</button>
      </form>

      <aside className="card result-panel">
        <h3>🤖 AI analysis</h3>
        {!prediction && <Empty text="Upload a photo and the AI result will appear here instantly." />}
        {prediction && (
          <div className="result-anim">
            <div className="result-head">
              <span className="result-icon" style={{ background: meta.color }}>{meta.icon}</span>
              <div><strong>{meta.label}</strong><small>{Math.round(prediction.confidence * 100)}% confidence</small></div>
              <SeverityBadge severity={prediction.severity} />
            </div>
            <div className="bars">
              {Object.entries(prediction.probabilities).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                <div className="bar-row" key={k}>
                  <span className="bar-label">{CATEGORY_META[k].label}</span>
                  <div className="bar-track"><div className="bar-fill" style={{ width: `${v * 100}%`, background: CATEGORY_META[k].color }} /></div>
                  <span className="bar-value">{Math.round(v * 100)}%</span>
                </div>
              ))}
            </div>
            <ul className="evidence">{prediction.evidence.map((e) => <li key={e}>🔎 {e}</li>)}</ul>
            <p className="muted small">Model source: <code>{prediction.model_source}</code>
              {prediction.model_source === 'heuristic-baseline' &&
                ' — baseline rules until the trained model is added (see ml/train.py).'}</p>
          </div>
        )}
      </aside>
    </section>
  );
}

function ReportDetail({ report, onClose, onStatus, onDelete, push }) {
  const meta = CATEGORY_META[report.category] || CATEGORY_META.other;
  function copyComplaint() {
    navigator.clipboard.writeText(report.complaint_text).then(
      () => push('Complaint copied to clipboard 📋'),
      () => push('Copy failed — select the text manually.', 'error'));
  }
  function downloadComplaint() {
    const blob = new Blob([report.complaint_text], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `civiclens-complaint-${report.id}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">✕</button>
        {report.image_url && <img className="modal-img" src={api.imageUrl(report.image_url)} alt={report.title} />}
        <h3>{meta.icon} {report.title} {report.is_demo && <span className="demo-tag">DEMO</span>}</h3>
        <p className="muted">📍 {report.area || 'Ahmedabad'}
          {report.latitude != null && ` (${report.latitude.toFixed(5)}, ${report.longitude.toFixed(5)})`}
          {' · '}{new Date(report.created_at).toLocaleString('en-IN')}</p>
        <div className="row-between wrap">
          <span className="chip" style={{ '--chip': meta.color }}>{meta.label}</span>
          <SeverityBadge severity={report.severity} />
          <span className="muted">{Math.round(report.confidence * 100)}% confidence · {report.model_source}</span>
        </div>
        {report.description && <p>{report.description}</p>}
        <label>Update status
          <select value={report.status} onChange={(e) => onStatus(report, e.target.value)}>
            {STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
          </select></label>
        <h4>✉️ Draft complaint to AMC</h4>
        <pre className="complaint">{report.complaint_text}</pre>
        <div className="row gap">
          <button className="btn primary" onClick={copyComplaint}>📋 Copy complaint</button>
          <button className="btn ghost" onClick={downloadComplaint}>⬇️ Download</button>
          <button className="btn danger" onClick={() => onDelete(report)}>🗑️ Delete</button>
        </div>
      </div>
    </div>
  );
}
