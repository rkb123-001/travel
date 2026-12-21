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
