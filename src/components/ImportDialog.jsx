import React, { useEffect, useState } from 'react';
import { readSources } from '../lib/aiRead.js';
import { BTYPES, btype, fmtWhen } from '../lib/bookings.js';
import { geocode } from '../lib/geo.js';
import { pickList } from '../lib/bookingParse.js';
import { fmtWhen as fw } from '../lib/bookings.js';

// small menu: choose a value found in the document
function Pick({ options, onPick, label }) {
  if (!options || !options.length) return null;
  return (
    <select className="pick" value="" aria-label={label} title={label} onChange={(e) => { const o = options[+e.target.value]; if (o) onPick(o.v); }}>
      <option value="">▾</option>
      {options.map((o, i) => <option key={i} value={i}>{o.t}</option>)}
    </select>
  );
}

let n = 0;
const key = () => 'k' + (++n);

// Import booking confirmations: drop files or paste text → review → save as bookings.
export default function ImportDialog({ trip, data, actions, onClose, initial }) {
  const [text, setText] = useState('');
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(0);
  const [saving, setSaving] = useState('');
  const [msgs, setMsgs] = useState([]);
  const [over, setOver] = useState(false);
  const say = (m) => setMsgs((x) => [...x, m]);

  const [seen] = useState(() => new Set()); // files already read, so dropping one twice doesn't re-send it
  const read = async (sources) => {
    if (!sources.length) return;
    setBusy((b) => b + sources.length);
    try {
      const res = await readSources(sources, trip);
      res.forEach((r) => {
        if (r.error) { say(`${r.name}: ${r.error}`); return; }
        if (!r.bookings.length) say(`${r.name}: no bookings found.`);
        if (r.note) say(`${r.name}: ${r.note}`);
        setItems((xs) => [...xs, ...r.bookings.map((b) => ({
          ...b, key: key(), source: r.name, how: r.how, file: r.src.file || null, keepFile: !!r.src.file, pick: pickList(r.plain, trip), plain: r.plain,
          details: b.details.map((d) => ({ ...d, on: true })), cal: !!b.start_date, map: !!(b.location && b.type !== 'flight'),
        }))]);
      });
    } catch (e) { say(e.message || 'Could not read these'); }
    setBusy((b) => b - sources.length);
  };
  const readFiles = (files) => {
    const fresh = Array.from(files).filter((f) => { const k = f.name + '|' + f.size + '|' + f.lastModified; if (seen.has(k)) { say(`${f.name}: already added.`); return false; } seen.add(k); return true; });
    read(fresh.map((f) => ({ file: f })));
  };
  // Unsaved work is kept on this device (text in localStorage, files in the browser cache) so it survives
  // leaving the page, the phone clearing the app in the background, or closing the window by accident.
  const DK = 'tp-import-draft-' + trip.id;
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    (async () => {
      let d = null; try { d = JSON.parse(localStorage.getItem(DK) || 'null'); } catch (e) { /* none */ }
      if (initial && initial.text) read([{ text: initial.text, name: initial.name || 'Key info' }]);
      if (!d || !d.items || !d.items.length) return;
      const c = 'caches' in window ? await caches.open('tp-drafts') : null;
      const items = [];
      for (const it of d.items) {
        let file = null;
        if (it.fileName && c) { const r = await c.match('/__draft/' + it.key); if (r) file = new File([await r.blob()], it.fileName, { type: it.fileType || '' }); }
        items.push({ ...it, file, keepFile: !!file && it.keepFile });
      }
      setItems((xs) => [...items, ...xs]); setRestored(true);
    })();
  }, []); // eslint-disable-line
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        if (!items.length) { localStorage.removeItem(DK); return; }
        localStorage.setItem(DK, JSON.stringify({ at: Date.now(), items: items.map(({ file, ...x }) => ({ ...x, fileName: file ? file.name : '', fileType: file ? file.type : '' })) }));
        if ('caches' in window) { const c = await caches.open('tp-drafts'); for (const it of items) if (it.file && !(await c.match('/__draft/' + it.key))) await c.put('/__draft/' + it.key, new Response(it.file)); }
      } catch (e) { /* storage full: keep going */ }
    }, 400);
    return () => clearTimeout(t);
  }, [items]); // eslint-disable-line
  const clearDraft = async () => { try { localStorage.removeItem(DK); if ('caches' in window) await caches.delete('tp-drafts'); } catch (e) { /* ignore */ } };
  const leave = () => { if (saving) return; if (items.length && !window.confirm('Close the import? Your unsaved bookings are kept on this device, so you can carry on later with “Continue import”.')) return; onClose(null); };
  const discard = async () => { if (items.length && !window.confirm('Throw away these unsaved bookings?')) return; setItems([]); await clearDraft(); onClose(null); };
  const readPaste = () => { if (text.trim().length < 10) return; read([{ text, name: 'Pasted text' }]); setText(''); };

  const upd = (k, patch) => setItems((xs) => xs.map((x) => (x.key === k ? { ...x, ...patch } : x)));
  const updD = (k, i, patch) => setItems((xs) => xs.map((x) => (x.key === k ? { ...x, details: x.details.map((d, j) => (j === i ? { ...d, ...patch } : d)) } : x)));

  const save = async () => {
    let onMap = 0; let notFound = 0; let cal = 0;
    const found = {}; // one map lookup per address
    for (let i = 0; i < items.length; i++) {
      const b = items[i];
      setSaving(`Saving ${i + 1} of ${items.length}…`);
      let place_id = null;
      if (b.map && (b.location || b.title)) {
        const q = (b.location || b.title).trim();
        const same = data.places.find((p) => p.name.trim().toLowerCase() === (b.title || '').trim().toLowerCase());
        if (same) place_id = same.id;
        else if (found[q.toLowerCase()]) place_id = found[q.toLowerCase()];
        else {
          const g = await geocode(q, trip.map_center);
          if (g) { place_id = actions.addPlace({ name: b.title || g.name, addr: g.addr || b.location, lat: g.lat, lng: g.lng, cat: btype(b.type).cat }); found[q.toLowerCase()] = place_id; onMap++; } else notFound++;
        }
      }
      const inTrip = (d) => d && d >= trip.start_date && d <= trip.end_date;
      if (b.cal && (inTrip(b.start_date) || inTrip(b.end_date))) cal++;
      actions.addBooking({
        type: b.type, title: b.title.trim() || btype(b.type).n, provider: b.provider || '', reference: b.reference || '',
        start_date: b.start_date || null, start_time: b.start_time || '', end_date: b.end_date || null, end_time: b.end_time || '',
        location: b.location || '', place_id, details: b.details.filter((d) => d.on && String(d.v).trim()).map((d) => ({ k: d.k, v: d.v })),
      }, { calendar: b.cal, files: b.keepFile && b.file ? [b.file] : [] });
    }
    await clearDraft();
    onClose({ n: items.length, onMap, notFound, cal });
  };

  return (
    <div className="modal wide" onClick={leave}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Import bookings">
        <h2>Import bookings</h2>
        {restored && <div className="offline">Carrying on from where you left off: these haven't been saved yet.</div>}
        <p className="note">Drop confirmation emails (.eml), PDFs, screenshots or photos of tickets, or paste the email text. Claude reads them and sorts out the details. Check everything before saving; if something is wrong, use ▾ next to a field to pick the right value from the document.</p>

        <label className={'drop' + (over ? ' over' : '')}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); readFiles(e.dataTransfer.files); }}>
          <input type="file" multiple accept=".eml,.pdf,.txt,.html,.htm,image/*,message/rfc822,application/pdf,text/plain,text/html" style={{ display: 'none' }} onChange={(e) => { readFiles(e.target.files); e.target.value = ''; }} />
          {busy ? <>Reading {busy > 1 ? busy + ' files' : ''}… (one request to Claude)</> : <>Drop files here, or <u>choose files</u><div className="small muted">Emails: drag the message from Mail to your desktop, or in Gmail use ⋮ → Download message</div></>}
        </label>
        <textarea rows={3} placeholder="…or paste the confirmation text here" value={text} onChange={(e) => setText(e.target.value)} style={{ width: '100%', marginTop: 8 }} />
        <div className="row" style={{ border: 0 }}><button className="btn" disabled={text.trim().length < 10} onClick={readPaste}>Read pasted text</button></div>
        {msgs.map((m, i) => <p key={i} className="err small">{m}</p>)}

        {items.map((b) => {
          const t = btype(b.type);
          const P = b.pick || { whens: [], texts: [] };
          const txt = P.texts.map((v) => ({ t: v.length > 70 ? v.slice(0, 67) + '…' : v, v }));
          const wh = P.whens.map((w) => ({ t: `${fw(w.date, w.time)}  —  ${w.ctx}`, v: w }));
          return (
            <div key={b.key} className="card imp">
              <div className="row" style={{ border: 0, paddingTop: 0 }}>
                <select value={b.type} onChange={(e) => upd(b.key, { type: e.target.value })} aria-label="Type">
                  {Object.entries(BTYPES).map(([k, x]) => <option key={k} value={k}>{x.e} {x.n}</option>)}
                </select>
                <input type="text" className="sp" value={b.title} placeholder="Name" aria-label="Booking name" onChange={(e) => upd(b.key, { title: e.target.value })} />
                <Pick label="Pick the name from the document" options={txt} onPick={(v) => upd(b.key, { title: v })} />
                <button className="mini" aria-label="Discard" onClick={() => setItems((xs) => xs.filter((x) => x.key !== b.key))}>✕</button>
              </div>
              <div className="small muted">{b.source}{b.how === 'basic' ? ' · read with the basic reader, so check carefully' : ''}</div>
              <div className="bgrid">
                <label>Reference<span className="dt"><input type="text" value={b.reference} onChange={(e) => upd(b.key, { reference: e.target.value })} /><Pick label="Pick the reference from the document" options={txt} onPick={(v) => upd(b.key, { reference: v })} /></span></label>
                <label>Company<span className="dt"><input type="text" value={b.provider} onChange={(e) => upd(b.key, { provider: e.target.value })} /><Pick label="Pick the company from the document" options={txt} onPick={(v) => upd(b.key, { provider: v })} /></span></label>
                <label>{t.start}<span className="dt"><input type="date" value={b.start_date} onChange={(e) => upd(b.key, { start_date: e.target.value })} /><input type="time" value={b.start_time} onChange={(e) => upd(b.key, { start_time: e.target.value })} /><Pick label={'Pick the ' + t.start.toLowerCase() + ' date/time from the document'} options={wh} onPick={(w) => upd(b.key, { ...(w.date ? { start_date: w.date } : {}), ...(w.time ? { start_time: w.time } : {}) })} /></span></label>
                <label>{t.end}<span className="dt"><input type="date" value={b.end_date} onChange={(e) => upd(b.key, { end_date: e.target.value })} /><input type="time" value={b.end_time} onChange={(e) => upd(b.key, { end_time: e.target.value })} /><Pick label={'Pick the ' + t.end.toLowerCase() + ' date/time from the document'} options={wh} onPick={(w) => upd(b.key, { ...(w.date ? { end_date: w.date } : {}), ...(w.time ? { end_time: w.time } : {}) })} /></span></label>
                <label className="full">Where<span className="dt"><input type="text" value={b.location} onChange={(e) => upd(b.key, { location: e.target.value })} /><Pick label="Pick the place from the document" options={txt} onPick={(v) => upd(b.key, { location: v })} /></span></label>
              </div>
              {b.details.map((d, i) => (
                <div key={i} className="row">
                  <input type="checkbox" checked={d.on} aria-label="Keep" onChange={(e) => updD(b.key, i, { on: e.target.checked })} />
                  <input type="text" style={{ width: '30%' }} value={d.k} aria-label="Label" onChange={(e) => updD(b.key, i, { k: e.target.value })} />
                  <input type="text" className="sp" value={d.v} aria-label="Detail" onChange={(e) => updD(b.key, i, { v: e.target.value })} />
                  <Pick label="Pick from the document" options={txt} onPick={(v) => updD(b.key, i, { v })} />
                </div>
              ))}
              <div className="row">
                <button className="btn" onClick={() => upd(b.key, { details: [...b.details, { k: '', v: '', on: true }] })}>+ Add a detail</button>
                {b.plain && <button className="btn" onClick={() => upd(b.key, { showDoc: !b.showDoc })}>{b.showDoc ? 'Hide' : 'Show'} document text</button>}
              </div>
              {b.showDoc && <pre className="doctext">{b.plain}</pre>}
              <div className="opts">
                <label><input type="checkbox" checked={b.cal} disabled={!b.start_date} onChange={(e) => upd(b.key, { cal: e.target.checked })} /> Add to calendar{b.start_date ? ` (${fmtWhen(b.start_date, b.start_time)}${btype(b.type).endOnCal && b.end_date ? ' + ' + t.end.toLowerCase() : ''})` : ''}</label>
                <label><input type="checkbox" checked={b.map} disabled={!b.location && !b.title} onChange={(e) => upd(b.key, { map: e.target.checked })} /> Put on the map</label>
                {b.file && <label><input type="checkbox" checked={b.keepFile} onChange={(e) => upd(b.key, { keepFile: e.target.checked })} /> Keep the original file with this booking</label>}
              </div>
            </div>
          );
        })}

        <div className="row" style={{ border: 0 }}>
          <button className="btn pri" disabled={!items.length || !!saving || busy > 0} onClick={save}>{saving || `Save ${items.length > 1 ? items.length + ' bookings' : 'booking'}`}</button>
          <span className="sp" />
          {items.length > 0 && <button className="btn" disabled={!!saving} onClick={discard}>Discard</button>}
          <button className="btn" disabled={!!saving} onClick={leave}>{items.length ? 'Later' : 'Cancel'}</button>
        </div>
      </div>
    </div>
  );
}
