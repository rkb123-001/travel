const MS = 86400000;

export function parseDate(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export function toISO(d) {
  return d.toISOString().slice(0, 10);
}
export function dayCount(trip) {
  return Math.round((parseDate(trip.end_date) - parseDate(trip.start_date)) / MS) + 1;
}
export function dayDate(trip, idx) {
  return new Date(parseDate(trip.start_date).getTime() + idx * MS);
}
export function fmtDay(trip, idx, opts) {
  return dayDate(trip, idx).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC', ...(opts || {}) });
}
export function fmtRange(trip) {
  const f = (s) => parseDate(s).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return trip.start_date === trip.end_date ? f(trip.start_date) : `${f(trip.start_date)} – ${f(trip.end_date)}`;
}
// Monday-first weekday offset of the first day (0 = Monday).
export function startOffset(trip) {
  return (parseDate(trip.start_date).getUTCDay() + 6) % 7;
}
export function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
