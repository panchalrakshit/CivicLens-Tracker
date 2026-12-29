import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import MapView from './MapView.jsx';
import { CATEGORY_META, SeverityBadge } from './Charts.jsx';

export const STATUS_LABEL = { pending: 'Reported', in_progress: 'In progress', resolved: 'Resolved' };

export function timeAgo(iso) {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d}d ago` : new Date(iso).toLocaleDateString('en-IN');
}

export function StatusProgress({ status }) {
  const step = status === 'resolved' ? 3 : status === 'in_progress' ? 2 : 1;
  return (
    <div className="status-progress" aria-label={`Status: ${STATUS_LABEL[status] || status}`}>
      {['Reported', 'In progress', 'Resolved'].map((label, i) => (
        <span key={label} className={i < step ? 'done' : ''}>
          <i aria-hidden="true" />{label}
        </span>
      ))}
    </div>
  );
}

export function FeedCard({ report, onSelect, onSupport }) {
  const meta = CATEGORY_META[report.category] || CATEGORY_META.other;
  return (
    <article className="feed-card">
      <header className="feed-card-head">
        <span className="avatar" style={{ background: meta.color }} aria-hidden="true">{meta.icon}</span>
        <div className="feed-who">
          <strong>{report.reporter_name || 'Ahmedabad citizen'}{report.is_demo && <span className="demo-tag"> DEMO</span>}</strong>
          <small>{report.area || 'Ahmedabad'} · {timeAgo(report.created_at)}
            {report.distance_m != null && ` · ${(report.distance_m / 1000).toFixed(1)} km away`}</small>
        </div>
        <span className={`status ${report.status}`}>{STATUS_LABEL[report.status] || report.status}</span>
      </header>
      <button className="feed-photo" onClick={() => onSelect(report)} aria-label={`Open ${report.title}`}>
        {report.image_url
          ? <img src={api.imageUrl(report.image_url)} alt={report.title} loading="lazy"
              onError={(e) => { e.currentTarget.style.display = 'none'; }} />
          : <span className="feed-photo-empty" aria-hidden="true">{meta.icon}</span>}
        <span className="feed-ai">AI {Math.round((report.confidence || 0) * 100)}% · {meta.label}</span>
      </button>
      <div className="feed-body">
        <h3>{report.title}</h3>
        {report.description && <p className="muted">{report.description}</p>}
        <div className="row-between wrap">
          <span className="chip" style={{ '--chip': meta.color }}>{meta.label}</span>
          <SeverityBadge severity={report.severity} />
        </div>
        <StatusProgress status={report.status} />
        <div className="feed-actions">
          <button className={`support-btn${report.supported_by_me ? ' active' : ''}`}
            onClick={() => onSupport(report)} aria-pressed={!!report.supported_by_me}>
            {report.supported_by_me ? '✓ I see this too' : '＋ I see this too'} · {report.support_count ?? 0}
          </button>
          <button className="support-btn ghost" onClick={() => onSelect(report)}>
            💬 {report.comment_count ?? 0} comments
          </button>
        </div>
      </div>
    </article>
  );
}

export function CitizenFeed({ deviceToken, push, onSelect, onReport, user = null, onRequireLogin }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('feed'); // feed | map
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [coords, setCoords] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { category, status, search, sort, limit: 50, device_token: deviceToken };
      if (sort === 'nearby' && coords) {
        params.latitude = coords.latitude; params.longitude = coords.longitude; params.radius_m = 10000;
      }
      const rows = await api.feed(params);
      setItems(Array.isArray(rows) ? rows : []); setError('');
    } catch (e) { setError(e.message || 'Could not load the feed.'); }
    finally { setLoading(false); }
  }, [category, status, search, sort, coords, deviceToken]);

  useEffect(() => {
    const t = setTimeout(load, search ? 350 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  function nearMe() {
    if (!navigator.geolocation) { push('Location is not available on this device. Showing newest first.', 'error'); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => { setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }); setSort('nearby'); },
      () => push('Location permission denied. Showing newest first instead.', 'error'),
      { timeout: 8000 });
  }

  async function toggleSupport(report) {
    if (!user) { onRequireLogin?.(); return; }
    const was = !!report.supported_by_me;
    setItems((rs) => rs.map((r) => (r.id === report.id
      ? { ...r, supported_by_me: !was, support_count: Math.max(0, (r.support_count || 0) + (was ? -1 : 1)) } : r)));
    try {
      const res = was ? await api.unsupport(report.id, deviceToken)
                      : await api.support(report.id, deviceToken);
      setItems((rs) => rs.map((r) => (r.id === report.id
        ? { ...r, support_count: res.support_count, supported_by_me: res.supported_by_me } : r)));
      if (!was) push('Thanks — your support helps this issue get fixed faster.');
    } catch (e) {
      setItems((rs) => rs.map((r) => (r.id === report.id ? report : r)));
      push(e.message, 'error');
    }
  }

  return (
    <section className="citizen">
      <div className="citizen-head">
        <span className="micro" style={{ color: 'var(--cobalt)' }}>Citizen feed · Ahmedabad</span>
        <h1>Your city,<br /><span className="cobalt-text">live.</span></h1>
        <p className="muted citizen-sub">See issues near you, support the ones you see too,
          and report a new one in under a minute.</p>
        <div className="feed-toggle" role="tablist" aria-label="Feed or map">
          <button role="tab" aria-selected={mode === 'feed'} className={mode === 'feed' ? 'active' : ''}
            onClick={() => setMode('feed')}>Feed</button>
          <button role="tab" aria-selected={mode === 'map'} className={mode === 'map' ? 'active' : ''}
            onClick={() => setMode('map')}>Map</button>
        </div>
      </div>

      <div className="stories" aria-label="Filter by issue type">
        <button className={`story${category === '' ? ' active' : ''}`} onClick={() => setCategory('')}>
          <span className="story-ring">◉</span><small>All</small></button>
        {Object.entries(CATEGORY_META).map(([k, m]) => (
          <button key={k} className={`story${category === k ? ' active' : ''}`}
            onClick={() => setCategory(category === k ? '' : k)}>
            <span className="story-ring" style={{ '--ring': m.color }}>{m.icon}</span>
            <small>{m.label}</small></button>
        ))}
      </div>

      <div className="feed-tools">
        <input placeholder="Search area or issue…" value={search} aria-label="Search issues"
          onChange={(e) => setSearch(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option>
          <option value="pending">Reported</option>
          <option value="in_progress">In progress</option>
          <option value="resolved">Resolved</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort feed">
          <option value="newest">Newest first</option>
          <option value="supported">Most supported</option>
          <option value="nearby" disabled={!coords}>Nearest first</option>
        </select>
        <button className="btn ghost" onClick={nearMe}>📍 Near me</button>
      </div>

      {error && <div className="alert error" style={{ margin: '14px 0' }}>{error}
        <button onClick={load}>Retry</button></div>}

      {mode === 'map' ? (
        <div className="card" style={{ padding: 12 }}>
          <MapView reports={items} onSelect={onSelect} />
          <p className="muted small" style={{ padding: '12px 8px 4px' }}>
            {items.filter((r) => r.latitude != null).length} issues pinned. Tap a pin to open it.</p>
        </div>
      ) : loading ? (
        <div className="feed-list">{[1, 2, 3].map((i) => <div key={i} className="feed-card skeleton" />)}</div>
      ) : items.length === 0 ? (
        <div className="empty"><span className="big">◉</span>
          <p>No issues match. {sort === 'nearby' ? 'Try a wider area or newest first.' : 'Be the first to report one.'}</p>
          <button className="btn lime big" onClick={onReport}>Report an issue</button></div>
      ) : (
        <div className="feed-list stagger">
          {items.map((r) => <FeedCard key={r.id} report={r} onSelect={onSelect} onSupport={toggleSupport} />)}
        </div>
      )}
    </section>
  );
}

export function MyReports({ myIds, deviceToken, push, onSelect, onReport, user = null }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [mine, rows] = await Promise.all([
          user ? api.myReports().catch(() => []) : Promise.resolve([]),
          api.feed({ limit: 200, device_token: deviceToken }),
        ]);
        const byId = new Map();
        (rows || []).filter((r) => myIds.includes(r.id)).forEach((r) => byId.set(r.id, r));
        (mine || []).forEach((r) => byId.set(r.id, r)); // account reports win
        if (!cancelled) setItems([...byId.values()]
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
      } catch (e) { if (!cancelled) push(e.message, 'error'); }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [myIds, deviceToken, push, user]);

  async function toggleSupport(report) {
    if (!user) { push('Please log in to support an issue.', 'error'); return; }
    try {
      const res = report.supported_by_me
        ? await api.unsupport(report.id, deviceToken)
        : await api.support(report.id, deviceToken);
      setItems((rs) => rs.map((r) => (r.id === report.id
        ? { ...r, support_count: res.support_count, supported_by_me: res.supported_by_me } : r)));
    } catch (e) { push(e.message, 'error'); }
  }

  return (
    <section className="citizen">
      <div className="citizen-head">
        <span className="micro" style={{ color: 'var(--cobalt)' }}>My reports</span>
        <h1>Track yours.</h1>
        <p className="muted citizen-sub">Reports from your account{user ? ` (${user.name})` : ''},
          with live status — plus any older reports saved on this device.</p>
      </div>
      {loading ? <div className="feed-list"><div className="feed-card skeleton" /></div>
        : items.length === 0 ? (
          <div className="empty"><span className="big">◎</span>
            <p>You have not reported anything on this device yet.</p>
            <button className="btn lime big" onClick={onReport}>Report your first issue</button></div>
        ) : (
          <div className="feed-list stagger">
            {items.map((r) => <FeedCard key={r.id} report={r} onSelect={onSelect} onSupport={toggleSupport} />)}
          </div>
        )}
    </section>
  );
}

export function CitizenHelp({ onReport, onFeed }) {
  const steps = [
    ['1 · Snap', 'Take a clear photo of the pothole, garbage, waterlogging or broken streetlight.'],
    ['2 · AI checks', 'CivicLens AI identifies the issue and how serious it is. You can correct it.'],
    ['3 · Pin it', 'Drop a pin on the map or use your location, add the area, and submit.'],
    ['4 · Track it', 'Follow Reported → In progress → Resolved in My Reports. Neighbours can support it with “I see this too”.'],
  ];
  return (
    <section className="citizen">
      <div className="citizen-head">
        <span className="micro" style={{ color: 'var(--cobalt)' }}>Help</span>
        <h1>Simple.<br /><span className="cobalt-text">For everyone.</span></h1>
      </div>
      <div className="help-grid stagger">
        {steps.map(([t, d]) => (
          <div key={t} className="card help-card"><h3>{t}</h3><p className="muted">{d}</p></div>
        ))}
      </div>
      <div className="card" style={{ marginTop: 10 }}>
        <h3>Good to know</h3>
        <ul className="evidence" style={{ color: 'var(--muted)', lineHeight: 1.6 }}>
          <li>— Log in once; your reports stay tied to your account on any device.</li>
          <li>— Supporting an issue tells authorities more people are affected.</li>
          <li>— CivicLens drafts a complaint you can copy and send to the AMC.</li>
          <li>— Demo reports are marked DEMO and are not real complaints.</li>
          <li>— For emergencies (accident, fire, medical), call 112 first.</li>
        </ul>
        <div className="row gap">
          <button className="btn lime big" onClick={onReport}>Report an issue</button>
          <button className="btn ghost big" onClick={onFeed}>See the feed</button>
        </div>
      </div>
    </section>
  );
}
