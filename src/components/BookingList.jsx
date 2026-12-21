import React, { useState } from 'react';
import BookingCard from './BookingCard.jsx';
import { btype, groupBookings, groupHead, todayISO, TYPE_ORDER, TYPE_HEAD } from '../lib/bookings.js';

const loadView = () => { try { return localStorage.getItem('bk-view') || 'date'; } catch (e) { return 'date'; } };

// The organised list of bookings: by date (next first, past folded away) or by type.
export default function BookingList({ data, actions, can, setSel }) {
  const [view, setView] = useState(loadView);
  const [showDone, setShowDone] = useState(false);
  const pick = (v) => { setView(v); try { localStorage.setItem('bk-view', v); } catch (e) { /* ignore */ } };
  const today = todayISO();
  const groups = groupBookings(data.bookings || []);
  const isDone = (g) => g.end && g.end < today;
  const upcoming = groups.filter((g) => !isDone(g));
  const done = groups.filter(isDone);
  const nextKey = (upcoming.find((g) => g.items[0].start_date) || {}).key;
  const tag = (g) => (g.items[0].start_date && g.items[0].start_date <= today ? 'Now' : 'Next');
  const card = { data, actions, can, setSel };

  // plain function (not a component) so open cards stay open while you edit them
  const group = (g, dim) => {
    const next = g.key === nextKey;
    if (g.items.length === 1) {
      return <div className={'bgroup single' + (next ? ' next' : '') + (dim ? ' dim' : '')}>{next && <span className="nexttag">{tag(g)}</span>}<BookingCard b={g.items[0]} {...card} /></div>;
    }
    const h = groupHead(g); const t = btype(g.items[0].type);
    return (
      <div className={'bgroup' + (next ? ' next' : '') + (dim ? ' dim' : '')}>
        {next && <span className="nexttag">{tag(g)}</span>}
        <div className="ghd">
          <span className="sym" aria-hidden="true">{t.e}</span>
          <span className="sp">
            <b>{h.name}{h.route ? ' · ' + h.route : ''}</b>
            <span className="small muted">{[h.span, `${g.items.length} ${g.items[0].type === 'flight' ? 'flights' : 'legs'}`, h.ref && 'Ref ' + h.ref].filter(Boolean).join(' · ')}</span>
          </span>
        </div>
        {g.items.map((b) => <BookingCard key={b.id} b={b} {...card} leg hideRef />)}
      </div>
    );
  };

  if (!groups.length) return null;
  return (
    <>
      <div className="seg bview" role="tablist" aria-label="Show bookings">
        <button className={'btn' + (view === 'date' ? ' on' : '')} onClick={() => pick('date')}>By date</button>
        <button className={'btn' + (view === 'type' ? ' on' : '')} onClick={() => pick('type')}>By type</button>
      </div>
      {view === 'date' && (
        <>
          {upcoming.map((g) => <React.Fragment key={g.key}>{group(g)}</React.Fragment>)}
          {!upcoming.length && <div className="empty">Nothing coming up.</div>}
          {done.length > 0 && (
            <>
              <button className="lnk small muted donebtn" onClick={() => setShowDone(!showDone)}>{showDone ? '▾' : '▸'} Done ({done.length})</button>
              {showDone && done.slice().reverse().map((g) => <React.Fragment key={g.key}>{group(g, true)}</React.Fragment>)}
            </>
          )}
        </>
      )}
      {view === 'type' && TYPE_ORDER.map((ty) => {
        const gs = groups.filter((g) => (g.items[0].type || 'other') === ty || (ty === 'other' && !TYPE_ORDER.includes(g.items[0].type)));
        if (!gs.length) return null;
        return (
          <div key={ty} className="tsec">
            <div className="thead2">{btype(ty).e} {TYPE_HEAD[ty]} <span className="muted">({gs.reduce((n, g) => n + g.items.length, 0)})</span></div>
            {gs.map((g) => <React.Fragment key={g.key}>{group(g, isDone(g))}</React.Fragment>)}
          </div>
        );
      })}
    </>
  );
}
