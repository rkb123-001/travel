import React, { useState } from 'react';
import { CATS } from '../lib/constants.js';
import { fmtDay, dayLabel, isTripDay } from '../lib/dates.js';

export default function PlacesTab({ data, actions, can, setSel }) {
  const { places, stops, trip } = data;
  const [f, setF] = useState('all');
  const list = places.filter((p) => f === 'all' || p.cat === f);
  const used = [...new Set(places.map((p) => p.cat))];
  return (
    <div>
      <div className="seg">
        <button className={'btn' + (f === 'all' ? ' on' : '')} onClick={() => setF('all')}>All ({places.length})</button>
        {used.map((k) => <button key={k} className={'btn' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{(CATS[k] || CATS.idea).e} {(CATS[k] || CATS.idea).n}</button>)}
      </div>
      {can && <div className="seg"><button className="btn" onClick={() => { const id = actions.addPlace({ name: 'New place' }); setSel(id); }}>+ Add a place without a pin</button></div>}
      <div className="card">
        {!list.length && <div className="empty">No places yet. Search on the map to add one.</div>}
        {list.map((p) => {
          const cat = CATS[p.cat] || CATS.idea;
          const ds = [...new Set(stops.filter((s) => s.place_id === p.id).map((s) => s.day_idx + 1))].sort((a, b) => a - b);
          return (
            <div key={p.id} className={'row' + (p.done ? ' done' : '')}>
              <span className="sym" aria-hidden="true">{cat.e}</span>
              <button className="lnk sp" onClick={() => setSel(p.id)}><span className="nm">{p.name}</span></button>
              {p.lat == null && <span className="tag hol">no pin</span>}
              <span className="small muted" style={{ textAlign: 'right' }}>{ds.length ? ds.map((d) => (isTripDay(trip, d) ? dayLabel(trip, d) + ' · ' : '') + fmtDay(trip, d)).join(' / ') : 'unscheduled'}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
