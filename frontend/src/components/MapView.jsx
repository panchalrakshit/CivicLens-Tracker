import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { CATEGORY_META } from './Charts.jsx';

const AHMEDABAD = [23.0225, 72.5714];

export default function MapView({ reports, onSelect }) {
  const ref = useRef(null);
  const mapRef = useRef(null);

  useEffect(() => {
    if (!ref.current || mapRef.current) return;
    const map = L.map(ref.current).setView(AHMEDABAD, 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const layer = L.layerGroup().addTo(map);
    const pinned = reports.filter((r) => r.latitude != null && r.longitude != null);
    pinned.forEach((r) => {
      const meta = CATEGORY_META[r.category] || CATEGORY_META.other;
      const icon = L.divIcon({
        className: 'pin-icon',
        html: `<div class="pin" style="background:${meta.color}">${meta.icon}</div>`,
        iconSize: [34, 34], iconAnchor: [17, 34],
      });
      L.marker([r.latitude, r.longitude], { icon })
        .addTo(layer)
        .bindPopup(`<strong>${r.title}</strong><br/>${meta.label} · Severity ${r.severity}/5<br/>Status: ${r.status.replace('_', ' ')}<br/>${r.area || ''}`)
        .on('click', () => onSelect && onSelect(r));
    });
    if (pinned.length) {
      map.fitBounds(pinned.map((r) => [r.latitude, r.longitude]), { padding: [40, 40], maxZoom: 14 });
    }
    return () => layer.remove();
  }, [reports, onSelect]);

  return <div ref={ref} className="map" role="application" aria-label="Map of reported civic issues in Ahmedabad" />;
}
