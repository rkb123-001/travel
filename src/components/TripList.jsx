import React, { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import * as offline from '../lib/offline.js';
import { fmtRange, toISO } from '../lib/dates.js';
import { validateBundle } from '../lib/importer.js';

export default function TripList({ user, go }) {
  const [trips, setTrips] = useState(null);
  const [err, setErr] = useState('');
  const [form, setForm] = useState(null);
  const file = useRef(null);

  const [off, setOff] = useState(null);
  const load = () => api.listTrips(user)
    .then((t) => { setTrips(t); setOff(null); offline.save('trips-' + user.id, t); })
    .catch((e) => { const s = offline.isNetErr(e) && offline.load('trips-' + user.id); if (s) { setTrips(s.data); setOff(s.at); } else setErr(e.message); });
  useEffect(() => { const h = () => load(); window.addEventListener('online', h); return () => window.removeEventListener('online', h); }, []); // eslint-disable-line
  useEffect(() => { load(); }, []); // eslint-disable-line

  const newForm = () => {
    const d = new Date(); d.setUTCDate(d.getUTCDate() + 30);
    const e = new Date(d); e.setUTCDate(e.getUTCDate() + 6);
    setForm({ title: '', start_date: toISO(d), end_date: toISO(e) });
  };
  const create = async (ev) => {
    ev.preventDefault();
    setErr('');
    if (form.end_date < form.start_date) { setErr('The end date must be on or after the start date.'); return; }
    try {
      const t = await api.createTrip({ title: form.title.trim() || 'Untitled trip', start_date: form.start_date, end_date: form.end_date });
      go('/trip/' + t.id);
    } catch (e) { setErr(e.message); }
  };
  const onFile = async (ev) => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    try {
      const b = validateBundle(JSON.parse(await f.text()));
      const t = await api.importBundle(b);
      go('/trip/' + t.id);
    } catch (e) { setErr(e.message || 'Could not import that file.'); }
  };

  const mine = (trips || []).filter((t) => t.role === 'owner');
  const shared = (trips || []).filter((t) => t.role !== 'owner');
  const card = (t) => (
    <button key={t.id} className="tripcard" onClick={() => go('/trip/' + t.id)}>
      <div style={{ flex: 1 }}>
        <div className="t">{t.title}</div>
        <div className="muted small">{fmtRange(t)}</div>
      </div>
      <span className={'badge' + (t.role === 'owner' ? ' owner' : '')}>{t.role === 'owner' ? 'Private' : t.role}</span>
    </button>
  );
  return (
    <div className="page">
      <h1>Your trips</h1>
      {off && <div className="offline">No signal: showing your trips as saved on this device at {new Date(off).toLocaleString('en-AU', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' })}.</div>}
      <div className="seg" style={{ margin: '10px 0 4px' }}>
        <button className="btn pri" onClick={newForm}>+ New trip</button>
        <button className="btn" onClick={() => file.current.click()}>Import trip file</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={onFile} />
      </div>
      {err && <p className="err small">{err}</p>}
      {form && (
        <form className="card" onSubmit={create}>
          <label className="f" htmlFor="nt">Trip name</label>
          <input id="nt" type="text" autoFocus value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Lisbon in spring" />
          <div className="grid2">
            <div><label className="f" htmlFor="sd">Start</label><input id="sd" type="date" required value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></div>
            <div><label className="f" htmlFor="ed">End</label><input id="ed" type="date" required value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></div>
          </div>
          <div className="seg" style={{ marginTop: 12 }}>
            <button className="btn pri">Create trip</button>
            <button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button>
          </div>
          <p className="small muted">New trips are private. You can invite people from inside the trip.</p>
        </form>
      )}
      {trips === null ? <p className="muted">Loading…</p> : (
        <>
          <h2>My trips</h2>
          {mine.length ? mine.map(card) : <div className="empty">No trips yet. Create one to get started.</div>}
          {shared.length > 0 && (<><h2>Shared with me</h2>{shared.map(card)}</>)}
        </>
      )}
    </div>
  );
}
