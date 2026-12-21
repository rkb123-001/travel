import React, { useState } from 'react';
import { BTYPES, btype, summary, remindersOf, reminderLabel, REMINDER_CHOICES, DEFAULT_REMINDERS } from '../lib/bookings.js';
import { geocode } from '../lib/geo.js';
import LazyInput from './LazyInput.jsx';
import { bookingICS, openICS } from '../lib/ics.js';

// One booking: a compact summary that opens into an editor.
export default function BookingCard({ b, data, actions, can, setSel, open: open0 = false, onClose, leg = false, hideRef = false }) {
  const [open, setOpen] = useState(open0);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const t = btype(b.type);
  const place = b.place_id && data.places.find((p) => p.id === b.place_id);
  const linked = data.stops.filter((s) => s.booking_id === b.id).length;
  const set = (patch) => actions.setBooking(b.id, patch);
  // text inputs save when you leave them
  const inp = (field, props = {}) => (
    <input type="text" disabled={!can} key={b.id + field + b[field]} defaultValue={b[field] || ''} {...props}
      onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
      onBlur={(e) => { const v = e.target.value.trim(); if (v !== (b[field] || '')) set({ [field]: v }); }} />
  );
  const openFile = async (f) => {
    const w = window.open('', '_blank');
    try { const url = await actions.fileUrl(f.path); if (w) w.location = url; else window.location.href = url; } catch (e) { if (w) w.close(); setMsg(e.message); }
  };
  const findOnMap = async () => {
    setBusy(true); setMsg('');
    const g = await geocode(b.location || b.title, data.trip.map_center);
    setBusy(false);
    if (!g) { setMsg('Could not find that on the map. Edit “Where”, or add the place from the map and pick it here.'); return; }
    const id = actions.addPlace({ name: b.title || g.name, addr: g.addr || b.location, lat: g.lat, lng: g.lng, cat: t.cat });
    set({ place_id: id });
    if (setSel) setSel(id);
  };

  if (!open) {
    return (
      <button className={'bk' + (leg ? ' leg' : '')} onClick={() => setOpen(true)}>
        <span className="sym" aria-hidden="true">{t.e}</span>
        <span className="sp">
          <b>{(leg ? String(b.title || '').replace(/^[^:]{2,40}:\s*/, '') : b.title) || t.n}</b>
          <span className="small muted">{[summary(b), !hideRef && b.reference && 'Ref ' + b.reference].filter(Boolean).join(' · ')}</span>
        </span>
        {(b.files || []).length > 0 && <span className="small muted" data-tip={(b.files || []).map((f) => f.name).join(', ')}>📎 {b.files.length}</span>}
      </button>
    );
  }
  return (
    <div className="bk open">
      <div className="row" style={{ border: 0, paddingTop: 0 }}>
        <select value={b.type} disabled={!can} aria-label="Type" onChange={(e) => set({ type: e.target.value })}>
          {Object.entries(BTYPES).map(([k, x]) => <option key={k} value={k}>{x.e} {x.n}</option>)}
        </select>
        {inp('title', { className: 'sp nmin', 'aria-label': 'Booking name' })}
        <button className="mini" aria-label="Close" onClick={() => (onClose ? onClose() : setOpen(false))}>✕</button>
      </div>
      <div className="bgrid">
        <label>Reference{inp('reference')}</label>
        <label>Company{inp('provider')}</label>
        <label>{t.start}<span className="dt">
          <LazyInput type="date" disabled={!can} value={b.start_date || ''} onCommit={(x) => set({ start_date: x })} />
          <LazyInput type="time" disabled={!can} value={b.start_time || ''} onCommit={(x) => set({ start_time: x })} />
        </span></label>
        <label>{t.end}<span className="dt">
          <LazyInput type="date" disabled={!can} value={b.end_date || ''} onCommit={(x) => set({ end_date: x })} />
          <LazyInput type="time" disabled={!can} value={b.end_time || ''} onCommit={(x) => set({ end_time: x })} />
        </span></label>
        <label className="full">Where{inp('location')}</label>
      </div>
      <div className="opts">
        {place
          ? <span>On the map: <button className="lnk" onClick={() => setSel && setSel(place.id)}>{place.name} ↗</button>{can && <button className="lnk muted small" style={{ marginLeft: 8 }} onClick={() => set({ place_id: null })}>unlink</button>}</span>
          : can && (
            <span>Not on the map. <button className="lnk" disabled={busy} onClick={findOnMap}>{busy ? 'Finding…' : 'Find it'}</button>
              {data.places.length > 0 && <> or <select value="" aria-label="Link to a saved place" style={{ width: 'auto', padding: '2px 6px' }} onChange={(e) => e.target.value && set({ place_id: e.target.value })}>
                <option value="">pick a saved place…</option>
                {data.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></>}
            </span>
          )}
        <span>{linked ? `On the calendar (${linked} item${linked > 1 ? 's' : ''}). Changing dates or times here moves ${linked > 1 ? 'them' : 'it'} too.` : (can && b.start_date
          ? <button className="lnk" onClick={() => { const k = actions.addBookingToCalendar(b.id); if (!k) setMsg('Its dates are outside this trip.'); }}>Add to calendar</button>
          : 'Not on the calendar.')}</span>
      </div>
      {(b.details || []).map((d, i) => (
        <div key={i + d.k + d.v} className="row">
          <input type="text" style={{ width: '32%' }} disabled={!can} defaultValue={d.k} aria-label="Label" onBlur={(e) => e.target.value !== d.k && set({ details: b.details.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)) })} />
          <input type="text" className="sp" disabled={!can} defaultValue={d.v} aria-label="Detail" onBlur={(e) => e.target.value !== d.v && set({ details: b.details.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)) })} />
          {can && <button className="mini" aria-label="Remove detail" onClick={() => set({ details: b.details.filter((_, j) => j !== i) })}>✕</button>}
        </div>
      ))}
      <div className="rems">
        <span className="small muted">🔔 Reminders</span>
        {remindersOf(b).map((r, i) => (
          <span key={i} className="file">{reminderLabel(b, r)}{can && <button className="mini" aria-label="Remove reminder" onClick={() => set({ reminders: remindersOf(b).filter((_, j) => j !== i) })}>✕</button>}</span>
        ))}
        {!remindersOf(b).length && <span className="small muted">none</span>}
        {can && b.type !== 'stay' && (
          <select className="addrem" value="" aria-label="Add a reminder" onChange={(e) => { if (!e.target.value) return; const [at, min] = e.target.value.split(':'); const r = { at, min: +min }; const cur = remindersOf(b); if (!cur.some((x) => x.at === r.at && x.min === r.min)) set({ reminders: [...cur, r].sort((x, y) => (x.at === y.at ? y.min - x.min : x.at === 'start' ? -1 : 1)) }); }}>
            <option value="">+ Add</option>
            {REMINDER_CHOICES.map((m) => <option key={'s' + m} value={'start:' + m}>{reminderLabel(b, { at: 'start', min: m })}</option>)}
            {b.type === 'car' && REMINDER_CHOICES.map((m) => <option key={'e' + m} value={'end:' + m}>{reminderLabel(b, { at: 'end', min: m })}</option>)}
          </select>
        )}
        {can && b.type === 'stay' && remindersOf(b).length < 2 && <button className="lnk small" onClick={() => set({ reminders: DEFAULT_REMINDERS.stay })}>Reset</button>}
      </div>
      <div className="files">
        {(b.files || []).map((f) => (
          <span key={f.path} className="file">
            <button className="lnk" onClick={() => openFile(f)}>📎 {f.name}</button>
            {can && <button className="mini" aria-label={'Remove ' + f.name} onClick={() => window.confirm('Remove ' + f.name + '?') && actions.removeBookingFile(b.id, f.path)}>✕</button>}
          </span>
        ))}
      </div>
      {msg && <p className="err small">{msg}</p>}
      {can && (
        <div className="row">
          <button className="btn" onClick={() => set({ details: [...(b.details || []), { k: '', v: '' }] })}>+ Add a detail</button>
          {b.start_date && <button className="btn" onClick={() => openICS(bookingICS(b, data.places), b.title || t.n)}>Add to Apple Calendar</button>}
          <label className="btn">Attach file<input type="file" multiple hidden onChange={(e) => { if (e.target.files.length) actions.addBookingFiles(b.id, Array.from(e.target.files)); e.target.value = ''; }} /></label>
          <span className="sp" />
          <button className="btn danger" onClick={() => { if (window.confirm(`Delete “${b.title || t.n}”${linked ? ' and its calendar items' : ''}${(b.files || []).length ? ' and attached files' : ''}?`)) { actions.removeBooking(b.id); if (onClose) onClose(); } }}>Delete booking</button>
        </div>
      )}
    </div>
  );
}
