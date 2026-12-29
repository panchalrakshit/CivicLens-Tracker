export const CATEGORY_META = {
  pothole: { label: 'Pothole', icon: '🕳️', color: '#E8321E' },
  garbage: { label: 'Garbage', icon: '🗑️', color: '#009E7E' },
  waterlogging: { label: 'Waterlogging', icon: '🌊', color: '#245BFF' },
  broken_streetlight: { label: 'Broken Streetlight', icon: '💡', color: '#F59E0B' },
  other: { label: 'Other / Normal', icon: '✅', color: '#626A73' },
};

export function BarChart({ data, colorFor }) {
  const entries = Object.entries(data || {});
  const max = Math.max(1, ...entries.map(([, v]) => v));
  return (
    <div className="bars">
      {entries.map(([key, value]) => (
        <div className="bar-row" key={key}>
          <span className="bar-label">{CATEGORY_META[key]?.label || key.replace('_', ' ')}</span>
          <div className="bar-track">
            <div
              className="bar-fill"
              style={{ width: `${(value / max) * 100}%`, background: colorFor ? colorFor(key) : 'var(--accent)' }}
            />
          </div>
          <span className="bar-value">{value}</span>
        </div>
      ))}
    </div>
  );
}

export function Donut({ data }) {
  const entries = Object.entries(data || {}).filter(([, v]) => v > 0);
  const total = entries.reduce((s, [, v]) => s + v, 0) || 1;
  const colors = { pending: '#F59E0B', in_progress: '#245BFF', resolved: '#009E7E' };
  let acc = 0;
  const segments = entries.map(([key, value]) => {
    const start = (acc / total) * 360;
    acc += value;
    const end = (acc / total) * 360;
    return `${colors[key] || '#626A73'} ${start}deg ${end}deg`;
  });
  return (
    <div className="donut-wrap">
      <div className="donut" style={{ background: `conic-gradient(${segments.join(', ') || '#D9DCD4 0deg 360deg'})` }}>
        <div className="donut-hole">{total === 1 && entries.length === 0 ? 0 : total}<small>reports</small></div>
      </div>
      <ul className="legend">
        {Object.keys(colors).map((key) => (
          <li key={key}><span className="dot" style={{ background: colors[key] }} />
            {key.replace('_', ' ')}: <strong>{data?.[key] ?? 0}</strong></li>
        ))}
      </ul>
    </div>
  );
}

export function SeverityBadge({ severity }) {
  severity = Math.min(5, Math.max(1, Math.round(Number(severity) || 1)));
  return (
    <span className={`sev sev-${severity}`} title={`Severity ${severity} of 5`}>
      {'●'.repeat(severity)}{'○'.repeat(5 - severity)} {severity}/5
    </span>
  );
}
