import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';

const AHMEDABAD = [23.0225, 72.5714];

/**
 * Map-based location picker: click anywhere on the map (or drag the pin,
 * search for a place, or use GPS) instead of typing latitude/longitude.
 * Calls onChange({ latitude, longitude, area }) with string coordinates
 * ready for the report form, and an area label when reverse geocoding
 * finds one.
 */
export default function LocationPicker({ latitude, longitude, onChange, push }) {
  const ref = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);

  async function reverseGeocode(lat, lng) {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16`,
      );
      if (!res.ok) return '';
      const data = await res.json();
      const a = data.address || {};
      return [a.road || a.neighbourhood || a.suburb, a.city || a.town]
        .filter(Boolean).join(', ');
    } catch {
      return '';
    }
  }

  async function pick(lat, lng, { pan = false } = {}) {
    const area = await reverseGeocode(lat, lng);
    onChangeRef.current({
      latitude: lat.toFixed(6),
      longitude: lng.toFixed(6),
      area,
    });
    if (pan && mapRef.current) mapRef.current.setView([lat, lng], 16);
  }

  useEffect(() => {
    if (!ref.current || mapRef.current) return undefined;
    const map = L.map(ref.current).setView(AHMEDABAD, 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    map.on('click', (e) => pick(e.latlng.lat, e.latlng.lng));
    mapRef.current = map;
    // Leaflet needs a size recalculation when mounted inside a form layout.
    setTimeout(() => map.invalidateSize(), 100);
    return () => { map.remove(); mapRef.current = null; markerRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const lat = parseFloat(latitude);
    const lng = parseFloat(longitude);
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      if (markerRef.current) { markerRef.current.remove(); markerRef.current = null; }
      return;
    }
    const icon = L.divIcon({
      className: 'pin-icon',
      html: '<div class="pin picker-pin">📍</div>',
      iconSize: [36, 36], iconAnchor: [18, 36],
    });
    if (!markerRef.current) {
      markerRef.current = L.marker([lat, lng], { icon, draggable: true }).addTo(map);
      markerRef.current.on('dragend', () => {
        const pos = markerRef.current.getLatLng();
        pick(pos.lat, pos.lng);
      });
    } else {
      markerRef.current.setLatLng([lat, lng]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latitude, longitude]);

  async function searchPlace(e) {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(`${query}, Ahmedabad`)}`,
      );
      const results = await res.json();
      if (!results.length) {
        push('Place not found. Try a landmark name, or click on the map.', 'error');
        return;
      }
      await pick(parseFloat(results[0].lat), parseFloat(results[0].lon), { pan: true });
      push('Location set from search 📍');
    } catch {
      push('Search failed. Click on the map to set the location instead.', 'error');
    } finally {
      setSearching(false);
    }
  }

  function useGps() {
    if (!navigator.geolocation) {
      push('Geolocation is not supported by this browser.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        await pick(pos.coords.latitude, pos.coords.longitude, { pan: true });
        push('Location captured 📍');
      },
      () => push('Could not get your location. Click on the map instead.', 'error'),
    );
  }

  const hasLocation = latitude && longitude;

  return (
    <div className="location-picker">
      <span className="picker-label">📍 Location — click on the map to drop a pin</span>
      <div className="picker-search">
        <input
          value={query}
          placeholder="Search a place, e.g. CG Road, Maninagar, LJ University…"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') searchPlace(e); }}
        />
        <button type="button" className="btn ghost" onClick={searchPlace} disabled={searching}>
          {searching ? 'Searching…' : 'Search'}
        </button>
        <button type="button" className="btn ghost" onClick={useGps}>Use my location</button>
      </div>
      <div ref={ref} className="map picker-map" role="application"
        aria-label="Map to select the issue location in Ahmedabad" />
      <p className="muted small picker-status">
        {hasLocation
          ? <>Selected: <strong>{Number(latitude).toFixed(5)}, {Number(longitude).toFixed(5)}</strong>
            {' '}— drag the pin or click elsewhere to adjust.{' '}
            <button type="button" className="link-btn"
              onClick={() => onChange({ latitude: '', longitude: '', area: '' })}>
              Clear
            </button></>
          : 'No location selected yet. Click on the map, search a place, or use your current location.'}
      </p>
    </div>
  );
}
