// Builds an .ics calendar file (Apple Calendar, Google Calendar, Outlook all read it).
// Times are written as "floating" local times, exactly as on the tickets, so 10:30 am in Perth
// shows as 10:30 am and a London arrival at 2:00 pm shows as 2:00 pm.
import { btype, stopTitle, remindersOf, reminderLabel } from './bookings.js';
import { dayDate, toISO } from './dates.js';

const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => '\\' + c);
const fold = (line) => { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); } out.push(s); return out.join('\r\n'); };
const d8 = (iso) => iso.replace(/-/g, '');
const dt = (iso, t) => `${d8(iso)}T${t.replace(':', '')}00`;
const addMin = (iso, t, mins) => { const [h, m] = t.split(':').map(Number); const d = new Date(Date.UTC(...iso.split('-').map((x, i) => (i === 1 ? +x - 1 : +x)), h, m + mins)); return [d.toISOString().slice(0, 10), d.toISOString().slice(11, 16)]; };
const nextDay = (iso) => new Date(Date.parse(iso + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);

// alarms: [{ trigger: '-PT60M' or 'END:PT8H', text }]
const alarm = (a) => ['BEGIN:VALARM', 'ACTION:DISPLAY', a.trigger.startsWith('END:') ? `TRIGGER;RELATED=END:${a.trigger.slice(4)}` : `TRIGGER:${a.trigger}`, `DESCRIPTION:${esc(a.text)}`, 'END:VALARM'].join('\r\n');
const before = (min) => (min >= 0 ? `-PT${min}M` : `PT${-min}M`);

function vevent({ uid, title, date, time, endDate, endTime, allDayEnd, location, desc, mins = 60, alarms = [] }) {
  const L = ['BEGIN:VEVENT', `UID:${uid}@travel.rebekahkosonenbide.com`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, `SUMMARY:${esc(title)}`];
  if (time) {
    L.push(`DTSTART:${dt(date, time)}`);
    if (endDate || endTime) { const ed = endDate || date; const et = endTime || time; L.push(`DTEND:${ed + et > date + time ? dt(ed, et) : dt(...addMin(date, time, mins))}`); }
    else L.push(`DTEND:${dt(...addMin(date, time, mins))}`);
  } else {
    L.push(`DTSTART;VALUE=DATE:${d8(date)}`, `DTEND;VALUE=DATE:${d8(allDayEnd && allDayEnd > date ? allDayEnd : nextDay(date))}`);
  }
  if (location) L.push(`LOCATION:${esc(location)}`);
  if (desc) L.push(`DESCRIPTION:${esc(desc)}`);
  const body = L.map(fold).join('\r\n');
  return [body, ...alarms.map(alarm), 'END:VEVENT'].join('\r\n');
}

const describe = (b) => [b.provider && `Company: ${b.provider}`, b.reference && `Reference: ${b.reference}`, ...(b.details || []).filter((d) => d.k && d.v).map((d) => `${d.k}: ${d.v}`)].filter(Boolean).join('\n');

// Events for one booking
export function bookingEvents(b, places) {
  if (!b.start_date) return [];
  const t = btype(b.type);
  const p = b.place_id && places.find((x) => x.id === b.place_id);
  const location = b.location || (p ? [p.name, p.addr].filter(Boolean).join(', ') : '');
  const desc = describe(b);
  const rem = remindersOf(b);
  const al = (at) => rem.filter((r) => r.at === at).map((r) => ({ trigger: before(r.min), text: `${b.title || t.n}: ${reminderLabel(b, r)}` }));
  if (b.type === 'stay') {
    // all-day block over the nights: 'start' reminders are relative to midnight of check-in day, 'end' ones to midnight of check-out day
    const alarms = rem.map((r) => (r.at === 'end' ? { trigger: 'END:PT8H', text: `Check out of ${b.title || 'your stay'} today${b.end_time ? ' by ' + b.end_time : ''}` } : { trigger: before(r.min), text: `Check in to ${b.title || 'your stay'} tomorrow${b.start_time ? ' from ' + b.start_time : ''}` }));
    return [vevent({ uid: b.id + '-stay', title: `${t.e} ${b.title || t.n}`, date: b.start_date, allDayEnd: b.end_date || nextDay(b.start_date), location, desc: [b.start_time && `Check-in from ${b.start_time}`, b.end_time && `Check-out by ${b.end_time}`, desc].filter(Boolean).join('\n'), alarms })];
  }
  if (b.type === 'car') {
    const ev = [vevent({ uid: b.id + '-start', title: stopTitle(b, 'start'), date: b.start_date, time: b.start_time, mins: 30, location, desc, alarms: b.start_time ? al('start') : [] })];
    if (b.end_date) ev.push(vevent({ uid: b.id + '-end', title: stopTitle(b, 'end'), date: b.end_date, time: b.end_time, mins: 30, location, desc, alarms: b.end_time ? al('end') : [] }));
    return ev;
  }
  const mins = b.type === 'food' ? 90 : b.type === 'flight' ? 120 : 60;
  return [vevent({ uid: b.id, title: `${t.e} ${b.title || t.n}`, date: b.start_date, time: b.start_time, endDate: b.end_date, endTime: b.end_time, mins, location, desc, alarms: b.start_time ? al('start') : [] })];
}

// The whole trip. opts: { bookings: true, plans: true }
export function tripICS(data, opts = { bookings: true, plans: true }, feed = false) {
  const { trip, places } = data;
  const ev = [];
  if (opts.bookings) (data.bookings || []).forEach((b) => ev.push(...bookingEvents(b, places)));
  if (opts.plans) {
    data.stops.filter((s) => !s.booking_id).forEach((s) => {
      const p = s.place_id && places.find((x) => x.id === s.place_id);
      const title = s.title || (p ? p.name : '');
      if (!title) return;
      const date = toISO(dayDate(trip, s.day_idx));
      ev.push(vevent({ uid: s.id, title, date, time: s.time || '', location: p ? [p.name, p.addr].filter(Boolean).join(', ') : '', desc: [s.note, p && p.note].filter(Boolean).join('\n') }));
    });
  }
  return wrap(trip.title, ev, feed);
}
export const bookingICS = (b, places) => wrap(b.title, bookingEvents(b, places));
export const wrap = (name, ev, feed = false) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RKB//Travel planner//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`, ...(feed ? ['REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'] : []), ...ev, 'END:VCALENDAR'].join('\r\n') + '\r\n';

// Hands the file to the device: iPhone/iPad open Calendar's "Add All" sheet; Macs download it (double-click opens Calendar).
export function openICS(text, filename) {
  const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) { window.location.href = url; } else {
    const a = document.createElement('a'); a.href = url; a.download = filename.replace(/[^\w\- ]+/g, '').trim() + '.ics';
    document.body.appendChild(a); a.click(); a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
