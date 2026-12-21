import React, { useState } from 'react';
import { CATS } from '../lib/constants.js';
import { fmtDay, dayRange, dayLabel, isTripDay } from '../lib/dates.js';
import { gmapsUrl, parseLL } from '../lib/geo.js';

export default function PlaceSheet({ place: p, data, actions, can, onClose, setPinMode, isNew }) {
  const { trip, stops } = data;
  const [ll, setLl] = useState('');
  const [llErr, setLlErr] = useState('');
  const [lab, setLab] = useState('');
  const [url, setUrl] = useState('');
  const mine = stops.filter((s) => s.place_id === p.id);
  const [lo, hi] = dayRange(trip);
  const range = Array.from({ length: hi - lo + 1 }, (_, k) => lo + k);
  const lbl = (i) => (isTripDay(trip, i) ? dayLabel(trip, i) + ' · ' : dayLabel(trip, i) + ' · ') + fmtDay(trip, i);
  const dis = !can;

  const applyLL = () => {
    const r = parseLL(ll);
    if (!r) { setLlErr('Could not find coordinates in that. Paste a Google Maps link or "lat, lng".'); return; }
    actions.setPlace(p.id, r); setLl(''); setLlErr('');
  };
  const addLink = (e) => {
    e.preventDefault();
    let u = url.trim(); if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    actions.setPlace(p.id, { links: [...(p.links || []), { l: lab.trim() || 'Link', u }] });
    setLab(''); setUrl('');
  };

  return (
    <div className="sheet" role="dialog" aria-label={p.name}>
      <div className="row" style={{ border: 0, padding: 0 }}>
        <span className="sym" aria-hidden="true">{(CATS[p.cat] || CATS.idea).e}</span>
        <input type="text" className="sp" style={{ fontWeight: 700, fontSize: 16 }} aria-label="Place name" disabled={dis} defaultValue={p.name}
          onBlur={(e) => e.target.value.trim() && e.target.value !== p.name && actions.setPlace(p.id, { name: e.target.value.trim() })} />
        <button className="btn" onClick={onClose} aria-label="Close">✕</button>
      </div>
      {isNew && can && (
        <div className="saved" role="status">
          <b>✓ Saved to this trip.</b> It's now in your Places list. Pick a day to put it in your plan, or tap Done.
          <div className="row" style={{ border: 0, padding: '8px 0 0' }}>
            <select aria-label="Add to day now" value="" onChange={(e) => { if (e.target.value !== '') { actions.addStop(+e.target.value, { place_id: p.id }); } }}>
              <option value="">Add to a day…</option>
              {range.map((i) => <option key={i} value={i}>{lbl(i)}</option>)}
            </select>
            <button className="btn pri" onClick={onClose}>Done</button>
          </div>
        </div>
      )}
      <div className="grid2" style={{ marginTop: 8 }}>
        <div>
          <label className="f" htmlFor="pc">Category</label>
          <select id="pc" disabled={dis} value={p.cat} onChange={(e) => actions.setPlace(p.id, { cat: e.target.value })}>
            {Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v.e} {v.n}</option>)}
          </select>
        </div>
        {!isNew && (        <div>
          <label className="f" htmlFor="pa">Add to day</label>
          <select id="pa" disabled={dis} value="" onChange={(e) => { if (e.target.value !== '') actions.addStop(+e.target.value, { place_id: p.id }); }}>
            <option value="">Choose a day…</option>
            {range.map((i) => <option key={i} value={i}>{lbl(i)}</option>)}
          </select>
        </div>)}
      </div>
      {mine.length > 0 && (
        <div className="chips">
          {mine.map((s) => (
            <span key={s.id} className="tag">{dayLabel(trip, s.day_idx)} · {fmtDay(trip, s.day_idx, { weekday: 'short' })}
              {can && <button className="mini" style={{ marginLeft: 4, padding: '0 5px' }} aria-label="Remove from this day" onClick={() => actions.removeStop(s.id)}>✕</button>}</span>
          ))}
        </div>
      )}
      {can && !isNew && <p className="autosave">Changes save automatically.</p>}
      <label className="f" htmlFor="pn">Notes</label>
      <textarea id="pn" disabled={dis} defaultValue={p.note} onBlur={(e) => e.target.value !== p.note && actions.setPlace(p.id, { note: e.target.value })} />
      <label className="f" htmlFor="pad">Address</label>
      <input id="pad" type="text" disabled={dis} defaultValue={p.addr} onBlur={(e) => e.target.value !== p.addr && actions.setPlace(p.id, { addr: e.target.value })} />

      <label className="f">Links</label>
      {(p.links || []).map((l, i) => (
        <div key={i} className="row">
          <a className="sp" href={l.u} target="_blank" rel="noopener noreferrer">{l.l} ↗</a>
          {can && <button className="mini" aria-label="Remove link" onClick={() => actions.setPlace(p.id, { links: p.links.filter((_, j) => j !== i) })}>✕</button>}
        </div>
      ))}
      {can && (
        <form className="row" onSubmit={addLink} style={{ border: 0 }}>
          <input type="text" style={{ width: 110 }} placeholder="Label" value={lab} onChange={(e) => setLab(e.target.value)} aria-label="Link label" />
          <input type="text" className="sp" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Link address" />
          <button className="btn">Add</button>
        </form>
      )}

      <div className="row">
        <a className="btn" href={gmapsUrl(p)} target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a>
        {can && <button className="btn" onClick={() => setPinMode('move')}>{p.lat == null ? 'Place pin' : 'Move pin'}</button>}
        {can && <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={!!p.done} onChange={(e) => actions.setPlace(p.id, { done: e.target.checked })} /> Done</label>}
      </div>
      {can && (
        <>
          <label className="f" htmlFor="pll">Set exact pin from a Google Maps link or "lat, lng"</label>
          <div className="row" style={{ border: 0, padding: 0 }}>
            <input id="pll" type="text" className="sp" value={ll} onChange={(e) => setLl(e.target.value)} placeholder="Paste here" />
            <button className="btn" onClick={applyLL}>Set</button>
          </div>
          {llErr && <p className="err small">{llErr}</p>}
          <div className="row"><button className="btn danger" onClick={() => { if (window.confirm('Delete this place? It will also be removed from any days.')) { onClose(); actions.removePlace(p.id); } }}>Delete place</button></div>
        </>
      )}
    </div>
  );
}
