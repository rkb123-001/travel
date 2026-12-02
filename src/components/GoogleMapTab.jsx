import React, { useEffect, useRef, useState } from 'react';
import { CATS } from '../lib/constants.js';
import { guessCat } from '../lib/geo.js';
import { loadGoogle } from '../lib/google.js';
import PlaceSheet from './PlaceSheet.jsx';

const num = (v) => (typeof v === 'function' ? v() : v);

export default function GoogleMapTab({ data, actions, can, sel, setSel, pinMode, setPinMode, visible }) {
  const host = useRef(null);
  const gm = useRef(null);      // google.maps namespace
  const map = useRef(null);
  const markers = useRef([]);
  const fitted = useRef(false);
  const token = useRef(null);
  const seq = useRef(0);
  const stateRef = useRef({});
  const [ready, setReady] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [added, setAdded] = useState(null);

  const { places, stops, trip } = data;
  stateRef.current = { pinMode, sel, actions, can };

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const g = await loadGoogle();
        const { Map } = await g.maps.importLibrary('maps');
        await g.maps.importLibrary('marker');
        await g.maps.importLibrary('places');
        if (dead) return;
        gm.current = g.maps;
        const c = trip.map_center;
        const m = new Map(host.current, {
          center: c ? { lat: c.lat, lng: c.lng } : { lat: 20, lng: 0 }, zoom: c ? c.zoom : 2,
          mapId: 'DEMO_MAP_ID', colorScheme: 'DARK', gestureHandling: 'greedy',
          clickableIcons: false, streetViewControl: false, mapTypeControl: false, fullscreenControl: false,
        });
        m.addListener('click', (e) => {
          const { pinMode: pm, sel: s, actions: a, can: ok } = stateRef.current;
          if (!pm || !ok) return;
          const ll = { lat: +e.latLng.lat().toFixed(6), lng: +e.latLng.lng().toFixed(6) };
          if (pm === 'move' && s) a.setPlace(s, ll);
          else if (pm === 'new') { const id = a.addPlace({ name: 'New place', ...ll }); setAdded(id); setSel(id); }
          setPinMode(null);
        });
        const scale = () => { const z = m.getZoom(); host.current && host.current.style.setProperty('--ps', String(z >= 13 ? 1 : z >= 10 ? 0.8 : 0.6)); };
        m.addListener('zoom_changed', scale); scale();
        map.current = m;
        token.current = new g.maps.places.AutocompleteSessionToken();
        setReady(true);
      } catch (e) { setMsg(e.message); }
    })();
    return () => { dead = true; };
  }, []); // eslint-disable-line

  useEffect(() => { if (visible && map.current && gm.current) setTimeout(() => gm.current.event.trigger(map.current, 'resize'), 60); }, [visible]);

  const fitAll = () => {
    const pts = places.filter((p) => p.lat != null);
    if (!map.current || !pts.length) return;
    if (pts.length === 1) { map.current.setCenter({ lat: pts[0].lat, lng: pts[0].lng }); map.current.setZoom(14); return; }
    const b = new gm.current.LatLngBounds();
    pts.forEach((p) => b.extend({ lat: p.lat, lng: p.lng }));
    map.current.fitBounds(b, 40);
  };
  useEffect(() => {
    if (ready && !fitted.current && places.some((p) => p.lat != null)) { fitted.current = true; setTimeout(fitAll, 80); }
  }, [ready, places]); // eslint-disable-line

  // pins
  useEffect(() => {
    if (!ready) return;
    markers.current.forEach((mk) => { mk.map = null; });
    markers.current = [];
    places.filter((p) => p.lat != null).forEach((p) => {
      const cat = CATS[p.cat] || CATS.idea;
      const days = stops.filter((s) => s.place_id === p.id).map((s) => s.day_idx + 1);
      const el = document.createElement('div');
      el.className = 'pin' + (p.id === sel ? ' sel' : '') + (p.done ? ' done' : '');
      el.style.background = cat.c;
      el.textContent = cat.e;
      el.setAttribute('data-tip', p.name);
      if (days.length) { const b = document.createElement('span'); b.className = 'pd'; b.textContent = Math.min(...days); el.appendChild(b); }
      const mk = new gm.current.marker.AdvancedMarkerElement({
        map: map.current, position: { lat: p.lat, lng: p.lng }, content: el,
        gmpDraggable: can && p.id === sel, gmpClickable: true, zIndex: p.id === sel ? 1000 : 1,
      });
      mk.addListener('click', () => setSel(p.id));
      mk.addListener('dragend', () => { const pos = mk.position; actions.setPlace(p.id, { lat: +num(pos.lat).toFixed(6), lng: +num(pos.lng).toFixed(6) }); });
      markers.current.push(mk);
    });
  }, [ready, places, stops, sel, can]); // eslint-disable-line

  useEffect(() => {
    const p = places.find((x) => x.id === sel);
    if (p && p.lat != null && map.current) { map.current.panTo({ lat: p.lat, lng: p.lng }); if (map.current.getZoom() < 14) map.current.setZoom(14); }
  }, [sel]); // eslint-disable-line

  const run = async (text) => {
    const my = ++seq.current;
    setBusy(true); setMsg('');
    try {
      const { AutocompleteSuggestion } = gm.current.places;
      const c = map.current.getCenter();
      const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: text, sessionToken: token.current, locationBias: { center: { lat: c.lat(), lng: c.lng() }, radius: 50000 },
      });
      if (my !== seq.current) return;
      const list = suggestions.filter((s) => s.placePrediction).map((s) => ({ pred: s.placePrediction, name: s.placePrediction.mainText.text, addr: s.placePrediction.secondaryText ? s.placePrediction.secondaryText.text : '' }));
      setResults(list); if (!list.length) setMsg('No matches. Try a fuller name or add the town.');
    } catch (x) { if (my === seq.current) setMsg(x.message || 'Search failed'); }
    if (my === seq.current) setBusy(false);
  };
  const doSearch = (e) => { e.preventDefault(); if (q.trim() && ready) run(q.trim()); };
  useEffect(() => {
    const text = q.trim();
    if (!ready || text.length < 2) return undefined;
    const t = setTimeout(() => run(text), 300);
    return () => clearTimeout(t);
  }, [q, ready]); // eslint-disable-line

  const pick = async (r) => {
    try {
      const place = r.pred.toPlace();
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location', 'types'] });
      token.current = new gm.current.places.AutocompleteSessionToken();
      const lat = +place.location.lat().toFixed(6), lng = +place.location.lng().toFixed(6);
      if (!can) { map.current.panTo({ lat, lng }); map.current.setZoom(15); setResults(null); return; }
      const id = actions.addPlace({ name: place.displayName || r.name, addr: place.formattedAddress || '', lat, lng, cat: guessCat({ type: (place.types || []).join(' ') }) });
      if (!trip.map_center && !places.some((p) => p.lat != null)) actions.setTrip({ map_center: { lat, lng, zoom: 12 } });
      setResults(null); setQ(''); setAdded(id); setSel(id);
    } catch (x) { setMsg(x.message || 'Could not load that place'); }
  };
  const sheetPlace = places.find((p) => p.id === sel);

  return (
    <div className="maparea">
      <style>{`.pin{transform:scale(var(--ps,1))}.pin.sel{transform:scale(calc(var(--ps,1)*1.2))}`}</style>
      <div className="leaflet-host" ref={host} style={{ cursor: pinMode ? 'crosshair' : undefined }} />
      <div className="mapbar" style={{ left: 10 }}>
        <form className="search" onSubmit={doSearch}>
          <input type="text" aria-label="Search for a place" placeholder={can ? 'Search Google to add a place…' : 'Search the map…'} value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) { setResults(null); setMsg(''); } }} />
          <button className="btn pri" disabled={busy || !ready}>{busy ? '…' : 'Search'}</button>
        </form>
        {can && <button className="btn" onClick={() => setPinMode(pinMode === 'new' ? null : 'new')}>+ Pin</button>}
        <button className="btn" onClick={fitAll}>Fit</button>
      </div>
      {(results || msg) && (
        <div className="results">
          {msg && <div className="note err" style={{ padding: 12 }}>{msg}</div>}
          {results && results.map((r, i) => (
            <button key={i} onClick={() => pick(r)}><b>{r.name}</b><div className="muted small">{r.addr}</div></button>
          ))}
          <button onClick={() => { setResults(null); setMsg(''); }} className="muted small">Close</button>
        </div>
      )}
      {pinMode && <div className="hint">{pinMode === 'move' ? 'Tap the map to move the pin' : 'Tap the map to drop a pin'}<button className="mini" onClick={() => setPinMode(null)}>Cancel</button></div>}
      {sheetPlace && !pinMode && <PlaceSheet key={sheetPlace.id} place={sheetPlace} data={data} actions={actions} can={can} onClose={() => { setSel(null); setAdded(null); }} isNew={sheetPlace.id === added} setPinMode={setPinMode} />}
    </div>
  );
}
