import React from 'react';
import { createPortal } from 'react-dom';
import { dayCount, fmtDay, fmtRange, fmtTime } from '../lib/dates.js';
import { shortAddr, stopName } from '../lib/geo.js';

export default function PrintPlan({ data, onClose }) {
  const { trip, days, stops, places } = data;
  const n = dayCount(trip);
  const info = (trip.info || []).filter((r) => r.k || r.v);
  return createPortal(
    <div className="printroot">
      <div className="modal wide" onClick={onClose}>
        <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Printable plan">
          <div className="seg noprint">
            <button className="btn pri" onClick={() => window.print()}>Print / save as PDF</button>
            <button className="btn" onClick={onClose}>Close</button>
          </div>
          <div className="psheet">
            <h2>{trip.title}</h2>
            <p className="pd">{fmtRange(trip)}{trip.subtitle ? ' · ' + trip.subtitle : ''}</p>
            {Array.from({ length: n }, (_, i) => {
              const dd = days[i] || {};
              const st = stops.filter((s) => s.day_idx === i).sort((a, b) => (a.time && b.time ? a.time.localeCompare(b.time) : 0) || a.sort - b.sort);
              if (!st.length && !dd.title && !dd.note) return null;
              return (
                <div key={i} className="pday">
                  <h3>{fmtDay(trip, i, { weekday: 'long' })} {dd.title && <span>— {dd.title}</span>}</h3>
                  {dd.note && <div style={{ margin: '2px 0 4px', color: '#333' }}>{dd.note}</div>}
                  <table><tbody>
                    {st.map((s) => {
                      const p = places.find((x) => x.id === s.place_id);
                      return <tr key={s.id}><td className="pw">{fmtTime(s.time) || '—'}</td><td>{stopName(s, places)}</td><td>{p ? shortAddr(p.addr) : ''}</td></tr>;
                    })}
                  </tbody></table>
                </div>
              );
            })}
            {info.length > 0 && (
              <div className="pday"><h3>Key info</h3>
                <table className="ki"><tbody>{info.map((r, i) => <tr key={i}><td className="pw">{r.k}</td><td>{r.v}</td></tr>)}</tbody></table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
