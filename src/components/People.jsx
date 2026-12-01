import React from 'react';
import { peopleOf } from '../lib/usePresence.js';

const initials = (e) => (e || '?').split('@')[0].replace(/[^a-z0-9]/gi, ' ').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';

// Row of people on this trip with a green dot when they have it open now.
export default function People({ data, user, online, onClick }) {
  const people = peopleOf(data, user);
  if (people.length < 2) return null;
  const n = people.filter((p) => online.has(p.email)).length;
  return (
    <button className="people" onClick={onClick} aria-label={`${people.length} people on this trip, ${n} online. Open sharing`}>
      {people.map((p) => (
        <span key={p.email} className={'av' + (online.has(p.email) ? ' on' : '')} title={`${p.email}${p.you ? ' (you)' : ''} · ${online.has(p.email) ? 'online now' : 'offline'}`}>{initials(p.email)}</span>
      ))}
      <span className="small muted">{n} online</span>
    </button>
  );
}
