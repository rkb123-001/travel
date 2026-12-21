// Booking types and how each one appears on the calendar.
export const BTYPES = {
  flight: { n: 'Flight', e: '✈︎', start: 'Departs', end: 'Arrives', cat: 'trip', endOnCal: false },
  stay: { n: 'Stay', e: '⌂', start: 'Check-in', end: 'Check-out', cat: 'stay', endOnCal: true },
  car: { n: 'Car hire', e: '◉', start: 'Pick-up', end: 'Drop-off', cat: 'trip', endOnCal: true },
  transport: { n: 'Train / ferry / bus', e: '⇄', start: 'Departs', end: 'Arrives', cat: 'trip', endOnCal: false },
  activity: { n: 'Tour / ticket', e: '★︎', start: 'Starts', end: 'Ends', cat: 'event', endOnCal: false },
  food: { n: 'Restaurant', e: '✻', start: 'Time', end: 'Ends', cat: 'food', endOnCal: false },
  other: { n: 'Booking', e: '•', start: 'Starts', end: 'Ends', cat: 'idea', endOnCal: false },
};
export const btype = (t) => BTYPES[t] || BTYPES.other;

// Title for a calendar item made from a booking.
export function stopTitle(b, role) {
  const t = btype(b.type);
  const name = b.title || t.n;
  if (b.type === 'stay') return role === 'end' ? `Check out: ${name}` : `Check in: ${name}`;
  if (b.type === 'car') return role === 'end' ? `Drop off car: ${name}` : `Pick up car: ${name}`;
  return `${t.e} ${name}`;
}

// Which calendar items a booking should have: [{role, date, time}]
export function calendarItems(b) {
  const out = [];
  if (b.start_date) out.push({ role: 'start', date: b.start_date, time: b.start_time || '' });
  if (b.end_date && btype(b.type).endOnCal && b.end_date !== b.start_date) out.push({ role: 'end', date: b.end_date, time: b.end_time || '' });
  else if (b.end_date && btype(b.type).endOnCal && b.end_date === b.start_date && b.end_time) out.push({ role: 'end', date: b.end_date, time: b.end_time });
  return out;
}

export function fmtWhen(date, time) {
  if (!date && !time) return '';
  let s = '';
  if (date) {
    const [y, m, d] = date.split('-').map(Number);
    s = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  }
  if (time) { const [h, mi] = time.split(':').map(Number); s += (s ? ', ' : '') + `${h % 12 || 12}:${String(mi).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; }
  return s;
}
export function whenLine(b) {
  const t = btype(b.type);
  const a = fmtWhen(b.start_date, b.start_time);
  const z = fmtWhen(b.end_date, b.end_time);
  if (a && z) return `${a} → ${z}`;
  if (a) return `${t.start}: ${a}`;
  return z ? `${t.end}: ${z}` : '';
}

// ---------------------------------------------------------------- organising the list
export const TYPE_ORDER = ['flight', 'transport', 'car', 'stay', 'activity', 'food', 'other'];
export const TYPE_HEAD = { flight: 'Flights', transport: 'Trains, ferries & buses', car: 'Car hire', stay: 'Stays', activity: 'Tours, tickets & hire', food: 'Restaurants', other: 'Other' };

const clock = (t) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const day = (d, opts) => { if (!d) return ''; const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC', ...(opts || {}) }); };
const nights = (a, z) => Math.round((Date.parse(z) - Date.parse(a)) / 864e5);
export const todayISO = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in the viewer's time zone

// One line that says what matters for this kind of booking.
export function summary(b) {
  const s = b.start_date; const e = b.end_date;
  if (b.type === 'stay') {
    if (s && e) { const n = nights(s, e); return `${day(s, { weekday: undefined })} – ${day(e, { weekday: undefined })} · ${n} night${n === 1 ? '' : 's'}${b.start_time ? ' · check-in ' + clock(b.start_time) : ''}`; }
    return s ? `Check-in ${day(s)}${b.start_time ? ', ' + clock(b.start_time) : ''}` : 'No dates yet';
  }
  if (b.type === 'car') {
    return [s && `Pick-up ${day(s)}${b.start_time ? ' ' + clock(b.start_time) : ''}`, e && `drop-off ${day(e)}${b.end_time ? ' ' + clock(b.end_time) : ''}`].filter(Boolean).join(' · ') || 'No dates yet';
  }
  if (b.type === 'flight' || b.type === 'transport') {
    if (!s) return 'No date yet';
    const a = `${day(s)}${b.start_time ? ' ' + clock(b.start_time) : ''}`;
    if (!e && !b.end_time) return a;
    const z = e && e !== s ? `${day(e)} ${clock(b.end_time)}`.trim() : clock(b.end_time);
    return z ? `${a} → ${z}` : a;
  }
  if (!s) return 'No date yet';
  const t = b.start_time ? (b.end_time && (!e || e === s) ? `${clock(b.start_time)}–${clock(b.end_time)}` : clock(b.start_time)) : '';
  return `${day(s)}${t ? ', ' + t : ''}${e && e !== s ? ' → ' + day(e) : ''}`;
}

const finishes = (b) => b.end_date || b.start_date || '';
const startsKey = (b) => (b.start_date || '9999-99-99') + ' ' + (b.start_time || '99:99');

// Groups bookings that belong together (same reference, or legs of one journey), in time order.
export function groupBookings(list) {
  const sorted = [...list].sort((a, b) => startsKey(a).localeCompare(startsKey(b)));
  const groups = []; const byRef = {};
  sorted.forEach((b) => {
    const ref = (b.reference || '').trim().toUpperCase();
    const k = ref ? ref + '|' + (b.type === 'flight' || b.type === 'transport' ? 'move' : b.type) : null;
    if (k && byRef[k]) byRef[k].items.push(b);
    else { const g = { key: k || b.id, items: [b] }; groups.push(g); if (k) byRef[k] = g; }
  });
  return groups.map((g) => ({ ...g, start: startsKey(g.items[0]), end: g.items.reduce((m, b) => (finishes(b) > m ? finishes(b) : m), '') }));
}

// Header for a group of legs: "Qatar Airways", "PER → DOH → LHR", "Thu 31 Dec – Fri 1 Jan"
export function groupHead(g) {
  const a = g.items[0]; const z = g.items[g.items.length - 1];
  const codes = [];
  g.items.forEach((b) => { const m = String(b.title).match(/\b([A-Z]{3})\s*→\s*([A-Z]{3})\b/) || String(b.title).match(/:\s*(.+?)\s*→\s*(.+)$/); if (m) { if (codes[codes.length - 1] !== m[1]) codes.push(m[1]); codes.push(m[2]); } });
  const route = codes.length === 3 && codes[0] === codes[2] ? `${codes[0]} ⇄ ${codes[1]} · return` : codes.length > 1 ? codes.join(' → ') : '';
  const span = a.start_date ? (finishes(z) && finishes(z) !== a.start_date ? `${day(a.start_date)} – ${day(finishes(z))}` : day(a.start_date)) : '';
  const name = a.provider || String(a.title).replace(/:.*$/, '').replace(/\s*[A-Z]{3}\s*→.*$/, '') || btype(a.type).n;
  return { name, route, span, ref: a.reference || '' };
}

// ---------------------------------------------------------------- reminders
// {at: 'start'|'end', min: minutes before}. Stays are all-day in calendars, so their reminders are fixed times instead:
// 'start' = the evening before check-in (6 pm), 'end' = check-out morning (8 am).
export const DEFAULT_REMINDERS = {
  flight: [{ at: 'start', min: 1440 }, { at: 'start', min: 240 }],
  transport: [{ at: 'start', min: 60 }],
  car: [{ at: 'start', min: 60 }, { at: 'end', min: 120 }],
  stay: [{ at: 'start', min: 360 }, { at: 'end', min: -480 }],
  activity: [{ at: 'start', min: 60 }],
  food: [{ at: 'start', min: 60 }],
  other: [{ at: 'start', min: 60 }],
};
export const remindersOf = (b) => (Array.isArray(b.reminders) ? b.reminders : DEFAULT_REMINDERS[b.type] || DEFAULT_REMINDERS.other);
export const REMINDER_CHOICES = [10, 30, 60, 120, 180, 240, 1440, 2880];
const dur = (m) => (m % 1440 === 0 ? `${m / 1440} day${m === 1440 ? '' : 's'}` : m % 60 === 0 ? `${m / 60} h` : `${m} min`);
export function reminderLabel(b, r) {
  if (b.type === 'stay') return r.at === 'end' ? 'Check-out morning (8 am)' : 'Evening before check-in (6 pm)';
  const what = r.at === 'end' ? btype(b.type).end.toLowerCase() : (b.type === 'flight' ? 'departure' : btype(b.type).start.toLowerCase());
  const extra = b.type === 'flight' && r.min === 1440 ? ' (check in online)' : b.type === 'flight' && r.min >= 180 && r.min <= 300 ? ' (leave for the airport)' : '';
  return `${dur(r.min)} before ${what}${extra}`;
}
// when a reminder goes off, as a local date+time string 'YYYY-MM-DDTHH:MM' (or null)
export function reminderAt(b, r) {
  if (b.type === 'stay') {
    if (r.at === 'end') return b.end_date ? `${b.end_date}T08:00` : null;
    if (!b.start_date) return null;
    const d = new Date(Date.parse(b.start_date + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
    return `${d}T18:00`;
  }
  const date = r.at === 'end' ? b.end_date : b.start_date; const time = r.at === 'end' ? b.end_time : b.start_time;
  if (!date) return null;
  const base = Date.parse(`${date}T${time || '09:00'}:00Z`) - r.min * 60000;
  return new Date(base).toISOString().slice(0, 16);
}
