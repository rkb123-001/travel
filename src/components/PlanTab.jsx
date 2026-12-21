import React, { useState } from 'react';
import { CATS, SOC, BANNER_COLOURS } from '../lib/constants.js';
import { dayCount, dayDate, fmtDay, parseDate, toISO, dayRange, dayLabel, isTripDay, preDays, postDays } from '../lib/dates.js';
import { stopName } from '../lib/geo.js';
import { btype } from '../lib/bookings.js';
import BookingCard from './BookingCard.jsx';
import LazyInput from './LazyInput.jsx';
import { tripICS, openICS } from '../lib/ics.js';
// symbol for a calendar item: its place's category, else its booking's type
const catFor = (s, p, bookings) => { if (p) return CATS[p.cat] || CATS.idea; const b = s.booking_id && (bookings || []).find((x) => x.id === s.booking_id); return b ? { c: '', e: btype(b.type).e } : CATS.event; };
import { useDrag } from '../lib/useDrag.js';

const sorted = (stops, i) => stops.filter((s) => s.day_idx === i).sort((a, b) => (a.time && b.time ? a.time.localeCompare(b.time) : 0) || a.sort - b.sort);

export default function PlanTab({ data, actions, can, setSel, onPrint }) {
  const { trip, days, stops, places } = data;
  const n = dayCount(trip);
  const [lo, hi] = dayRange(trip); // shown days, including before/after the trip
  const [selDay, setSelDay] = useState(0);
  const [mode, setMode] = useState('cal');
  const [bn, setBn] = useState('');
  const [bc, setBc] = useState(BANNER_COLOURS[0]);
  const [dlg, setDlg] = useState(false);
  const [bk, setBk] = useState(null); // booking open in a pop-up
  const [cal, setCal] = useState(false); // export to calendar
  const defs = trip.banner_defs || [];
  const def = (id) => defs.find((b) => b.id === id);
  const day = Math.max(lo, Math.min(selDay, hi));

  useDrag((drag, drop) => {
    if (!can) return;
    const [dk, a, b] = drag.split(':');
    const [tk, t] = (drop || '').split(':');
    if (dk === 'stop' && (tk === '' || tk === 'tray')) {
      const s = stops.find((x) => x.id === a);
      if (!s) return;
      if (!s.place_id && !window.confirm('Remove the custom event "' + (s.title || '') + '"? It has no saved place, so it will be deleted.')) return;
      actions.removeStop(a); return;
    }
    if (!tk) return;
    if (dk === 'stop' && tk === 'day') actions.moveStop(a, +t);
    else if (dk === 'place' && tk === 'day') actions.addStop(+t, { place_id: a });
    else if (dk === 'banner' && tk === 'day') actions.moveBanner(a, b === 'tray' ? null : +b, +t);
    else if (dk === 'banner' && tk === 'tray' && b !== 'tray') actions.moveBanner(a, +b, null);
    else if (dk === 'soc' && tk === 'day') actions.addSocToDay(+t, a);
    else if (dk === 'soc' && tk === 'stop') actions.addSocToStop(t, a);
  });

  const scheduled = new Set(stops.map((s) => s.place_id));
  const unscheduled = places.filter((p) => !scheduled.has(p.id));
  const removeEnd = (i) => {
    const busy = stops.filter((x) => x.day_idx === i).length;
    if (busy && !(i === 0 ? preDays(trip) : postDays(trip)) && !window.confirm('Day ' + (i + 1) + ' has ' + busy + ' item(s). They will be moved to the neighbouring day. Remove it from the trip?')) return;
    if (i === 0) actions.setDates(toISO(new Date(parseDate(trip.start_date).getTime() + 864e5)), trip.end_date, true);
    else actions.setDates(trip.start_date, toISO(new Date(parseDate(trip.end_date).getTime() - 864e5)), true);
  };
  const focusPlace = (id) => { setSel(null); setTimeout(() => setSel(id), 0); };
  const cells = [];
  const addDay = (iso, before) => {
    if (!can) return;
    if (before) actions.setDates(iso, trip.end_date, true); else actions.setDates(trip.start_date, iso, true);
  };
  const dayIso = (k) => toISO(new Date(parseDate(trip.start_date).getTime() + k * 864e5));
  const plus = (k, before) => can && (
    <span className="cadd" role="button" tabIndex={0} aria-label={'Add ' + fmtDay(trip, k) + ' to the trip'} data-tip={'Add ' + fmtDay(trip, k)}
      onClick={() => addDay(dayIso(k), before)} onKeyDown={(e) => e.key === 'Enter' && addDay(dayIso(k), before)}>+</span>
  );
  // calendar grid: whole weeks covering the before-days, the trip and the after-days
  const off = (dayDate(trip, lo).getUTCDay() + 6) % 7; // Monday first
  for (let i = 0; i < off; i++) { const k = lo - off + i; cells.push(<div key={'b' + i} className="cell blank">{plus(k, true)}<span className="bdate">{dayDate(trip, k).getUTCDate()}</span></div>); }
  for (let i = lo; i <= hi; i++) {
    const dd = days[i] || {};
    const st = sorted(stops, i);
    const extra = !isTripDay(trip, i);
    cells.push(
      <button key={i} className={'cell' + (i === day ? ' sel' : '') + (extra ? ' extra' : '')} data-x={extra ? (i < 0 ? 'before' : 'after') : undefined} data-drop={'day:' + i} onClick={() => { setSelDay(i); setMode('cal'); }} aria-label={dayLabel(trip, i) + ' ' + fmtDay(trip, i)}>
        {(dd.banners || []).length > 0 && (
          <div className="bnbar">{dd.banners.map((id) => { const b = def(id); return b ? <span key={id} data-drag={'banner:' + id + ':' + i} style={{ background: b.c }}>{b.n}</span> : null; })}</div>
        )}
        <div className="cn">{dayDate(trip, i).getUTCDate()}{(i === lo || i === 0 || dayDate(trip, i).getUTCDate() === 1) && <span className="muted" style={{ fontWeight: 500, fontSize: 11 }}> {fmtDay(trip, i, { weekday: undefined, day: undefined })}</span>}</div>
        {dd.title && <span className="ctag">{dd.title}</span>}
        <div>
          {st.slice(0, 4).map((s) => {
            const p = places.find((x) => x.id === s.place_id);
            const cat = catFor(s, p, data.bookings);
            return <span key={s.id} className="chip" data-drag={'stop:' + s.id} style={{ background: cat.c }} onDoubleClick={p && p.lat != null ? (e) => { e.stopPropagation(); focusPlace(p.id); } : undefined} data-tip={stopName(s, places)}>{cat.e}<span className="ct">{stopName(s, places)}</span></span>;
          })}
          {st.length > 4 && <span className="chip more">+{st.length - 4}</span>}
          {(dd.soc || []).map((k) => <span key={k} className="chip" data-tip={SOC[k].n} style={{ background: SOC[k].c }}>{SOC[k].e}</span>)}
        </div>
        {can && n > 1 && (i === 0 || i === n - 1) && (
          <span className="cdel" role="button" tabIndex={0} aria-label={'Remove ' + fmtDay(trip, i) + ' from the trip'} data-tip={'Remove ' + fmtDay(trip, i) + ' from the trip'}
            onClick={(e) => { e.stopPropagation(); removeEnd(i); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); removeEnd(i); } }}>−</span>
        )}
        {can && extra && (
          <span className="cadd small" role="button" tabIndex={0} aria-label={'Make ' + fmtDay(trip, i) + ' a trip day'} data-tip={'Make this a trip day'}
            onClick={(e) => { e.stopPropagation(); addDay(dayIso(i), i < 0); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); addDay(dayIso(i), i < 0); } }}>+</span>
        )}
      </button>,
    );
  }
  const shown = off + (hi - lo + 1);
  const tail = shown % 7 === 0 ? 0 : 7 - (shown % 7);
  for (let j = 0; j < tail; j++) { const k = hi + 1 + j; cells.push(<div key={'t' + j} className="cell blank">{plus(k, false)}<span className="bdate">{dayDate(trip, k).getUTCDate()}</span></div>); }

  return (
    <div>
      <div className="seg">
        <button className={'btn' + (mode === 'cal' ? ' on' : '')} onClick={() => setMode('cal')}>Calendar</button>
        <button className={'btn' + (mode === 'list' ? ' on' : '')} onClick={() => setMode('list')}>List</button>
        <span className="sp" style={{ flex: 1 }} />
        {can && <button className="btn" onClick={() => setDlg(true)}>Change dates</button>}
        <button className="btn" onClick={() => setCal(true)}>Add to calendar</button>
        <button className="btn" onClick={onPrint}>Printable plan</button>
      </div>

      {bk && data.bookings && data.bookings.find((x) => x.id === bk) && (
        <div className="modal" onClick={() => setBk(null)}><div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Booking">
          <BookingCard b={data.bookings.find((x) => x.id === bk)} data={data} actions={actions} can={can} setSel={(id) => { setBk(null); setSel(id); }} open onClose={() => setBk(null)} />
        </div></div>
      )}
      {cal && <CalDialog data={data} actions={actions} can={can} onClose={() => setCal(false)} />}
      {dlg && <DatesDialog trip={trip} stops={stops} actions={actions} onClose={() => setDlg(false)} />}
      {mode === 'cal' && (
        <>
          <div className="cal">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="dh">{d}</div>)}
            {cells}
          </div>
          {can && <p className="small muted" style={{ margin: '0 0 8px' }}>Drag places, banners and Family/Friends onto a day. Drag a stop to another day to move it.</p>}
        </>
      )}

      {can && (
        <>
          <div className="toks">
            <span className="small muted">Drag onto a day:</span>
            {Object.entries(SOC).map(([k, v]) => <span key={k} className="tok" data-drag={'soc:' + k} style={{ background: v.c }}>{v.e} {v.n}</span>)}
          </div>
          <div className="card" data-drop="tray">
            <div className="small muted" style={{ marginBottom: 6 }}>Banners — drag onto a day (drop back here to remove)</div>
            <div className="chips">
              {defs.map((b) => (
                <span key={b.id} className="tok" data-drag={'banner:' + b.id + ':tray'} style={{ background: b.c }}>{b.n}
                  <button className="mini" style={{ padding: '0 5px', background: 'rgba(0,0,0,.3)', border: 0 }} aria-label={'Delete banner ' + b.n} onClick={(e) => { e.stopPropagation(); if (window.confirm('Delete the banner "' + b.n + '" from every day?')) actions.removeBannerDef(b.id); }}>✕</button>
                </span>
              ))}
              {!defs.length && <span className="empty">No banners yet.</span>}
            </div>
            <form className="row" style={{ border: 0, paddingBottom: 0 }} onSubmit={(e) => { e.preventDefault(); if (bn.trim()) { actions.addBannerDef(bn.trim(), bc); setBn(''); } }}>
              <input type="text" className="sp" placeholder="New banner name" aria-label="New banner name" value={bn} onChange={(e) => setBn(e.target.value)} />
              <div className="swatches">{BANNER_COLOURS.map((c) => <button type="button" key={c} aria-label={'Colour ' + c} className={'swatch' + (bc === c ? ' on' : '')} style={{ background: c }} onClick={() => setBc(c)} />)}</div>
              <button className="btn">Add banner</button>
            </form>
          </div>
        </>
      )}

      <div className="tray" data-drop="tray" style={{ display: unscheduled.length ? 'block' : 'none' }}>
        <div className="small muted">Not scheduled yet{can ? ' — drag onto a day' : ''}</div>
        {unscheduled.map((p) => {
          const cat = CATS[p.cat] || CATS.idea;
          return <span key={p.id} className="chip" data-tip={p.name} data-drag={can ? 'place:' + p.id : undefined} style={{ background: cat.c }} onClick={() => setSel(p.id)}>{cat.e}<span className="ct">{p.name}</span></span>;
        })}
      </div>

      {mode === 'cal'
        ? <DayCard i={day} {...{ data, actions, can, setSel, def, setBk }} />
        : Array.from({ length: hi - lo + 1 }, (_, k) => lo + k).map((i) => (
          <React.Fragment key={i}>
            {i === lo && lo < 0 && <h3 className="sechead">Before the trip</h3>}
            {i === 0 && lo < 0 && <h3 className="sechead">The trip</h3>}
            {i === n && <h3 className="sechead">After the trip</h3>}
            <DayCard i={i} {...{ data, actions, can, setSel, def, setBk }} />
          </React.Fragment>
        ))}
    </div>
  );
}

function DayCard({ i, data, actions, can, setSel, def, setBk }) {
  const { trip, days, stops, places } = data;
  const dd = days[i] || { title: '', note: '', banners: [], soc: [] };
  const st = sorted(stops, i);
  const [ev, setEv] = useState('');
  const here = new Set(st.map((s) => s.place_id));
  const [lo, hi] = dayRange(trip);
  return (
    <div className={'card day' + (isTripDay(trip, i) ? '' : ' extra')} data-drop={'day:' + i}>
      {(dd.banners || []).length > 0 && (
        <div className="bnbar lg">{dd.banners.map((id) => { const b = def(id); return b ? <span key={id} data-drag={can ? 'banner:' + id + ':' + i : undefined} style={{ background: b.c }}>{b.n}</span> : null; })}</div>
      )}
      <h3>
        <span>{dayLabel(trip, i)} · {fmtDay(trip, i)}</span>
        <input type="text" className="dtitle" key={'t' + i + dd.title} disabled={!can} defaultValue={dd.title} placeholder={can ? 'Add a title (e.g. Rottnest Island)' : ''} aria-label="Day title" onBlur={(e) => e.target.value !== dd.title && actions.setDay(i, { title: e.target.value })} />
      </h3>
      <div className="chips">
        {(dd.soc || []).map((k) => (
          <span key={k} className="tag soc" style={{ background: SOC[k].c }} title={can ? 'Click to remove' : ''} onClick={() => can && actions.setDay(i, { soc: dd.soc.filter((x) => x !== k) })}>{SOC[k].e} {SOC[k].n}</span>
        ))}
      </div>
      <textarea disabled={!can} key={'n' + i + dd.note} defaultValue={dd.note} placeholder={can ? 'Notes for the day…' : ''} aria-label="Day notes" onBlur={(e) => e.target.value !== dd.note && actions.setDay(i, { note: e.target.value })} style={{ minHeight: 44 }} />
      {st.length === 0 && <div className="empty">Nothing planned yet.</div>}
      {st.map((s, k) => {
        const p = places.find((x) => x.id === s.place_id);
        const cat = catFor(s, p, data.bookings);
        return (
          <div key={s.id} className={'row' + (s.done ? ' done' : '')} data-drop={'stop:' + s.id}>
            <LazyInput type="time" className="tm" disabled={!can} value={s.time || ''} aria-label="Time" onCommit={(x) => actions.setStop(s.id, { time: x })} />
            <span className="sym" aria-hidden="true">{cat.e}</span>
            <input type="text" className="sp nm nmin" disabled={!can} key={s.id + stopName(s, places)} defaultValue={stopName(s, places)} aria-label="Name"
              onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
              onBlur={(e) => { const v = e.target.value.trim(); if (!v || v === stopName(s, places)) { e.target.value = stopName(s, places); return; } if (s.title || !p) actions.setStop(s.id, { title: v }); else actions.setPlace(p.id, { name: v }); }} />
            {s.booking_id && (data.bookings || []).some((x) => x.id === s.booking_id) && <button className="mini" aria-label="Open booking" data-tip="Booking details" onClick={() => setBk(s.booking_id)}>🎫</button>}
            {p && <button className="mini" aria-label="Open place" title="Open place details" onClick={() => setSel(p.id)}>↗</button>}
            {(s.soc || []).map((x) => <span key={x} className="tag soc" style={{ background: SOC[x].c }} onClick={() => can && actions.setStop(s.id, { soc: s.soc.filter((y) => y !== x) })}>{SOC[x].e}</span>)}
            {can && (
              <>
                <button className="mini" aria-label="Move up" disabled={k === 0} onClick={() => actions.shiftStop(s.id, -1)}>↑</button>
                <button className="mini" aria-label="Move down" disabled={k === st.length - 1} onClick={() => actions.shiftStop(s.id, 1)}>↓</button>
                <select aria-label="Move to day" value="" style={{ width: 62, padding: '3px 4px' }} onChange={(e) => e.target.value !== '' && actions.moveStop(s.id, +e.target.value)}>
                  <option value="">Move</option>
                  {Array.from({ length: hi - lo + 1 }, (_, k) => lo + k).map((d) => d !== i && <option key={d} value={d}>{isTripDay(trip, d) ? dayLabel(trip, d) : fmtDay(trip, d)}</option>)}
                </select>
                <button className="mini" aria-label="Mark done" onClick={() => actions.setStop(s.id, { done: !s.done })}>{s.done ? '↺' : '✓'}</button>
                <button className="mini" aria-label="Remove from day" onClick={() => actions.removeStop(s.id)}>✕</button>
              </>
            )}
          </div>
        );
      })}
      {can && (
        <div className="row" style={{ marginTop: 4 }}>
          <select aria-label="Add a place to this day" value="" onChange={(e) => e.target.value && actions.addStop(i, { place_id: e.target.value })}>
            <option value="">+ Add a place…</option>
            {places.filter((p) => !here.has(p.id)).map((p) => <option key={p.id} value={p.id}>{(CATS[p.cat] || CATS.idea).e} {p.name}</option>)}
          </select>
          <form className="sp" style={{ display: 'flex', gap: 6, minWidth: 160 }} onSubmit={(e) => { e.preventDefault(); if (ev.trim()) { actions.addStop(i, { title: ev.trim() }); setEv(''); } }}>
            <input type="text" placeholder="+ Custom event" aria-label="Custom event" value={ev} onChange={(e) => setEv(e.target.value)} />
            <button className="btn">Add</button>
          </form>
        </div>
      )}
    </div>
  );
}

function DatesDialog({ trip, stops, actions, onClose }) {
  const [s, setS] = useState(trip.start_date);
  const [e, setE] = useState(trip.end_date);
  const [keep, setKeep] = useState('dates');
  const [pre, setPre] = useState(String(preDays(trip)));
  const [post, setPost] = useState(String(postDays(trip)));
  const [err, setErr] = useState('');
  const shiftISO = (iso, d) => toISO(new Date(parseDate(iso).getTime() + d * 864e5));
  const nDays = e >= s ? dayCount({ start_date: s, end_date: e }) : 0;
  const save = (ev) => {
    ev.preventDefault();
    if (!s || !e || e < s) { setErr('The end date must be on or after the start date.'); return; }
    if (nDays > 120) { setErr('Trips can be at most 120 days.'); return; }
    const kd = keep === 'dates';
    const shift = kd ? Math.round((parseDate(trip.start_date) - parseDate(s)) / 864e5) : 0;
    const pb = Math.max(0, Math.min(60, parseInt(pre, 10) || 0)); const pa = Math.max(0, Math.min(60, parseInt(post, 10) || 0));
    const out = stops.filter((x) => x.day_idx + shift < -pb || x.day_idx + shift > nDays - 1 + pa).length;
    if (out && !window.confirm(out + ' item(s) fall outside the days shown and will be moved to the nearest day. Continue?')) return;
    if (pb !== preDays(trip) || pa !== postDays(trip)) actions.setTrip({ pre_days: pb, post_days: pa });
    actions.setDates(s, e, kd); onClose();
  };
  return (
    <div className="modal" onClick={onClose}>
      <div onClick={(ev) => ev.stopPropagation()} role="dialog" aria-label="Change dates">
        <h2>Change dates</h2>
        <p className="small muted">Quick changes</p>
        <div className="seg">
          <button type="button" className="btn" onClick={() => setS(shiftISO(s, -1))}>+ 1 day before</button>
          <button type="button" className="btn" onClick={() => setE(shiftISO(e, 1))}>+ 1 day after</button>
          <button type="button" className="btn" disabled={nDays < 2} onClick={() => setS(shiftISO(s, 1))}>− first day</button>
          <button type="button" className="btn" disabled={nDays < 2} onClick={() => setE(shiftISO(e, -1))}>− last day</button>
        </div>
        <form onSubmit={save}>
          <div className="grid2">
            <div><label className="f" htmlFor="d1">Start</label><input id="d1" type="date" value={s} onChange={(x) => setS(x.target.value)} /></div>
            <div><label className="f" htmlFor="d2">End</label><input id="d2" type="date" value={e} onChange={(x) => setE(x.target.value)} /></div>
          </div>
          <p className="small muted">{nDays ? nDays + ' days' : ''}</p>
          <label className="f">Also show days around the trip (for prep and what comes straight after; they aren't trip days)</label>
          <div className="grid2">
            <div><label className="small muted" htmlFor="pre">Days before</label><input id="pre" type="number" min="0" max="60" value={pre} onChange={(x) => setPre(x.target.value)} /></div>
            <div><label className="small muted" htmlFor="post">Days after</label><input id="post" type="number" min="0" max="60" value={post} onChange={(x) => setPost(x.target.value)} /></div>
          </div>
          <label className="f">What happens to your plans if the start date moves?</label>
          <label className="row" style={{ border: 0 }}><input type="radio" name="keep" checked={keep === 'dates'} onChange={() => setKeep('dates')} /><span className="sp">Keep them on the same dates (best for extending either side)</span></label>
          <label className="row" style={{ border: 0 }}><input type="radio" name="keep" checked={keep === 'days'} onChange={() => setKeep('days')} /><span className="sp">Move them with the trip (same day numbers, new dates — best if the whole trip is rescheduled)</span></label>
          {err && <p className="err small">{err}</p>}
          <div className="row" style={{ border: 0 }}><button className="btn pri">Save dates</button><span className="sp" /><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
        </form>
      </div>
    </div>
  );
}

function CalDialog({ data, actions, can, onClose }) {
  const [o, setO] = useState({ bookings: (data.bookings || []).length > 0, plans: true });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const [file, setFile] = useState(false);
  const nb = (data.bookings || []).filter((b) => b.start_date).length;
  const np = data.stops.filter((s) => !s.booking_id).length;
  const tok = data.trip.feed_token;
  const https = tok ? `${window.location.origin}/api/calendar?t=${tok}` : '';
  const webcal = https.replace(/^https?:/, 'webcal:');
  const go = async (mode) => {
    if (mode === 'reset' && !window.confirm('Make a new link? The old link stops working, so anyone subscribed (including you) needs to subscribe again.')) return;
    if (mode === 'off' && !window.confirm('Turn the live calendar off? Subscribed calendars will stop updating.')) return;
    setBusy(true); setErr('');
    try { await actions.calendarFeed(mode); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="modal" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add to calendar">
        <h2>Add to Apple Calendar</h2>
        <h3 className="sub">Live calendar (recommended)</h3>
        <p className="note">Subscribe once and your calendar keeps itself up to date as the trip changes: bookings, plans and reminders. It works for anyone on the trip.</p>
        {tok ? (
          <>
            <div className="row" style={{ border: 0 }}>
              <a className="btn pri" href={webcal}>Subscribe in Apple Calendar</a>
              <button className="btn" onClick={() => { navigator.clipboard && navigator.clipboard.writeText(https); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied ✓' : 'Copy link'}</button>
            </div>
            <ul className="small muted steps">
              <li>When Calendar asks, set <b>Auto-refresh</b> to every hour and <b>untick “Remove alerts”</b> (on iPhone: turn off <b>Remove Alerts</b>) so the reminders go off.</li>
              <li>Google Calendar: Other calendars → <b>+</b> → From URL, and paste the copied link.</li>
              <li>Anyone with the link can see this trip's calendar, so share it only with people on the trip.</li>
            </ul>
            {can && <div className="row" style={{ border: 0 }}><button className="lnk small muted" disabled={busy} onClick={() => go('reset')}>Make a new link</button><span className="small muted">·</span><button className="lnk small muted" disabled={busy} onClick={() => go('off')}>Turn off</button></div>}
          </>
        ) : can ? (
          <div className="row" style={{ border: 0 }}><button className="btn pri" disabled={busy} onClick={() => go('create')}>{busy ? 'Creating…' : 'Create live calendar link'}</button></div>
        ) : <p className="small muted">Ask the trip's owner to create the live calendar link.</p>}
        {err && <p className="err small">{err}</p>}

        <button className="lnk small muted" style={{ marginTop: 14 }} onClick={() => setFile(!file)}>{file ? '▾' : '▸'} Or download a one-off copy</button>
        {file && (
          <>
            <div className="opts">
              <label><input type="checkbox" checked={o.bookings} disabled={!nb} onChange={(e) => setO({ ...o, bookings: e.target.checked })} /> Bookings ({nb})</label>
              <label><input type="checkbox" checked={o.plans} disabled={!np} onChange={(e) => setO({ ...o, plans: e.target.checked })} /> Other plans ({np}); ones without a time become all-day</label>
            </div>
            <p className="small muted">A copy doesn't update when plans change.</p>
            <div className="row" style={{ border: 0 }}><button className="btn" disabled={!o.bookings && !o.plans} onClick={() => { openICS(tripICS(data, o), data.trip.title); onClose(); }}>Download calendar file</button></div>
          </>
        )}
        <div className="row" style={{ border: 0 }}><span className="sp" /><button className="btn" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}
