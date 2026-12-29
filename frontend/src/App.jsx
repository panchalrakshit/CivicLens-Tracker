import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, loadAuth, saveAuth } from './api.js';
import MapView from './components/MapView.jsx';
import LocationPicker from './components/LocationPicker.jsx';
import { BarChart, CATEGORY_META, Donut, SeverityBadge } from './components/Charts.jsx';
import { ErrorBoundary, MagneticCursor, Reveal, useParallax } from './components/Effects.jsx';
import { CitizenFeed, CitizenHelp, MyReports, STATUS_LABEL, StatusProgress, timeAgo } from './components/Citizen.jsx';

const DRAFT_KEY = 'civiclens-report-draft';
const MY_KEY = 'civiclens-my-report-ids';
const NAME_KEY = 'civiclens-citizen-name';
const DEVICE_KEY = 'civiclens-device-token';
function deviceToken() {
  try {
    let t = localStorage.getItem(DEVICE_KEY);
    if (!t) { t = `device-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`; localStorage.setItem(DEVICE_KEY, t); }
    return t;
  } catch { return 'device-anonymous-1'; }
}
function loadMyIds() {
  try { const v = JSON.parse(localStorage.getItem(MY_KEY) || '[]'); return Array.isArray(v) ? v.filter(Number.isFinite) : []; }
  catch { return []; }
}
const safeDate = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN'); };
const ageLabel = (h) => (h == null ? '' : h < 1 ? 'just now' : h < 24 ? `${Math.round(h)}h old` : `${Math.round(h / 24)}d old`);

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
  const [auth, setAuth] = useState(loadAuth);
  const [guest, setGuest] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const user = auth?.user || null;
  const isAdmin = user?.role === 'admin';
  const [view, setView] = useState(() => (loadAuth() ? (loadAuth().user.role === 'admin' ? 'dashboard' : 'feed') : 'login'));
  const [reports, setReports] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [loader, setLoader] = useState(0);
  const [selected, setSelected] = useState(null);
  const [filters, setFilters] = useState({ category: '', status: '', search: '', min_severity: '', sort: 'priority', overdue_only: '' });
  const [queue, setQueue] = useState([]);
  const [areas, setAreas] = useState(null);
  const [myIds, setMyIds] = useState(loadMyIds);
  const [token] = useState(deviceToken);
  const authority = view === 'dashboard' || view === 'reports';
  const heroRef = useRef(null);
  useParallax(heroRef, 0.12);
  const { toasts, push } = useToast();

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setLoader(100); return undefined; }
    let v = 0;
    const t = setInterval(() => { v = Math.min(100, v + Math.ceil(Math.random() * 16)); setLoader(v); if (v >= 100) clearInterval(t); }, 90);
    return () => clearInterval(t);
  }, []);
  const go = (v) => { setView(v); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const adminNow = loadAuth()?.user?.role === 'admin';
      const [r, s, q, a] = await Promise.all([
        adminNow ? api.reports(filters).catch(() => []) : Promise.resolve([]),
        api.stats(),
        adminNow ? api.priorityQueue(6).catch(() => []) : Promise.resolve([]),
        adminNow ? api.areaAnalytics().catch(() => null) : Promise.resolve(null),
      ]);
      setReports(Array.isArray(r) ? r : []); setStats(s || null);
      setQueue(Array.isArray(q) ? q : []); setAreas(a); setError('');
    } catch (e) {
      setError(e.message || 'Could not reach the backend.');
    } finally { setLoading(false); }
  }, [filters]);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    if (!auth) return;
    api.me().then((me) => {
      if (me && me.id !== auth.user.id) { setAuth(null); saveAuth(null); setView('login'); }
    }).catch((e) => {
      if (e.status === 401) { setAuth(null); saveAuth(null); setAuthNotice('Session expired. Please log in again.'); setView('login'); }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onAuthed(data) {
    saveAuth(data); setAuth(data); setGuest(false); setAuthNotice('');
    setView(data.user.role === 'admin' ? 'dashboard' : 'feed');
    push(data.user.role === 'admin' ? 'Welcome, Authority Admin' : `Welcome, ${data.user.name}`);
    refresh();
  }
  function logout() {
    saveAuth(null); setAuth(null); setGuest(false); setMenuOpen(false);
    setView('login'); push('Logged out');
  }
  function requireLogin(action = 'do that') {
    if (user) return true;
    setAuthNotice(`Please log in to ${action}. Browsing the feed and map stays free.`);
    setView('login');
    return false;
  }
  function goGuarded(v) {
    if ((v === 'report' || v === 'my') && !requireLogin(v === 'report' ? 'report an issue' : 'see your reports')) return;
    if ((v === 'dashboard' || v === 'reports') && !isAdmin) {
      setAuthNotice('Authority area — use the secret Authority access on the login screen.');
      setView('login'); return;
    }
    go(v);
  }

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
      {loader < 100 && (
        <div className="loader" aria-hidden="true">
          <div><span className="micro" style={{ color: '#B8F135' }}>CivicLens Ahmedabad</span>
            <div className="count">{loader}<em>%</em></div></div>
          <span className="micro">Loading the city</span>
          <div className="loader-bar" style={{ width: `${loader}%` }} />
        </div>
      )}
      <MagneticCursor />
      <header className="topbar">
        <div className="brand" onClick={() => go('feed')} role="button" aria-label="CivicLens citizen feed">
          <span className="logo">◉</span>
          <div>CivicLens<small>Ahmedabad</small></div>
        </div>
        <nav className="desktop-nav" aria-label="Primary">
          {isAdmin ? (<>
            <button className={view === 'dashboard' ? 'active' : ''} onClick={() => go('dashboard')}>Dashboard</button>
            <button className={view === 'reports' ? 'active' : ''} onClick={() => go('reports')}>Triage</button>
            <button className={view === 'feed' ? 'active' : ''} onClick={() => go('feed')}>Citizen Feed</button>
          </>) : (<>
            <button className={view === 'feed' ? 'active' : ''} onClick={() => go('feed')}>Feed &amp; Map</button>
            <button className={view === 'my' ? 'active' : ''} onClick={() => goGuarded('my')}>My Reports</button>
            <button className={view === 'help' ? 'active' : ''} onClick={() => go('help')}>Help</button>
          </>)}
          <button className={view === 'report' ? 'active' : ''} onClick={() => goGuarded('report')}>Report</button>
        </nav>
        <div className="nav-actions">
          <button className="live-btn" onClick={() => go('feed')} aria-label="Live map status" title="Live">
            <span className="live-dot" /></button>
          <button className="pill dark nav-report" onClick={() => goGuarded('report')}>
            <Roll text="Report an issue" /></button>
          <button className="live-btn avatar-btn" onClick={() => go(user || guest ? 'profile' : 'login')}
            aria-label="Profile" title={user ? user.name : 'Log in'}>
            {user ? user.name.slice(0, 1).toUpperCase() : '👤'}</button>
          <button className="pill white" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}>
            <Roll text={menuOpen ? 'Close' : 'Menu'} /></button>
        </div>
      </header>
      {menuOpen && (
        <nav className="menu-overlay" aria-label="Main menu">
          {[['feed', 'Citizen Feed', 'Issues near you'], ['report', 'Report Issue', 'Snap · AI · Submit'],
            ['my', 'My Reports', 'Track your reports'], ['help', 'Help', 'How it works'],
            ...(isAdmin ? [['dashboard', 'Authority Dashboard', 'Priority · analytics'],
              ['reports', 'Authority Triage', 'Queue · export']] : []),
            ['profile', user ? `Profile · ${user.name}` : 'Log in', user ? user.role : 'Citizen account'],
          ].map(([v, label, sub], i) => (
            <button key={v} className="menu-card" style={{ animationDelay: `${i * 0.07}s` }} onClick={() => goGuarded(v)}>
              <span>{label}</span><small>{sub} ↗</small>
            </button>
          ))}
          <div className="menu-card live" style={{ animationDelay: '.3s' }}>
            <span><span className="live-dot" style={{ display: 'inline-block', marginRight: 12 }} />
              {stats?.total_reports ?? '—'} reports tracked · {urgent} urgent open</span>
            <small>Ahmedabad · Live</small>
          </div>
        </nav>
      )}

      <main>
        <div key={view} className="cinematic">
        {error && <div className="alert error">{error} <button onClick={refresh}>Retry</button></div>}

        {view === 'login' && (
          <AuthScreen notice={authNotice} push={push} onAuthed={onAuthed}
            onGuest={() => { setGuest(true); setAuthNotice(''); go('feed'); }} />
        )}
        {view === 'profile' && (
          <ProfileScreen user={user} guest={guest} stats={stats} urgent={urgent}
            onLogout={logout} onLogin={() => go('login')}
            onMy={() => goGuarded('my')} onFeed={() => go('feed')}
            onDashboard={() => goGuarded('dashboard')} />
        )}
        {view === 'feed' && (
          <CitizenFeed deviceToken={token} push={push} onSelect={setSelected}
            user={user} onRequireLogin={() => requireLogin('support an issue')}
            onReport={() => goGuarded('report')} />
        )}
        {view === 'my' && (
          <MyReports myIds={myIds} deviceToken={token} push={push} user={user}
            onSelect={setSelected} onReport={() => goGuarded('report')} />
        )}
        {view === 'help' && (
          <CitizenHelp onReport={() => goGuarded('report')} onFeed={() => go('feed')} />
        )}

        {view === 'dashboard' && (
          <>
            <section className="hero" ref={heroRef}>
              <div className="stage">
                <div className="stage-visual" aria-hidden="true"><CityStage /></div>
                <div className="stage-shade" aria-hidden="true" />
                <div className="stage-content">
                  <div>
                    <span className="hero-badge"><span className="live-dot" /> AI civic reporting · Ahmedabad</span>
                    <h1>See the city.<br /><span className="lime">Fix it</span> <span className="cobalt">faster.</span></h1>
                    <p className="lead">Upload a street photo — CivicLens AI identifies the issue, rates its severity,
                       pins it on the map and drafts a complaint to the Ahmedabad Municipal Corporation.</p>
                    <div className="hero-actions">
                      <button className="btn lime big" onClick={() => goGuarded('report')}><Roll text="Report an issue" /></button>
                      <button className="btn ghost big" onClick={() => go('feed')}><Roll text="Citizen feed" /></button>
                      <span className="micro" style={{ color: '#D7DBE2' }}>Under a minute</span>
                    </div>
                  </div>
                  <div className="scroll-cue"><span className="micro">Scroll</span><span className="arrow">↓</span></div>
                </div>
              </div>
              <div className="stats-strip stagger">
                <StatCard label="Total reports" value={stats?.total_reports ?? '—'} />
                <StatCard label="Pending" value={stats?.by_status?.pending ?? '—'} />
                <StatCard label="Resolved" value={stats?.by_status?.resolved ?? '—'} />
                <StatCard label="Urgent · sev ≥ 4" value={urgent} />
                <StatCard label="Overdue · past SLA" value={stats?.overdue_reports ?? '—'} />
              </div>
            </section>

            <section className="chapter">
              <Reveal><div className="chapter-head"><div>
                <span className="micro">Authority dashboard · admin only · 01 · The city at a glance</span>
                <h2>Every report, counted.</h2></div>
                <button className="pill white" onClick={() => go('reports')}><Roll text="All reports" /></button>
              </div></Reveal>
            {loading ? <Skeleton /> : (
              <div className="grid-2 stagger">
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
              </div>
            )}
            </section>
            <section className="dark-chapter">
              <Reveal><div className="chapter-head"><div>
                <span className="micro">02 · Priority queue</span>
                <h2>Handle these first.</h2></div>
                <span className="micro" style={{ color: '#9AA3B2' }}>Severity + SLA age + duplicates</span>
              </div></Reveal>
              <div>
                {queue.length === 0 && <Empty text="Nothing open. All clear!" />}
                {queue.map((r, i) => (
                  <button key={r.id} className="queue-row" onClick={() => setSelected(r)}>
                    <span className="queue-rank">{String(i + 1).padStart(2, '0')}</span>
                    <span className="queue-main"><strong>{r.title}</strong>
                      <small>{CATEGORY_META[r.category]?.label || r.category} · {r.area || 'Ahmedabad'} · {ageLabel(r.age_hours)}{r.is_overdue ? ' · Overdue' : ''}</small></span>
                    <SeverityBadge severity={r.severity} />
                    <span className={`priority-pill${r.is_overdue ? ' hot' : ''}`}>{Math.round(r.priority_score ?? 0)}</span>
                  </button>
                ))}
              </div>
            </section>
            <section className="cobalt-chapter">
              <Reveal><div className="chapter-head"><div>
                <span className="micro" style={{ color: '#B8F135' }}>03 · Area analytics</span>
                <h2 style={{ fontSize: 'clamp(2.4rem,6vw,5rem)', fontWeight: 800 }}>Where the city hurts.</h2></div>
              </div></Reveal>
              <div className="grid-2 stagger">
                <div className="card">
                  <h3>Open reports by area</h3>
                  <BarChart data={areas?.open_by_area || {}} colorFor={() => '#B8F135'} />
                  {!areas && <p className="muted small">Area analytics unavailable right now.</p>}
                </div>
                <div className="card">
                  <h3>Hotspots</h3>
                  {(areas?.hotspots || []).slice(0, 4).map((h, i) => (
                    <p key={i} className="muted" style={{ lineHeight: 1.6 }}>
                      <strong style={{ color: '#fff' }}>{h.open_reports} open</strong> near {(h.areas || []).join(', ') || `${h.latitude}, ${h.longitude}`} · max severity {h.max_severity}/5</p>
                  ))}
                  {(areas?.hotspots || []).length === 0 && <p className="muted">No hotspots right now.</p>}
                  {areas?.average_resolution_hours != null &&
                    <p className="muted">Average resolution time: <strong style={{ color: '#B8F135' }}>{areas.average_resolution_hours} hours</strong></p>}
                  {areas?.overdue_reports != null &&
                    <p className="muted">Overdue open reports: <strong style={{ color: '#fff' }}>{areas.overdue_reports}</strong></p>}
                </div>
              </div>
            </section>
          </>
        )}

        {view === 'report' && <ReportForm push={push} user={user} onDone={(created) => {
          if (created?.id) {
            const ids = [created.id, ...myIds.filter((id) => id !== created.id)];
            setMyIds(ids);
            try { localStorage.setItem(MY_KEY, JSON.stringify(ids)); } catch { /* ignore */ }
          }
          refresh(); go('my');
        }} />}


        {view === 'reports' && (
          <section className="reports-section">
            <span className="micro" style={{ color: 'var(--cobalt)' }}>Triage · Export · Resolve</span>
            <h2>All reports.</h2>
            <div className="toolbar">
              <input placeholder="Search title, area…" value={filters.search}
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
              <select value={filters.sort} onChange={(e) => setFilters({ ...filters, sort: e.target.value })} aria-label="Sort reports">
                <option value="priority">Sort: Priority</option>
                <option value="severity">Sort: Severity</option>
                <option value="newest">Sort: Newest</option>
                <option value="oldest">Sort: Oldest</option>
              </select>
              <label className="check-inline">
                <input type="checkbox" checked={filters.overdue_only === 'true'}
                  onChange={(e) => setFilters({ ...filters, overdue_only: e.target.checked ? 'true' : '' })} />
                Overdue only
              </label>
              <button className="btn ghost" onClick={async () => {
                try { await api.exportCsv({ category: filters.category, status: filters.status }); }
                catch (e) { push(e.message, 'error'); }
              }}>Export CSV ↓</button>
              {stats?.demo_reports > 0 && (
                <button className="btn ghost" onClick={async () => {
                  try { const r = await api.clearDemo(); push(`Cleared ${r.deleted_demo_reports} demo reports`); refresh(); }
                  catch (e) { push(e.message, 'error'); }
                }}>Clear demo data ({stats.demo_reports})</button>
              )}
            </div>
            {loading ? <Skeleton /> : reports.length === 0 ? (
              <Empty text="No reports match these filters." />
            ) : (
              <div className="report-grid stagger">
                {reports.map((r) => (
                  <article key={r.id} className="card report-card" onClick={() => setSelected(r)}>
                    {r.image_url
                      ? <img src={api.imageUrl(r.image_url)} alt={r.title} loading="lazy"
                          onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                      : <div className="img-placeholder">{CATEGORY_META[r.category]?.icon}</div>}
                    <div className="report-body">
                      <div className="row-between">
                        <span className="chip" style={{ '--chip': CATEGORY_META[r.category]?.color }}>
                          {CATEGORY_META[r.category]?.label || r.category}</span>
                        <span className={`status ${r.status}`}>{r.status.replace('_', ' ')}</span>
                      </div>
                      <h4>{r.title} {r.is_demo && <span className="demo-tag">DEMO</span>}</h4>
                      <p className="muted">{r.area || 'Ahmedabad'} · {safeDate(r.created_at)} · {ageLabel(r.age_hours)}
                        {r.is_overdue && <span className="overdue-tag"> · OVERDUE</span>}
                        {r.duplicate_count > 0 && <span className="dup-tag"> · {r.duplicate_count} nearby similar</span>}</p>
                      <div className="row-between">
                        <SeverityBadge severity={r.severity} />
                        <span className="muted small">Priority <strong style={{ color: 'var(--ink)' }}>{Math.round(r.priority_score ?? 0)}</strong> · AI {Math.round((r.confidence || 0) * 100)}%</span>
                      </div>
                      <div className="conf-line" aria-hidden="true"><i style={{ width: `${Math.round((r.confidence || 0) * 100)}%` }} /></div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
        </div>
      </main>

      {!authority && view !== 'login' && (
        <nav className="bottom-nav" aria-label="Citizen navigation">
          <button className={view === 'feed' ? 'active' : ''} onClick={() => go('feed')}>
            <span aria-hidden="true">◉</span>Feed</button>
          <button className={view === 'my' ? 'active' : ''} onClick={() => goGuarded('my')}>
            <span aria-hidden="true">◎</span>My Reports</button>
          <button className="bottom-report" onClick={() => goGuarded('report')} aria-label="Report an issue">
            <span aria-hidden="true">＋</span>Report</button>
          <button className={view === 'help' ? 'active' : ''} onClick={() => go('help')}>
            <span aria-hidden="true">?</span>Help</button>
          <button className={view === 'profile' ? 'active' : ''} onClick={() => go(user || guest ? 'profile' : 'login')}>
            <span aria-hidden="true">{user ? user.name.slice(0, 1).toUpperCase() : '👤'}</span>Profile</button>
        </nav>
      )}
      {authority && (
        <nav className="bottom-nav" aria-label="Authority navigation">
          <button className={view === 'dashboard' ? 'active' : ''} onClick={() => go('dashboard')}>
            <span aria-hidden="true">▦</span>Dashboard</button>
          <button className={view === 'reports' ? 'active' : ''} onClick={() => go('reports')}>
            <span aria-hidden="true">☰</span>Triage</button>
          <button className="bottom-report" onClick={() => goGuarded('report')} aria-label="Report an issue">
            <span aria-hidden="true">＋</span>Report</button>
          <button onClick={() => go('feed')}><span aria-hidden="true">◉</span>Citizen feed</button>
          <button className={view === 'profile' ? 'active' : ''} onClick={() => go('profile')}>
            <span aria-hidden="true">👤</span>Profile</button>
        </nav>
      )}

      <footer>
        <div className="footer-white">
          <span className="micro" style={{ color: 'var(--cobalt)' }}>MCA Final Semester Project</span>
          <div className="wordmark">Civic<span>Lens</span></div>
          <p className="muted" style={{ maxWidth: '56ch', lineHeight: 1.6 }}>
            AI-assisted civic issue reporting for Ahmedabad — photo in, classified,
            severity-rated, mapped and drafted for the AMC.
            {stats?.demo_reports > 0 && ' Demo reports are marked DEMO and can be cleared from All Reports.'}</p>
        </div>
        <div className="footer-continue" onClick={() => go('feed')} role="button" aria-label="Explore the citizen feed">
          <span className="micro" style={{ color: '#B8F135' }}>Next chapter</span>
          <h2>Explore the citizen feed ↗</h2>
          <div className="lime-line" aria-hidden="true" />
          <div className="footer-meta"><span>CivicLens Ahmedabad</span>
            <span>{stats?.total_reports ?? '—'} reports · {urgent} urgent open</span>
            <span>See the city. Fix it faster.</span></div>
        </div>
      </footer>

      {selected && (
        <ReportDetail report={selected} mode={authority ? 'authority' : 'citizen'}
          user={user} onRequireLogin={() => { setSelected(null); requireLogin('join the conversation'); }}
          deviceToken={token} onClose={() => setSelected(null)}
          onStatus={changeStatus} onDelete={removeReport} push={push}
          onUpdated={(u) => { setSelected(u); setReports((rs) => rs.map((r) => (r.id === u.id ? u : r))); }} />
      )}
      <div className="toasts">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.message}</div>)}</div>
    </div>
  );
}

function StatCard({ label, value }) {
  const numeric = typeof value === 'number' && Number.isFinite(value);
  const [shown, setShown] = useState(numeric ? 0 : value);
  useEffect(() => {
    if (!numeric) { setShown(value); return undefined; }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setShown(value); return undefined; }
    let raf = 0; const start = performance.now(); const dur = 900;
    const tick = (t) => {
      const k = Math.min(1, (t - start) / dur);
      setShown(Math.round(value * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, numeric]);
  return <div className="stat"><span className="tick" aria-hidden="true" />
    <div><strong>{shown}</strong><br /><small>{label}</small></div></div>;
}
function Skeleton() { return <div className="grid-2">{[1, 2, 3, 4].map((i) => <div key={i} className="card skeleton" />)}</div>; }
function Empty({ text }) { return <div className="empty"><span className="big">◉</span><p>{text}</p></div>; }

function ReportForm({ push, onDone, user = null }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [prediction, setPrediction] = useState(null);
  const [busy, setBusy] = useState('');
  const [drag, setDrag] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', area: '', ward: '', latitude: '', longitude: '', category_override: '',
    reporter_name: user?.name || (() => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } })() });
  const [dupWarning, setDupWarning] = useState(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);
  const inputRef = useRef(null);
  const submittingRef = useRef(false);

  // Offline draft: restore once, then keep saving typed fields (not the photo).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) { const d = JSON.parse(raw); if (d && typeof d === 'object') { setForm((f) => ({ ...f, ...d })); setDraftRestored(true); } }
    } catch { /* corrupted draft ignored */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(form)); } catch { /* storage full/blocked */ }
  }, [form]);

  // Duplicate warning when we know category + location.
  const effectiveCategory = form.category_override || prediction?.category;
  useEffect(() => {
    if (!effectiveCategory || !form.latitude || !form.longitude) { setDupWarning(null); return undefined; }
    let cancelled = false;
    const t = setTimeout(() => {
      api.duplicates(effectiveCategory, form.latitude, form.longitude)
        .then((r) => { if (!cancelled) setDupWarning(r?.count > 0 ? r : null); })
        .catch(() => { if (!cancelled) setDupWarning(null); });
    }, 500);
    return () => { cancelled = true; clearTimeout(t); };
  }, [effectiveCategory, form.latitude, form.longitude]);

  async function chooseFile(f) {
    if (!f) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) { push('Please choose a JPEG, PNG or WebP image.', 'error'); return; }
    if (f.size === 0) { push('That file is empty. Choose another photo.', 'error'); return; }
    if (f.size > 8 * 1024 * 1024) { push('Image is larger than 8 MB.', 'error'); return; }
    setFile(f); setSubmitFailed(false);
    setPreview((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(f); });
    setPrediction(null);
    setBusy('predict');
    try { setPrediction(await api.predict(f)); }
    catch (e) { push(e.message, 'error'); }
    finally { setBusy(''); }
  }

  async function submit(e) {
    e.preventDefault();
    if (submittingRef.current) return; // double-submit guard
    if (!file) { push('Please add a photo first.', 'error'); return; }
    submittingRef.current = true;
    setBusy('submit'); setSubmitFailed(false);
    try {
      const created = await api.createReport({ file, ...form });
      try { if (form.reporter_name) localStorage.setItem(NAME_KEY, form.reporter_name); } catch { /* ignore */ }
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
      push(created?.duplicate_count > 0
        ? `Report submitted 🎉 (${created.duplicate_count} similar nearby — authorities can merge them)`
        : 'Report submitted successfully');
      onDone(created);
    } catch (err) {
      setSubmitFailed(true);
      push(`${err.message} Your draft is saved in this browser — retry when the backend is back.`, 'error');
    } finally { submittingRef.current = false; setBusy(''); }
  }

  const meta = prediction ? CATEGORY_META[prediction.category] : null;
  return (
    <section className="report-layout">
      <form className="card" onSubmit={submit}>
        <span className="micro" style={{ color: 'var(--cobalt)' }}>Snap · AI · Submit</span><h2>Report an issue.</h2>
        {draftRestored && <div className="alert info">Draft restored from this browser.
          <button type="button" className="link-btn" onClick={() => {
            try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
            setForm({ title: '', description: '', area: '', ward: '', latitude: '', longitude: '', category_override: '', reporter_name: '' });
            setDraftRestored(false);
          }}>Clear draft</button></div>}
        <div className={`dropzone ${drag ? 'drag' : ''}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); chooseFile(e.dataTransfer.files[0]); }}>
          {preview ? (<div className="scan-wrap" style={{ width: '100%' }}><img src={preview} alt="Issue preview" />{busy === 'predict' && <><span className="scan-line" /><span className="scan-corner sc-tl" /><span className="scan-corner sc-tr" /><span className="scan-corner sc-bl" /><span className="scan-corner sc-br" /></>}</div>) : (
            <div><span className="dz-icon">◎</span><p><strong>Drag & drop</strong> a street photo here, or click to browse</p>
            <small>JPEG / PNG / WebP, up to 8 MB</small></div>
          )}
          <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden
            onChange={(e) => chooseFile(e.target.files[0])} />
        </div>
        {busy === 'predict' && <p className="pulse" style={{ color: 'var(--cobalt)' }}>AI scanning photo…</p>}

        <label>Your name (optional, shown on the feed)<input value={form.reporter_name} maxLength={80}
          placeholder="e.g. Priya from Navrangpura"
          onChange={(e) => setForm({ ...form, reporter_name: e.target.value })} /></label>
        <label>Title (optional)<input value={form.title} maxLength={160} placeholder="e.g. Big pothole near college gate"
          onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
        <label>Area / landmark<input value={form.area} maxLength={120} placeholder="e.g. CG Road, Navrangpura"
          onChange={(e) => setForm({ ...form, area: e.target.value })} /></label>
        <label>Ward (optional)<input value={form.ward} maxLength={80} placeholder="e.g. Ward 12, Navrangpura"
          onChange={(e) => setForm({ ...form, ward: e.target.value })} /></label>
        <label>Description<textarea rows="3" maxLength={2000} value={form.description}
          placeholder="Anything the authorities should know…"
          onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <LocationPicker
          latitude={form.latitude}
          longitude={form.longitude}
          push={push}
          onChange={({ latitude, longitude, area }) =>
            setForm((f) => ({ ...f, latitude, longitude, area: area || f.area }))}
        />
        {prediction && (
          <label>Correct the category if AI got it wrong
            <select value={form.category_override} onChange={(e) => setForm({ ...form, category_override: e.target.value })}>
              <option value="">Keep AI prediction ({meta.label})</option>
              {Object.entries(CATEGORY_META).map(([k, m]) => <option key={k} value={k}>{m.icon} {m.label}</option>)}
            </select></label>
        )}
        {dupWarning && (
          <div className="alert warn" role="alert"><strong>{dupWarning.count} similar open report(s)</strong> within
            {' '}{dupWarning.radius_m} m in the last {dupWarning.days} days
            {dupWarning.duplicates?.[0] && <> — nearest: “{dupWarning.duplicates[0].title}” ({dupWarning.duplicates[0].distance_m} m)</>}.
            You can still submit; duplicates help authorities see urgency.</div>
        )}
        {submitFailed && <div className="alert error">Submission failed — draft saved. Check the backend, then tap Submit again to retry.</div>}
        <button className="btn primary big full magnetic" disabled={busy === 'submit' || !file}>
          {busy === 'submit' ? 'Submitting…' : submitFailed ? 'Retry submit' : 'Submit report'}</button>
      </form>

      <aside className="card result-panel">
        <span className="micro" style={{ color: '#B8F135' }}>AI analysis</span><h3 style={{ marginTop: 10 }}>What the lens sees.</h3>
        {!prediction && <Empty text="Upload a photo and the AI result will appear here instantly." />}
        {prediction && (
          <div className="result-anim">
            <div className="result-head">
              <span className="result-icon" style={{ background: meta.color }}>{meta.icon}</span>
              <div><strong>{meta.label}</strong><small>{Math.round(prediction.confidence * 100)}% confidence</small></div>
              <SeverityBadge severity={prediction.severity} />
            </div>
            <div className="bars">
              {Object.entries(prediction.probabilities || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                <div className="bar-row" key={k}>
                  <span className="bar-label">{CATEGORY_META[k]?.label || k}</span>
                  <div className="bar-track"><div className="bar-fill" style={{ width: `${v * 100}%`, background: CATEGORY_META[k]?.color || 'var(--accent)' }} /></div>
                  <span className="bar-value">{Math.round(v * 100)}%</span>
                </div>
              ))}
            </div>
            <ul className="evidence">{(prediction.evidence || []).map((e) => <li key={e}>— {e}</li>)}</ul>
            {(prediction.quality?.warnings || []).length > 0 && (
              <div className="alert warn">Photo quality:
                <ul className="evidence">{prediction.quality.warnings.map((w) => <li key={w}>• {w}</li>)}</ul>
                You can still submit, or retake for a better AI result.</div>
            )}
            <p className="muted small">Model source: <code>{prediction.model_source}</code>
              {prediction.model_source === 'heuristic-baseline' &&
                ' — baseline rules until the trained model is added (see ml/train.py).'}</p>
          </div>
        )}
      </aside>
    </section>
  );
}

function ReportDetail({ report, mode = 'citizen', deviceToken = '', user = null, onRequireLogin, onClose, onStatus, onDelete, push, onUpdated }) {
  const citizen = mode !== 'authority';
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState('');
  const [commentName, setCommentName] = useState(() => {
    try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; }
  });
  const [posting, setPosting] = useState(false);
  useEffect(() => {
    let cancelled = false;
    api.comments(report.id)
      .then((c) => { if (!cancelled) setComments(Array.isArray(c) ? c : []); })
      .catch(() => { if (!cancelled) setComments([]); });
    return () => { cancelled = true; };
  }, [report.id]);
  async function toggleSupport() {
    if (!user) { onRequireLogin?.(); return; }
    try {
      const res = report.supported_by_me
        ? await api.unsupport(report.id, deviceToken)
        : await api.support(report.id, deviceToken);
      onUpdated?.({ ...report, support_count: res.support_count, supported_by_me: res.supported_by_me });
      if (res.supported_by_me) push('Thanks — your support helps this issue get fixed faster.');
    } catch (e) { push(e.message, 'error'); }
  }
  async function postComment(e) {
    e.preventDefault();
    if (!user) { onRequireLogin?.(); return; }
    const body = commentText.trim();
    if (!body || posting) return;
    setPosting(true);
    try {
      const c = await api.addComment(report.id, commentName.trim() || 'Citizen', body);
      setComments((cs) => [...cs, c]); setCommentText('');
      try { if (commentName.trim()) localStorage.setItem(NAME_KEY, commentName.trim()); } catch { /* ignore */ }
      onUpdated?.({ ...report, comment_count: (report.comment_count || 0) + 1 });
    } catch (err) { push(err.message, 'error'); }
    finally { setPosting(false); }
  }
  async function shareReport() {
    const text = `${report.title} — ${report.area || 'Ahmedabad'} (${STATUS_LABEL[report.status] || report.status}). Reported on CivicLens Ahmedabad.`;
    try {
      if (navigator.share) await navigator.share({ title: 'CivicLens Ahmedabad', text });
      else { await navigator.clipboard.writeText(text); push('Share text copied'); }
    } catch { /* user cancelled share */ }
  }
  const meta = CATEGORY_META[report.category] || CATEGORY_META.other;
  const [history, setHistory] = useState([]);
  useEffect(() => {
    let cancelled = false;
    api.history(report.id)
      .then((h) => { if (!cancelled) setHistory(Array.isArray(h) ? h : []); })
      .catch(() => { if (!cancelled) setHistory([]); });
    return () => { cancelled = true; };
  }, [report.id, report.status]);
  function copyComplaint() {
    navigator.clipboard?.writeText(report.complaint_text || '') ?? Promise.reject(new Error('clipboard unavailable')).then(
      () => push('Complaint copied to clipboard'),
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
        {report.image_url && <img className="modal-img" src={api.imageUrl(report.image_url)} alt={report.title}
          onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
        <h3>{report.title} {report.is_demo && <span className="demo-tag">DEMO</span>}</h3>
        <p className="muted">{report.area || 'Ahmedabad'}
          {report.latitude != null && ` (${report.latitude.toFixed(5)}, ${report.longitude.toFixed(5)})`}
          {' · '}{safeDate(report.created_at)}</p>
        <div className="row-between wrap">
          <span className="chip" style={{ '--chip': meta.color }}>{meta.label}</span>
          <SeverityBadge severity={report.severity} />
          {citizen
            ? <span className="muted">{timeAgo(report.created_at)} · AI {Math.round((report.confidence || 0) * 100)}% sure</span>
            : <span className="muted">Priority {Math.round(report.priority_score ?? 0)}/100 · {ageLabel(report.age_hours)}
                {report.is_overdue ? ' · OVERDUE' : ''} · {Math.round((report.confidence || 0) * 100)}% confidence · {report.model_source}</span>}
        </div>
        {report.description && <p>{report.description}</p>}
        <StatusProgress status={report.status} />
        <div className="feed-actions">
          <button className={`support-btn${report.supported_by_me ? ' active' : ''}`}
            onClick={toggleSupport} aria-pressed={!!report.supported_by_me}>
            {report.supported_by_me ? '✓ I see this too' : '＋ I see this too'} · {report.support_count ?? 0}
          </button>
          <button className="support-btn ghost" onClick={shareReport}>Share ↗</button>
        </div>
        {!citizen && (
          <label>Update status (authority)
            <select value={report.status} onChange={(e) => onStatus(report, e.target.value)}>
              {STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
            </select></label>
        )}
        {history.length > 0 && (<>
          <h4>Status history</h4>
          <ol className="timeline">
            {history.map((h) => (
              <li key={h.id}><strong>{h.to_status.replace('_', ' ')}</strong>
                <span className="muted"> · {safeDate(h.created_at)}{h.note ? ` · ${h.note}` : ''}</span></li>
            ))}
          </ol>
        </>)}
        <h4>Comments ({comments.length})</h4>
        <div className="comments">
          {comments.length === 0 && <p className="muted">No comments yet. Be the first to add an update.</p>}
          {comments.map((c) => (
            <div key={c.id} className="comment">
              <span className="avatar small" aria-hidden="true">{(c.author_name || 'C').slice(0, 1).toUpperCase()}</span>
              <div><strong>{c.author_name || 'Citizen'}</strong>
                <small className="muted"> · {timeAgo(c.created_at)}</small>
                <p>{c.body}</p></div>
            </div>
          ))}
        </div>
        <form className="comment-form" onSubmit={postComment}>
          {!user && <input value={commentName} maxLength={80} placeholder="Your name"
            aria-label="Your name" onChange={(e) => setCommentName(e.target.value)} />}
          <input value={commentText} maxLength={500} placeholder="Add an update… e.g. Still there this morning"
            aria-label="Write a comment" onChange={(e) => setCommentText(e.target.value)} />
          <button className="btn primary" disabled={posting || !commentText.trim()}>
            {posting ? 'Posting…' : 'Comment'}</button>
        </form>
        <h4>Draft complaint to AMC</h4>
        <pre className="complaint">{report.complaint_text}</pre>
        <div className="row gap">
          <button className="btn primary" onClick={copyComplaint}>Copy complaint</button>
          <button className="btn ghost" onClick={downloadComplaint}>Download ↓</button>
          {!citizen && <button className="btn danger" onClick={() => onDelete(report)}>Delete</button>}
        </div>
      </div>
    </div>
  );
}

function AuthScreen({ notice, push, onAuthed, onGuest }) {
  const [mode, setMode] = useState('login'); // login | register | admin
  const [form, setForm] = useState({ name: '', identifier: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [taps, setTaps] = useState(0);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const data = mode === 'register'
        ? await api.register(form.name.trim(), form.identifier.trim(), form.password)
        : mode === 'admin'
          ? await api.adminLogin(form.identifier.trim(), form.password)
          : await api.login(form.identifier.trim(), form.password);
      onAuthed(data);
    } catch (err) { push(err.message, 'error'); }
    finally { setBusy(false); }
  }
  function logoTap() {
    const n = taps + 1;
    setTaps(n);
    if (n >= 5) { setMode('admin'); setTaps(0); push('Authority access unlocked'); }
  }
  return (
    <section className="auth-screen">
      <div className="auth-hero">
        <button className="auth-logo" onClick={logoTap} aria-label="CivicLens logo">◉</button>
        <span className="micro" style={{ color: '#B8F135' }}>CivicLens Ahmedabad</span>
        <h1>See the city.<br /><span className="lime">Fix it</span> faster.</h1>
        <p>Report potholes, garbage and broken streetlights with AI — and track them till fixed.</p>
      </div>
      <form className="card auth-card" onSubmit={submit}>
        {notice && <div className="alert info" style={{ margin: '0 0 14px' }}>{notice}</div>}
        <div className="feed-toggle auth-toggle" role="tablist" aria-label="Login or register">
          <button type="button" role="tab" aria-selected={mode === 'login'}
            className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Log in</button>
          <button type="button" role="tab" aria-selected={mode === 'register'}
            className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>Create account</button>
        </div>
        {mode === 'admin' && (
          <div className="alert warn" style={{ margin: '14px 0 0' }}>
            🔐 Authority access — for AMC / admin users only.
            <button type="button" className="link-btn" onClick={() => setMode('login')}>Back to citizen login</button>
          </div>
        )}
        {mode === 'register' && (
          <label>Your name<input value={form.name} required maxLength={80} autoComplete="name"
            placeholder="e.g. Rakshit Panchal" onChange={set('name')} /></label>
        )}
        <label>{mode === 'admin' ? 'Authority username' : 'Email or mobile number'}
          <input value={form.identifier} required maxLength={120}
            autoComplete="username" inputMode={mode === 'admin' ? 'text' : 'email'}
            placeholder={mode === 'admin' ? 'admin' : 'you@example.com or 98765 43210'}
            onChange={set('identifier')} /></label>
        <label>Password<input type="password" value={form.password} required minLength={6}
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          placeholder="Minimum 6 characters" onChange={set('password')} /></label>
        <button className="btn primary big full" disabled={busy} style={{ marginTop: 22 }}>
          {busy ? 'Please wait…' : mode === 'register' ? 'Create my account'
            : mode === 'admin' ? 'Enter authority dashboard' : 'Log in'}</button>
        {mode !== 'admin' && (
          <button type="button" className="btn ghost big full" style={{ marginTop: 10 }} onClick={onGuest}>
            Continue as guest — browse feed & map</button>
        )}
        <p className="muted small auth-hint">
          Citizens log in to report, support and comment. Browsing is free for guests.
          <br />
          <button type="button" className="link-btn muted-link" onClick={() => setMode('admin')}>
            Authority access</button>
          <span aria-hidden="true"> · </span>
          <span>v2.0</span>
        </p>
      </form>
      <p className="muted small install-hint">📱 Install: browser menu → “Add to Home Screen” for the app experience.</p>
    </section>
  );
}

function ProfileScreen({ user, guest, stats, urgent, onLogout, onLogin, onMy, onFeed, onDashboard }) {
  return (
    <section className="citizen">
      <div className="citizen-head">
        <span className="micro" style={{ color: 'var(--cobalt)' }}>Profile</span>
        <h1>{user ? user.name : 'Guest mode.'}</h1>
        <p className="muted citizen-sub">
          {user
            ? `${user.identifier} · ${user.role === 'admin' ? 'Authority admin' : 'Citizen account'}`
            : 'You are browsing as a guest. Log in to report issues, support neighbours and track your reports.'}
        </p>
      </div>
      <div className="card">
        <p className="muted" style={{ lineHeight: 1.7 }}>
          <strong style={{ color: 'var(--ink)' }}>{stats?.total_reports ?? '—'}</strong> reports tracked ·{' '}
          <strong style={{ color: 'var(--ink)' }}>{urgent}</strong> urgent open · Ahmedabad
        </p>
        <div className="row gap" style={{ marginTop: 16 }}>
          {user?.role === 'admin' && <button className="btn primary big" onClick={onDashboard}>Authority dashboard</button>}
          {user && <button className="btn lime big" onClick={onMy}>My reports</button>}
          <button className="btn ghost big" onClick={onFeed}>Citizen feed</button>
          {user
            ? <button className="btn danger big" onClick={onLogout}>Log out</button>
            : <button className="btn primary big" onClick={onLogin}>Log in / Create account</button>}
        </div>
        <p className="muted small" style={{ marginTop: 18 }}>
          📱 Add CivicLens to your home screen from the browser menu for the full app feel.
          {guest && !user ? ' Guest browsing never needs an account.' : ''}
        </p>
      </div>
    </section>
  );
}

function Roll({ text }) {
  return <span className="roll" aria-hidden="true"><span>{text}</span><span>{text}</span></span>;
}

/** Stylised Ahmedabad stage: cobalt route lines, pulsing pins, AI scan brackets (SVG, no WebGL). */
function CityStage() {
  const pins = [[18, 30, '#B8F135'], [34, 58, '#E8321E'], [52, 36, '#245BFF'], [66, 64, '#B8F135'],
    [78, 28, '#F59E0B'], [44, 78, '#009E7E'], [86, 56, '#245BFF'], [26, 82, '#B8F135']];
  return (
    <svg viewBox="0 0 1000 700" preserveAspectRatio="xMidYMid slice" role="img"
      aria-label="Stylised map of Ahmedabad with live report pins">
      <defs>
        <radialGradient id="stageGlow" cx="72%" cy="18%" r="75%">
          <stop offset="0%" stopColor="#245BFF" stopOpacity=".55" />
          <stop offset="55%" stopColor="#171C26" stopOpacity=".25" />
          <stop offset="100%" stopColor="#0B0E14" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1000" height="700" fill="#0B0E14" />
      <rect width="1000" height="700" fill="url(#stageGlow)" />
      {Array.from({ length: 11 }, (_, i) => (
        <line key={`v${i}`} x1={i * 100} y1="0" x2={i * 100 - 140} y2="700" stroke="#232B3A" strokeWidth="1.5" />
      ))}
      {Array.from({ length: 8 }, (_, i) => (
        <line key={`h${i}`} x1="0" y1={i * 100} x2="1000" y2={i * 100 - 60} stroke="#1C2331" strokeWidth="1.5" />
      ))}
      <path d="M-20 520 C 220 430, 340 600, 540 470 S 860 300, 1030 360" fill="none"
        stroke="#245BFF" strokeWidth="26" strokeLinecap="round" opacity=".28" />
      <path className="route-line" d="M60 640 C 260 520, 420 580, 560 420 S 820 220, 960 140" fill="none"
        stroke="#7EA2FF" strokeWidth="3" />
      <path className="route-line" d="M120 120 C 340 240, 520 180, 700 330 S 900 520, 980 620" fill="none"
        stroke="#B8F135" strokeWidth="2.5" opacity=".8" />
      {pins.map(([x, y, c], i) => (
        <g key={i} transform={`translate(${x * 10},${y * 7})`}>
          <circle className="pin-pulse" r="16" fill="none" stroke={c} strokeWidth="2"
            style={{ animationDelay: `${i * 0.35}s` }} />
          <circle r="7" fill={c} stroke="#0B0E14" strokeWidth="3" />
        </g>
      ))}
      <g stroke="#B8F135" strokeWidth="5" fill="none" strokeLinecap="round">
        <path d="M700 90 h-44 M700 90 v44" /><path d="M920 90 h44 M920 90 v44" transform="translate(-44,0)" />
        <path d="M656 300 v-44 M656 300 h44" /><path d="M876 300 v-44 M876 300 h-44" />
      </g>
      <text x="700" y="345" fill="#B8F135" fontSize="21" fontWeight="700" letterSpacing="4">AI SCAN · LIVE</text>
      <text x="56" y="96" fill="#5B6B85" fontSize="19" fontWeight="700" letterSpacing="5">AHMEDABAD · 23.02°N 72.57°E</text>
    </svg>
  );
}
