import React, { useEffect, useState } from 'react';
import { api, demoMode } from '../lib/api.js';
import { uid } from '../lib/dates.js';
import { todayISO } from '../lib/bookings.js';
import * as offline from '../lib/offline.js';

// Passports, visas, insurance… private to the signed-in person, whichever trip they're looking at.
export const DOC_KINDS = {
  passport: { n: 'Passport', e: '▤' },
  visa: { n: 'Visa / ETA', e: '◈' },
  insurance: { n: 'Travel insurance', e: '✚' },
  licence: { n: 'Driving licence', e: '◧' },
  health: { n: 'Health / vaccination', e: '♡' },
  ticket: { n: 'Card / membership', e: '◫' },
  other: { n: 'Other document', e: '•' },
};
const kindOf = (k) => DOC_KINDS[k] || DOC_KINDS.other;
const fmt = (d) => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const addMonths = (iso, m) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };

// Is this document fine for this trip?  -> { tone: 'ok'|'warn'|'bad', text }
export function docStatus(d, trip) {
  const today = todayISO();
  if (d.expires && d.expires < today) return { tone: 'bad', text: `Expired ${fmt(d.expires)}` };
  if (!trip) return d.expires ? { tone: 'ok', text: `Valid until ${fmt(d.expires)}` } : null;
  if (d.kind === 'passport' && d.expires) {
    if (d.expires < trip.end_date) return { tone: 'bad', text: `Expires during the trip (${fmt(d.expires)})` };
    if (d.expires < addMonths(trip.end_date, 6)) return { tone: 'warn', text: `Expires ${fmt(d.expires)}: less than 6 months after the trip, which some countries and airlines don't accept` };
    return { tone: 'ok', text: `Valid until ${fmt(d.expires)}` };
  }
  if ((d.kind === 'visa' || d.kind === 'insurance') && (d.expires || d.valid_from)) {
    if ((d.valid_from && d.valid_from > trip.start_date) || (d.expires && d.expires < trip.end_date)) return { tone: 'warn', text: `Doesn't cover the whole trip (${fmt(d.valid_from) || '…'} – ${fmt(d.expires) || '…'})` };
    return { tone: 'ok', text: `Covers this trip${d.expires ? ' · until ' + fmt(d.expires) : ''}` };
  }
  if (d.expires && d.expires < addMonths(today, 3)) return { tone: 'warn', text: `Expires soon: ${fmt(d.expires)}` };
  return d.expires ? { tone: 'ok', text: `Valid until ${fmt(d.expires)}` } : null;
}

const mask = (n) => (n && n.length > 3 ? '•••• ' + n.slice(-3) : n);

export default function DocumentsCard({ trip }) {
  const [me, setMe] = useState(null);
  const [docs, setDocs] = useState(null);
  const [state, setState] = useState(''); // '' | 'migrate' | 'offline' | error text
  const [open, setOpen] = useState(null);
  const [shown, setShown] = useState({});
  const [msg, setMsg] = useState('');

  const load = async () => {
    const u = await api.getUser(); setMe(u);
    try { const d = await api.listDocs(); setDocs(d); setState(''); offline.save('docs-' + u.id, d); }
    catch (e) {
      if (e.message === 'NEEDS_MIGRATION') { setState('migrate'); setDocs([]); return; }
      const s = offline.isNetErr(e) && offline.load('docs-' + u.id);
      if (s) { setDocs(s.data); setState('offline'); } else setState(e.message);
    }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line
  const can = state === '' && !!me;
  const keep = (next) => { setDocs(next); if (me) offline.save('docs-' + me.id, next); };
  const run = (fn) => Promise.resolve().then(fn).catch((e) => { setMsg('Could not save: ' + e.message); load(); });

  const add = (kind) => {
    const row = { id: uid(), owner_id: me.id, kind, title: '', holder: '', number: '', country: '', issued: null, expires: null, valid_from: null, notes: '', files: [], created_at: new Date().toISOString() };
    keep([...docs, row]); setOpen(row.id);
    run(() => api.addDoc({ ...row, created_at: undefined }));
  };
  const set = (id, patch) => {
    const p = { ...patch }; ['issued', 'expires', 'valid_from'].forEach((k) => { if (k in p) p[k] = p[k] || null; });
    keep(docs.map((d) => (d.id === id ? { ...d, ...p } : d)));
    run(() => api.updateDoc(id, p));
  };
  const remove = (d) => {
    if (!window.confirm(`Delete “${d.title || kindOf(d.kind).n}”${(d.files || []).length ? ' and its scans' : ''}?`)) return;
    keep(docs.filter((x) => x.id !== d.id)); setOpen(null);
    run(async () => { await api.deleteDoc(d.id); await api.removePersonal((d.files || []).map((f) => f.path)); });
  };
  const attach = (d, files) => run(async () => {
    const metas = [];
    for (const f of files) {
      const path = `${me.id}/${d.id}/${Date.now().toString(36)}-${String(f.name || 'file').replace(/[^\w.\- ]+/g, '_').slice(-80)}`;
      await api.uploadPersonal(path, f);
      metas.push({ path, name: f.name || 'file', size: f.size || 0, type: f.type || '' });
    }
    const next = [...(d.files || []), ...metas];
    keep(docs.map((x) => (x.id === d.id ? { ...x, files: next } : x)));
    await api.updateDoc(d.id, { files: next });
  });
  const removeFile = (d, f) => {
    if (!window.confirm('Remove ' + f.name + '?')) return;
    const next = (d.files || []).filter((x) => x.path !== f.path);
    set(d.id, { files: next });
    run(() => api.removePersonal([f.path]));
  };
  const openFile = async (f) => {
    const w = window.open('', '_blank');
    try {
      const cached = await offline.cachedFile('p/' + f.path);
      let url = cached;
      if (!url) { url = await api.personalUrl(f.path); offline.keepFile('p/' + f.path, url).catch(() => {}); } // kept on this device after the first view
      if (w) w.location = url; else window.location.href = url;
    } catch (e) { if (w) w.close(); setMsg(e.message); }
  };

  const field = (d, k, label, props = {}) => (
    <label>{label}<input type="text" disabled={!can} key={d.id + k + d[k]} defaultValue={d[k] || ''} {...props}
      onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (d[k] || '')) set(d.id, { [k]: v }); }} /></label>
  );
  const date = (d, k, label) => (
    <label>{label}<input type="date" disabled={!can} key={d.id + k + d[k]} defaultValue={d[k] || ''} onBlur={(e) => { if ((e.target.value || null) !== (d[k] || null)) set(d.id, { [k]: e.target.value }); }} /></label>
  );

  if (docs === null && !state) return <div className="card"><h2 style={{ fontSize: 16 }}>My documents</h2><div className="empty">Loading…</div></div>;
  const list = [...(docs || [])].sort((a, b) => Object.keys(DOC_KINDS).indexOf(a.kind) - Object.keys(DOC_KINDS).indexOf(b.kind));
  return (
    <div className="card docs">
      <div className="row" style={{ border: 0, paddingTop: 0 }}>
        <h2 className="sp" style={{ fontSize: 16 }}>My documents <span className="lock" data-tip="Only you can see these">🔒 only you</span></h2>
        {can && (
          <select className="addrem" value="" aria-label="Add a document" onChange={(e) => e.target.value && add(e.target.value)}>
            <option value="">+ Add</option>
            {Object.entries(DOC_KINDS).map(([k, v]) => <option key={k} value={k}>{v.e} {v.n}</option>)}
          </select>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>Private to you, even on shared trips, and kept for all your trips. Each person adds their own.{demoMode ? ' (Demo mode: scans last only until you reload.)' : ''}</p>
      {state === 'migrate' && <div className="note">Documents need a quick database update: run <b>supabase/migration-documents.sql</b> in the Supabase SQL editor, then reload.</div>}
      {state === 'offline' && <div className="offline">No signal: showing the copy saved on this device. Scans you've opened before still open.</div>}
      {state && state !== 'migrate' && state !== 'offline' && <p className="err small">{state}</p>}
      {msg && <p className="err small">{msg}</p>}
      {state !== 'migrate' && !list.length && <div className="empty">Add passports, visas or ETAs, travel insurance and your licence, with a scan or photo of each. You'll be warned if anything expires too close to the trip.</div>}
      {list.map((d) => {
        const k = kindOf(d.kind); const st = docStatus(d, trip); const isOpen = open === d.id;
        const name = d.title || [k.n, d.country].filter(Boolean).join(' · ');
        return (
          <div key={d.id} className={'doc' + (isOpen ? ' open' : '')}>
            <button className="bk" onClick={() => setOpen(isOpen ? null : d.id)}>
              <span className="sym" aria-hidden="true">{k.e}</span>
              <span className="sp">
                <b>{name}</b>
                <span className="small muted">{[d.holder, d.number && (shown[d.id] ? d.number : mask(d.number))].filter(Boolean).join(' · ')}</span>
                {st && <span className={'dstat ' + st.tone}>{st.text}</span>}
              </span>
              {(d.files || []).length > 0 && <span className="small muted">📎 {d.files.length}</span>}
            </button>
            {isOpen && (
              <div className="docbody">
                <div className="bgrid">
                  <label>Type<select disabled={!can} value={d.kind} onChange={(e) => set(d.id, { kind: e.target.value })}>{Object.entries(DOC_KINDS).map(([kk, v]) => <option key={kk} value={kk}>{v.n}</option>)}</select></label>
                  {field(d, 'title', 'Name (optional)', { placeholder: k.n })}
                  {field(d, 'holder', 'Holder')}
                  {field(d, 'country', d.kind === 'insurance' ? 'Insurer' : 'Country')}
                  <label>{d.kind === 'insurance' ? 'Policy number' : 'Number'}<span className="dt">
                    <input type={shown[d.id] ? 'text' : 'password'} autoComplete="off" disabled={!can} key={d.id + 'num' + d.number} defaultValue={d.number || ''}
                      onBlur={(e) => { const v = e.target.value.trim(); if (v !== (d.number || '')) set(d.id, { number: v }); }} />
                    <button type="button" className="mini" onClick={() => setShown({ ...shown, [d.id]: !shown[d.id] })}>{shown[d.id] ? 'Hide' : 'Show'}</button>
                    {d.number && navigator.clipboard && <button type="button" className="mini" onClick={() => navigator.clipboard.writeText(d.number)}>Copy</button>}
                  </span></label>
                  {(d.kind === 'visa' || d.kind === 'insurance') ? date(d, 'valid_from', 'Valid from') : date(d, 'issued', 'Issued')}
                  {date(d, 'expires', d.kind === 'insurance' ? 'Cover ends' : 'Expires')}
                  <label className="full">Notes<textarea disabled={!can} key={d.id + 'n' + d.notes} defaultValue={d.notes || ''} placeholder={d.kind === 'insurance' ? 'Emergency phone number, what to do if you claim…' : 'Anything useful'} onBlur={(e) => e.target.value !== (d.notes || '') && set(d.id, { notes: e.target.value })} /></label>
                </div>
                <div className="files">
                  {(d.files || []).map((f) => (
                    <span key={f.path} className="file">
                      <button className="lnk" onClick={() => openFile(f)}>📎 {f.name}</button>
                      {can && <button className="mini" aria-label={'Remove ' + f.name} onClick={() => removeFile(d, f)}>✕</button>}
                    </span>
                  ))}
                </div>
                {can && (
                  <div className="row">
                    <label className="btn">Add scan or photo<input type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { if (e.target.files.length) attach(d, Array.from(e.target.files)); e.target.value = ''; }} /></label>
                    <span className="sp" />
                    <button className="btn danger" onClick={() => remove(d)}>Delete</button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
