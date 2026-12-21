import React, { useState } from 'react';
import { useDrag } from '../lib/useDrag.js';
import ImportDialog from './ImportDialog.jsx';
import BookingList from './BookingList.jsx';
import DocumentsCard from './DocumentsCard.jsx';
import { demoMode } from '../lib/api.js';

export default function InfoTab({ data, actions, can, setSel }) {
  const { trip } = data;
  const todos = [...data.todos].sort((a, b) => (a.sort - b.sort) || String(a.id).localeCompare(String(b.id)));
  useDrag((drag, drop) => { const [dk, a] = (drag || '').split(':'); const [tk, t] = (drop || '').split(':'); if (can && dk === 'todo' && tk === 'todo') actions.reorderTodo(a, t); });
  const info = trip.info || [];
  const bookings = [...(data.bookings || [])].sort((a, b) => String(a.start_date || '9999').localeCompare(String(b.start_date || '9999')) || String(a.start_time || '').localeCompare(String(b.start_time || '')));
  const [t, setT] = useState('');
  const [imp, setImp] = useState(false);
  const [selMode, setSelMode] = useState(false); // choosing Key info lines to turn into bookings
  const [picked, setPicked] = useState([]);
  const [fromLines, setFromLines] = useState(null); // { text, idx: [...] }
  let draftCount = 0;
  try { const d = JSON.parse(localStorage.getItem('tp-import-draft-' + trip.id) || 'null'); draftCount = (d && d.items && d.items.length) || 0; } catch (e) { /* none */ }
  const [done, setDone] = useState('');
  const setInfo = (next) => actions.setTrip({ info: next });
  // ungrouped lines first, then one group per imported booking (in the order they were added)
  const groups = [...new Set(['', ...info.map((r) => r.g || '')])].filter((g) => g || info.some((r) => !r.g));
  return (
    <div>
      <div className="card">
        <div className="row" style={{ border: 0, paddingTop: 0 }}>
          <h2 className="sp" style={{ fontSize: 16 }}>Bookings</h2>
          {can && data.bookingsReady && <button className="btn" onClick={() => actions.addBooking({ title: 'New booking' })}>+ Add</button>}
          {can && data.bookingsReady && <button className="btn pri" onClick={() => { setDone(''); setImp(true); }}>{draftCount ? `Continue import (${draftCount})` : 'Import bookings'}</button>}
        </div>
        {!data.bookingsReady && <div className="note">Bookings need a quick database update: run <b>supabase/migration-bookings.sql</b> in the Supabase SQL editor, then reload.</div>}
        {done && <div className="note">{done}</div>}
        {data.bookingsReady && !bookings.length && <div className="empty">Flights, stays, car hire, tickets and tables. Import confirmation emails, PDFs or screenshots and they're sorted here, put on the calendar and the map.</div>}
        <BookingList data={data} actions={actions} can={can} setSel={setSel} />
      </div>
      <DocumentsCard trip={trip} />
      <div className="card">
        <h2 style={{ fontSize: 16, marginBottom: 6 }}>Key info</h2>
        {!info.length && <div className="empty">Addresses, phone numbers, wifi passwords, anything else you want handy.</div>}
        {groups.map((g) => (
          <div key={g || '_'} className="igroup">
            {g && (
              <div className="ghead">
                <input type="text" className="sp nmin" disabled={!can} key={g} defaultValue={g} aria-label="Booking name"
                  onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== g) setInfo(info.map((x) => (x.g === g ? { ...x, g: v } : x))); else e.target.value = g; }} />
                {can && <button className="mini" aria-label="Add a line" data-tip="Add a line" onClick={() => setInfo([...info, { k: '', v: '', g }])}>+</button>}
                {can && <button className="mini" aria-label="Remove booking" data-tip="Remove this booking" onClick={() => window.confirm('Remove "' + g + '" and its details?') && setInfo(info.filter((x) => x.g !== g))}>✕</button>}
              </div>
            )}
            {info.map((r, i) => ((r.g || '') !== g ? null : (
              <div key={i + ':' + r.k + ':' + r.v} className="row">
                {selMode && <input type="checkbox" aria-label={'Use ' + r.k} checked={picked.includes(i)} onChange={(e) => setPicked(e.target.checked ? [...picked, i] : picked.filter((x) => x !== i))} />}
                <input type="text" style={{ width: '32%' }} disabled={!can} defaultValue={r.k} aria-label="Label" onBlur={(e) => e.target.value !== r.k && setInfo(info.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} />
                <input type="text" className="sp" disabled={!can} defaultValue={r.v} aria-label="Detail" onBlur={(e) => e.target.value !== r.v && setInfo(info.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)))} />
                {can && <button className="mini" aria-label="Remove" onClick={() => setInfo(info.filter((_, j) => j !== i))}>✕</button>}
              </div>
            )))}
          </div>
        ))}
        {can && !selMode && (
          <div className="row">
            <button className="btn" onClick={() => setInfo([...info, { k: '', v: '' }])}>+ Add a line</button>
            {data.bookingsReady && info.length > 0 && <button className="btn" onClick={() => { setSelMode(true); setPicked([]); }}>Turn lines into bookings…</button>}
          </div>
        )}
        {can && selMode && (
          <div className="row selbar">
            <span className="small sp">Tick the lines that belong to bookings (e.g. both flights and the airline reference), then read them. They move to Bookings once saved.</span>
            <button className="btn pri" disabled={!picked.length} onClick={() => { const idx = [...picked].sort((a, b) => a - b); setFromLines({ idx, text: idx.map((i) => `${info[i].k}: ${info[i].v}`).join('\n') }); setDone(''); setImp(true); }}>Read {picked.length || ''} line{picked.length === 1 ? '' : 's'}</button>
            <button className="btn" onClick={() => { setSelMode(false); setPicked([]); }}>Cancel</button>
          </div>
        )}
      </div>
      {imp && <ImportDialog trip={trip} data={data} actions={actions} initial={fromLines ? { text: fromLines.text, name: 'Key info lines' } : null} onClose={(r) => {
        setImp(false);
        if (r && fromLines && r.n) setInfo(info.filter((_, j) => !fromLines.idx.includes(j)));
        setFromLines(null); setSelMode(false); setPicked([]);
        if (r) setDone(`Saved ${r.n} booking${r.n > 1 ? 's' : ''}${r.cal ? `, ${r.cal} on the calendar` : ''}${r.onMap ? `, ${r.onMap} added to the map` : ''}.${r.notFound ? ` ${r.notFound} couldn't be found on the map; open it below and use “Find it” or pick a saved place.` : ''}${demoMode ? ' (Demo mode: attached files last only until you reload.)' : ''}`); }} />}
      <div className="card">
        <h2 style={{ fontSize: 16, marginBottom: 6 }}>To do</h2>
        {!todos.length && <div className="empty">Nothing on the list.</div>}
        {todos.map((x) => (
          <div key={x.id} className={'todo' + (x.done ? ' done' : '')} data-drop={'todo:' + x.id}>
            {can && todos.length > 1 && <span className="grip" data-drag={'todo:' + x.id} data-tip="Drag to reorder" aria-label="Drag to reorder">⋮⋮</span>}
            <input type="checkbox" disabled={!can} checked={x.done} aria-label={x.text} onChange={(e) => actions.setTodo(x.id, { done: e.target.checked })} />
            <input type="text" className="sp tdin" disabled={!can} key={x.id + x.text} defaultValue={x.text} aria-label="To-do text" onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== x.text) actions.setTodo(x.id, { text: v }); else e.target.value = x.text; }} />
            {can && <button className="mini" aria-label="Delete" onClick={() => actions.removeTodo(x.id)}>✕</button>}
          </div>
        ))}
        {can && (
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (t.trim()) { actions.addTodo(t.trim()); setT(''); } }}>
            <input type="text" className="sp" placeholder="Add a to-do" aria-label="New to-do" value={t} onChange={(e) => setT(e.target.value)} />
            <button className="btn">Add</button>
          </form>
        )}
      </div>
    </div>
  );
}
