import { useEffect, useState } from 'react';
import { api } from './api.js';

// Returns a Set of lower-case emails currently viewing the trip.
export function usePresence(tripId, user) {
  const [online, setOnline] = useState(() => new Set());
  useEffect(() => {
    const off = api.presence(tripId, user, (list) => setOnline(new Set(list)));
    return () => { off(); setOnline(new Set()); };
  }, [tripId, user.email]); // eslint-disable-line
  return online;
}

// Owner first, then invited people. [{email, role, you}]
export function peopleOf(data, user) {
  const me = String(user.email || '').toLowerCase();
  const out = [];
  if (data.trip.owner_email) out.push({ email: data.trip.owner_email, role: 'owner' });
  (data.members || []).forEach((m) => out.push({ email: m.email, role: m.role }));
  return out.map((p) => ({ ...p, you: p.email === me }));
}
