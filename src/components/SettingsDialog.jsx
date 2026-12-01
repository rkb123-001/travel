import React, { useState } from 'react';
import { api } from '../lib/api.js';
import { exportBundle } from '../lib/importer.js';

export default function SettingsDialog({ data, actions, go, onClose }) {
  const { trip, role } = data;
  const isOwner = role === 'owner';
  const [title, setTitle] = useState(trip.title);
  const [sub, setSub] = useState(trip.subtitle || '');
  const [s, setS] = useState(trip.start_date);
  const [e, setE] = useState(trip.end_date);
  const [err, setErr] = useState('');

  const save = async (ev) => {
    ev.preventDefault();
    if (e < s) { setErr('The end date must be on or after the start date.'); return; }
    const days = Math.round((new Date(e) - new Date(s)) / 864e5) + 1;
    if (days > 120) { setErr('Trips can be at most 120 days.'); return; }
    const shrinks = e < trip.end_date && data.stops.some((x) => x.day_idx >= days);
    if (shrinks && !window.confirm('Some stops fall after the new end date. They will be moved to the last day. Continue?')) return;
    actions.setTrip({ title: title.trim() || trip.title, subtitle: sub.trim() });
    if (s !== trip.start_date || e !== trip.end_date) actions.setDates(s, e);
    onClose();
  };
  const exp = () => {
    const blob = new Blob([JSON.stringify(exportBundle(data), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (trip.title || 'trip').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const del = async () => {
    if (!window.confirm('Delete “' + trip.title + '” for everyone? This cannot be undone.')) return;
    await api.deleteTrip(trip.id); go('/');
  };
  return (
    <div className="modal" onClick={onClose}>
      <div onClick={(ev) => ev.stopPropagation()} role="dialog" aria-label="Trip settings">
        <h2>Trip settings</h2>
        <form onSubmit={save}>
          <label className="f" htmlFor="st">Name</label>
          <input id="st" type="text" disabled={!isOwner && role !== 'editor'} value={title} onChange={(x) => setTitle(x.target.value)} />
          <label className="f" htmlFor="ss">Subtitle</label>
          <input id="ss" type="text" disabled={role === 'viewer'} value={sub} onChange={(x) => setSub(x.target.value)} />
          <div className="grid2">
            <div><label className="f" htmlFor="s1">Start</label><input id="s1" type="date" disabled={role === 'viewer'} value={s} onChange={(x) => setS(x.target.value)} /></div>
            <div><label className="f" htmlFor="s2">End</label><input id="s2" type="date" disabled={role === 'viewer'} value={e} onChange={(x) => setE(x.target.value)} /></div>
          </div>
          {err && <p className="err small">{err}</p>}
          <div className="row" style={{ border: 0 }}>
            {role !== 'viewer' && <button className="btn pri">Save</button>}
            <button type="button" className="btn" onClick={exp}>Export trip file</button>
            <span className="sp" />
            <button type="button" className="btn" onClick={onClose}>Close</button>
          </div>
        </form>
        {isOwner && <div className="row"><button className="btn danger" onClick={del}>Delete trip</button></div>}
      </div>
    </div>
  );
}
