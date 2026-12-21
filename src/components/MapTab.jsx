import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { CATS } from '../lib/constants.js';
import { searchPlaces } from '../lib/geo.js';
import PlaceSheet from './PlaceSheet.jsx';

export default function MapTab({ data, actions, can, sel, setSel, pinMode, setPinMode, visible }) {
  const host = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const fitted = useRef(false);
  const stateRef = useRef({});
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [added, setAdded] = useState(null);

  const { places, stops, trip } = data;
  stateRef.current = { pinMode, sel, actions, can };

  // create map once
  useEffect(() => {
    const c = trip.map_center;
    const m = L.map(host.current, { zoomControl: true, attributionControl: true }).setView(c ? [c.lat, c.lng] : [20, 0], c ? c.zoom : 2);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    m.on('click', (e) => {
      const { pinMode: pm, sel: s, actions: a, can: ok } = stateRef.current;
      if (!pm || !ok) return;
      const ll = { lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) };
      if (pm === 'move' && s) a.setPlace(s, ll);
      else if (pm === 'new') { const id = a.addPlace({ name: 'New place', ...ll }); setAdded(id); setSel(id); }
      setPinMode(null);
    });
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []); // eslint-disable-line

  useEffect(() => { if (visible && map.current) setTimeout(() => map.current && map.current.invalidateSize(), 60); }, [visible]);

  const fitAll = () => {
    const pts = places.filter((p) => p.lat != null).map((p) => [p.lat, p.lng]);
    if (pts.length === 1) map.current.setView(pts[0], 14);
    else if (pts.length) map.current.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
  };
  useEffect(() => {
    if (!fitted.current && places.some((p) => p.lat != null)) { fitted.current = true; setTimeout(fitAll, 80); }
  }, [places]); // eslint-disable-line

  // markers
  useEffect(() => {
    const g = layer.current; if (!g) return;
    g.clearLayers();
    places.filter((p) => p.lat != null).forEach((p) => {
      const cat = CATS[p.cat] || CATS.idea;
      const days = stops.filter((s) => s.place_id === p.id).map((s) => s.day_idx + 1);
      const badge = days.length ? `<span class="pd">${Math.min(...days)}</span>` : '';
      const icon = L.divIcon({
        className: '', iconSize: [26, 26], iconAnchor: [13, 13],
        html: `<div data-tip="${String(p.name).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;')}" class="pin${p.id === sel ? ' sel' : ''}${p.done ? ' done' : ''}" style="background:${cat.c}">${cat.e}${badge}</div>`,
      });
      const draggable = can && p.id === sel;
      const mk = L.marker([p.lat, p.lng], { icon, draggable, keyboard: false, zIndexOffset: p.id === sel ? 1000 : 0 });
      mk.on('click', (e) => { L.DomEvent.stopPropagation(e); setSel(p.id); });
      mk.on('dragend', () => { const ll = mk.getLatLng(); actions.setPlace(p.id, { lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) }); });
      mk.addTo(g);
    });
  }, [places, stops, sel, can]); // eslint-disable-line

  // fly to selection
  useEffect(() => {
    const p = places.find((x) => x.id === sel);
    if (p && p.lat != null && map.current) map.current.flyTo([p.lat, p.lng], Math.max(map.current.getZoom(), 14), { duration: 0.6 });
  }, [sel]); // eslint-disable-line

  // zoom-scaled pins (shrink when zoomed out)
  useEffect(() => {
    const m = map.current; if (!m) return;
    const f = () => { const z = m.getZoom(); host.current.style.setProperty('--ps', String(z >= 13 ? 1 : z >= 10 ? 0.8 : 0.6)); };
    m.on('zoomend', f); f();
    return () => m.off('zoomend', f);
  }, []);

  const seq = useRef(0);
  const cache = useRef(new Map());
  const run = async (text) => {
    const my = ++seq.current;
    const hit = cache.current.get(text.toLowerCase());
    if (hit) { setResults(hit); setMsg(hit.length ? '' : 'No matches. Try a fuller name or add the town.'); return; }
    setBusy(true); setMsg('');
    try {
      const c = map.current && map.current.getCenter();
      const r = await searchPlaces(text, c ? { lat: c.lat, lng: c.lng } : null);
      if (my !== seq.current) return;
      cache.current.set(text.toLowerCase(), r);
      setResults(r); if (!r.length) setMsg('No matches. Try a fuller name or add the town.');
    } catch (x) { if (my === seq.current) setMsg(x.message); }
    if (my === seq.current) setBusy(false);
  };
  const doSearch = (e) => { e.preventDefault(); if (q.trim()) run(q.trim()); };
  // search as you type (after a short pause)
  useEffect(() => {
    const text = q.trim();
    if (text.length < 3) return undefined;
    const t = setTimeout(() => run(text), 400);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line
  const pick = (r) => {
    if (!can) { map.current.flyTo([r.lat, r.lng], 15); setResults(null); return; }
    const id = actions.addPlace({ name: r.name, addr: r.addr, lat: r.lat, lng: r.lng, cat: r.cat });
    if (!data.trip.map_center && !places.some((p) => p.lat != null)) actions.setTrip({ map_center: { lat: r.lat, lng: r.lng, zoom: 12 } });
    setResults(null); setQ(''); setAdded(id); setSel(id);
  };
  const sheetPlace = places.find((p) => p.id === sel);

  return (
    <div className="maparea">
      <style>{`.pin{transform:scale(var(--ps,1))}.pin.sel{transform:scale(calc(var(--ps,1)*1.2))}`}</style>
      <div className="leaflet-host" ref={host} style={{ cursor: pinMode ? 'crosshair' : undefined }} />
      <div className="mapbar">
        <form className="search" onSubmit={doSearch}>
          <input type="text" aria-label="Search for a place" placeholder={can ? 'Search to add a place…' : 'Search the map…'} value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) { setResults(null); setMsg(''); } }} />
          <button className="btn pri" disabled={busy}>{busy ? '…' : 'Search'}</button>
        </form>
        {can && <button className="btn" onClick={() => setPinMode(pinMode === 'new' ? null : 'new')} title="Drop a pin on the map">+ Pin</button>}
        <button className="btn" onClick={fitAll} title="Show all pins">Fit</button>
      </div>
      {(results || msg) && (
        <div className="results">
          {msg && <div className="note" style={{ padding: 12 }}>{msg}</div>}
          {results && results.map((r, i) => (
            <button key={i} onClick={() => pick(r)}>
              <b>{r.name}</b><div className="muted small">{r.addr}</div>
            </button>
          ))}
          <button onClick={() => { setResults(null); setMsg(''); }} className="muted small">Close</button>
        </div>
      )}
      {pinMode && (
        <div className="hint">{pinMode === 'move' ? 'Tap the map to move the pin' : 'Tap the map to drop a pin'}
          <button className="mini" onClick={() => setPinMode(null)}>Cancel</button></div>
      )}
      {sheetPlace && !pinMode && (
        <PlaceSheet key={sheetPlace.id} place={sheetPlace} data={data} actions={actions} can={can} onClose={() => { setSel(null); setAdded(null); }} isNew={sheetPlace.id === added} setPinMode={setPinMode} />
      )}
    </div>
  );
}
