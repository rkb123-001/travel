// Reads booking confirmations (pasted text, .eml, .html, .txt, .pdf) entirely in the browser
// and pulls out the key details. Nothing is uploaded anywhere.

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

// ---------- file → text ----------
export function htmlToText(html) {
  const s = String(html)
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d|table|section|header|footer)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '\t');
  const doc = new DOMParser().parseFromString(s, 'text/html');
  return (doc.body ? doc.body.textContent : s).replace(/\u00a0/g, ' ');
}

function decodeQP(s) {
  const bytes = [];
  const t = s.replace(/=\r?\n/g, '');
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '=' && /^[0-9A-F]{2}$/i.test(t.substr(i + 1, 2))) { bytes.push(parseInt(t.substr(i + 1, 2), 16)); i += 2; } else bytes.push(t.charCodeAt(i) & 0xff);
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}
function decodeB64(s) {
  try { const bin = atob(s.replace(/\s+/g, '')); return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); } catch { return ''; }
}
function decodeHeader(v) {
  return String(v || '').replace(/=\?([^?]+)\?([QB])\?([^?]*)\?=/gi, (_, cs, enc, txt) => (enc.toUpperCase() === 'B' ? decodeB64(txt) : decodeQP(txt.replace(/_/g, ' '))));
}

// Minimal MIME reader: returns { subject, text }
export function emlToText(raw) {
  const split = (part) => { const i = part.search(/\r?\n\r?\n/); return i < 0 ? [part, ''] : [part.slice(0, i), part.slice(i).replace(/^\r?\n\r?\n/, '')]; };
  const headersOf = (h) => {
    const out = {}; h.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/).forEach((l) => { const m = l.match(/^([\w-]+):\s*(.*)$/); if (m) out[m[1].toLowerCase()] = m[2]; });
    return out;
  };
  const [h0, b0] = split(raw);
  const H = headersOf(h0);
  const plain = []; const html = [];
  const walk = (headers, body) => {
    const ct = headers['content-type'] || 'text/plain';
    const bm = ct.match(/boundary="?([^";]+)"?/i);
    if (/multipart\//i.test(ct) && bm) {
      body.split('--' + bm[1]).slice(1).forEach((p) => { if (p.startsWith('--')) return; const [ph, pb] = split(p.replace(/^\r?\n/, '')); walk(headersOf(ph), pb); });
      return;
    }
    const enc = (headers['content-transfer-encoding'] || '').toLowerCase();
    const txt = enc === 'base64' ? decodeB64(body) : enc === 'quoted-printable' ? decodeQP(body) : body;
    if (/text\/html/i.test(ct)) html.push(txt); else if (/text\/plain/i.test(ct)) plain.push(txt);
  };
  walk(H, b0);
  const text = html.length ? html.map(htmlToText).join('\n') : plain.join('\n');
  return { subject: decodeHeader(H.subject), text: text || b0 };
}

export async function pdfToText(buf) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const pages = [];
  for (let i = 1; i <= Math.min(doc.numPages, 20); i++) {
    const page = await doc.getPage(i);
    const c = await page.getTextContent();
    let line = ''; let lastY = null; let lastEnd = null; const lines = [];
    c.items.forEach((it) => {
      if (!it.str && !it.hasEOL) return;
      const x = it.transform[4]; const y = Math.round(it.transform[5]); const fs = Math.abs(it.transform[0]) || 10;
      if (lastY !== null && Math.abs(y - lastY) > 3) { lines.push(line); line = ''; lastEnd = null; }
      const gap = lastEnd === null ? 0 : x - lastEnd;
      if (line && !line.endsWith(' ') && !it.str.startsWith(' ') && gap > fs * 0.2) line += ' ';
      line += it.str; lastY = y; lastEnd = x + (it.width || 0);
      if (it.hasEOL) { lines.push(line); line = ''; lastEnd = null; lastY = null; }
    });
    lines.push(line); pages.push(lines.join('\n'));
  }
  return pages.join('\n');
}

export async function fileToText(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return { subject: file.name.replace(/\.pdf$/i, ''), text: await pdfToText(await file.arrayBuffer()) };
  const raw = await file.text();
  if (name.endsWith('.eml') || /^(received|from|return-path|mime-version|delivered-to):/im.test(raw.slice(0, 2000))) return emlToText(raw);
  if (name.endsWith('.html') || name.endsWith('.htm') || /<html|<body|<table/i.test(raw.slice(0, 3000))) return { subject: '', text: htmlToText(raw) };
  return { subject: '', text: raw };
}

// ---------- text → details ----------
function findDates(text, fallbackYear) {
  const out = [];
  const add = (idx, len, y, m, d) => { if (m >= 0 && m < 12 && d >= 1 && d <= 31) out.push({ idx, end: idx + len, date: iso(y, m, d) }); };
  let r;
  const re1 = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s/-]+(?:of\\s+)?${MON}\\.?[,\\s/-]*(\\d{4})?\\b`, 'gi'); // 10 Dec 2026, 22/Dec/2026
  while ((r = re1.exec(text))) add(r.index, r[0].length, r[3] ? +r[3] : fallbackYear, MONTHS[r[2].slice(0, 3).toLowerCase()] ?? MONTHS[r[2].slice(0, 4).toLowerCase()], +r[1]);
  const re2 = new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s*(\\d{4})?\\b`, 'gi'); // December 10, 2026
  while ((r = re2.exec(text))) add(r.index, r[0].length, r[3] ? +r[3] : fallbackYear, MONTHS[r[1].slice(0, 3).toLowerCase()], +r[2]);
  const re3 = /\b(20\d{2})-(\d{2})-(\d{2})\b/g; // 2026-12-10
  while ((r = re3.exec(text))) add(r.index, r[0].length, +r[1], +r[2] - 1, +r[3]);
  const re4 = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2}|\d{2})\b/g; // 10/12/2026 (day first)
  while ((r = re4.exec(text))) { const y = r[3].length === 2 ? 2000 + +r[3] : +r[3]; add(r.index, r[0].length, y, +r[2] - 1, +r[1]); }
  const seen = new Set();
  return out.sort((a, b) => a.idx - b.idx).filter((d) => { const k = d.idx; if (seen.has(k) || out.some((o) => o !== d && o.idx <= d.idx && o.end >= d.end && o.end - o.idx > d.end - d.idx)) return false; seen.add(k); return true; });
}
function findTimes(text) {
  const out = []; let r;
  const re = /\b([01]?\d|2[0-3])([:.])([0-5]\d)(?::[0-5]\d)?\s*(am|pm|a\.m\.|p\.m\.)?(?![\d.:])/gi;
  while ((r = re.exec(text))) {
    const before = text.slice(Math.max(0, r.index - 2), r.index);
    if (/[$£€]\s?$/.test(before) || /[\d.,]$/.test(before) || (r[2] === '.' && !r[4])) continue; // prices like $18.45, not times
    r = [r[0], r[1], r[3], r[4]]; r.index = re.lastIndex - r[0].length;
    let h = +r[1]; const ap = (r[3] || '').toLowerCase().replace(/\./g, '');
    if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
    out.push({ idx: r.index, time: `${pad(h)}:${r[2]}` });
  }
  const re2 = /\b(1[0-2]|0?[1-9])\s*(am|pm)\b/gi;
  while ((r = re2.exec(text))) { let h = +r[1]; if (r[2].toLowerCase() === 'pm' && h < 12) h += 12; if (r[2].toLowerCase() === 'am' && h === 12) h = 0; out.push({ idx: r.index, time: `${pad(h)}:00` }); }
  return out.sort((a, b) => a.idx - b.idx);
}
// first date/time found within `span` characters after a keyword
function near(text, kw, dates, times, span = 160) {
  const m = text.search(kw);
  if (m < 0) return null;
  const d = dates.find((x) => x.idx >= m && x.idx - m < span);
  const t = times.find((x) => x.idx >= m && x.idx - m < span);
  return d || t ? { date: d && d.date, time: t && t.time } : null;
}

const LABELS = /^(booking|confirmation|reservation|reference|ref|pnr|itinerary|order|e-?ticket|ticket|passenger|traveller|traveler|guest|lead guest|name|seat|class|cabin|fare|terminal|gate|baggage|bags|luggage|check[- ]?in|check[- ]?out|arrival|departure|depart|arrive|room|room type|property|hotel|accommodation|address|location|meeting point|phone|telephone|tel|contact|vehicle|car|pick[- ]?up|drop[- ]?off|return|flight|airline|operator|provider|total|total paid|amount paid|price|cost|nights|guests|adults|children|time|date|duration|platform|coach|carriage|host|cancellation)s?\b/i;
function labelled(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    let m = l.match(/^([A-Za-z][A-Za-z0-9 /&'()#.-]{1,34}?)\s*(?:[:：]|\t)\s*(.{1,140})$/);
    if (m && /\d$/.test(m[1].trim()) && /^\d/.test(m[2])) m = null;
    if (m && LABELS.test(m[1].trim())) { out.push({ k: tidyLabel(m[1]), v: m[2].trim() }); continue; }
    const m2 = l.match(/^(departure|departs?|return|arrival|arrives?|check[- ]?in|check[- ]?out|pick[- ]?up|drop[- ]?off|date|time)\s+(\d.{0,120})$/i);
    if (m2) { out.push({ k: tidyLabel(m2[1]), v: m2[2].trim() }); continue; }
    // label on one line, value on the next
    if (l.length < 36 && LABELS.test(l) && !/[:：]/.test(l) && /^[A-Za-z][A-Za-z /&'()#-]*$/.test(l) && i + 1 < lines.length) {
      const v = lines[i + 1].trim();
      if (v && v.length <= 120 && !LABELS.test(v.split(/\s/)[0] + ' ')) { out.push({ k: tidyLabel(l), v }); i++; }
    }
  }
  const seen = new Set();
  return out.filter((x) => { const key = x.k.toLowerCase() + '|' + x.v.toLowerCase(); if (seen.has(key) || seen.has(x.k.toLowerCase())) return false; seen.add(key); seen.add(x.k.toLowerCase()); return true; });
}
const tidyLabel = (s) => { const t = s.trim().replace(/\s+/g, ' ').replace(/[#.]$/, ''); return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase(); };

export const TYPES = {
  flight: { n: 'Flight', e: '✈︎' }, stay: { n: 'Stay', e: '⌂' }, car: { n: 'Car hire', e: '◉' }, transport: { n: 'Train / ferry / bus', e: '⇄' },
  activity: { n: 'Tour / ticket', e: '★︎' }, food: { n: 'Restaurant', e: '✻' }, other: { n: 'Booking', e: '•' },
};

export function parseBooking(input, trip) {
  const subject = (input.subject || '').trim();
  const text = (input.text || '').replace(/\r/g, '').replace(/ *\t[ \t]*/g, '\t').replace(/ +/g, ' ').replace(/^\t+|\t+$/gm, '').replace(/\n\s*\n+/g, '\n');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const all = subject + '\n' + text;
  const year = trip && trip.start_date ? +trip.start_date.slice(0, 4) : new Date().getFullYear();
  const dates = findDates(all, year);
  const times = findTimes(all);
  const low = all.toLowerCase();
  const score = {
    flight: (low.match(/\b(flight|boarding|airline|departs?|e-?ticket|baggage|terminal|airport)\b/g) || []).length * 2 + (/\b[A-Z]{3}\s*(→|->|–|-|to)\s*[A-Z]{3}\b/.test(all) ? 4 : 0),
    stay: (low.match(/\b(check-?in|check-?out|hotel|resort|accommodation|airbnb|booking\.com|room|nights?|host|apartment|motel|lodge|guesthouse|chalet)\b/g) || []).length * 2,
    car: (low.match(/\b(car hire|car rental|rental car|vehicle|pick-?up|drop-?off|hertz|avis|europcar|sixt|thrifty|enterprise)\b/g) || []).length * 2,
    transport: (low.match(/\b(train|ferry|coach|bus|rail|platform|carriage|transperth|sealink|rottnest express)\b/g) || []).length * 2,
    activity: (low.match(/\b(tour|ticket|admission|entry|experience|event|activity|session|show|museum|park|kayak|cruise)\b/g) || []).length,
    food: (low.match(/\b(table for|reservation at|restaurant|dinner|lunch|brunch|opentable|covers)\b/g) || []).length * 2,
  };
  let type = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  type = type[1] >= 2 ? type[0] : 'other';

  const fields = [];
  const push = (k, v) => { const val = String(v || '').trim(); if (val && !fields.some((f) => f.k.toLowerCase() === k.toLowerCase() || f.v.toLowerCase() === val.toLowerCase())) fields.push({ k, v: val }); };

  // booking reference
  const ref = all.match(/\b(?:booking|confirmation|reservation|order|itinerary|pnr)\s*(?:reference|ref\.?|number|no\.?|code|id|#)?\s*(?:is)?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,15})\b/i);
  if (ref && /\d/.test(ref[1]) || (ref && /^[A-Z]{6}$/.test(ref[1]))) push('Reference', ref[1].toUpperCase());

  // flights
  const flights = [];
  if (type === 'flight') {
    const re = /\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{1,4})\b/g; let r;
    while ((r = re.exec(all))) {
      const code = r[1] + r[2];
      if (/^(\d{2}|[A-Z]\d)$/.test(r[1]) && !/[A-Z]/.test(r[1])) continue;
      if (/^(AM|PM|TO|NO|OF|IN|ON|AT|BY|UK|US|AU|WA|ID)$/.test(r[1])) continue;
      if (+r[2] >= 1900 && +r[2] <= 2100 && r[2].length === 4) continue;
      const ctx = all.slice(Math.max(0, r.index - 60), r.index + 60).toLowerCase();
      if (!/flight|depart|→|->|airline|operated|[a-z]{3}\s*(-|to)\s*[a-z]{3}/.test(ctx)) continue;
      if (!flights.some((f) => f.code === code)) flights.push({ code, idx: r.index });
    }
    const RT = /\b([A-Z]{3})\s*(?:→|->|–|-|to)\s*([A-Z]{3})\b/g;
    const routes = []; let rr; while ((rr = RT.exec(all))) routes.push({ a: rr[1], b: rr[2], idx: rr.index });
    flights.forEach((f, i) => {
      const end = flights[i + 1] ? flights[i + 1].idx : all.length;
      const seg = all.slice(f.idx, end);
      const r0 = routes.find((r) => r.idx >= f.idx - 40 && r.idx < end);
      if (r0) f.route = `${r0.a} → ${r0.b}`;
      const d = dates.find((x) => x.idx >= f.idx && x.idx < end) || dates.filter((x) => x.idx < f.idx).pop();
      const dm = seg.search(/depart|departs|leaves/i);
      const t = times.find((x) => x.idx >= f.idx + Math.max(0, dm) && x.idx < end) || times.find((x) => x.idx >= f.idx && x.idx < end);
      f.date = d && d.date; f.time = t && t.time;
    });
    if (flights.length) push(flights.length > 1 ? 'Flights' : 'Flight', flights.map((f) => f.code + (f.route ? ' ' + f.route : '')).join(', '));
    else if (routes[0]) push('Route', `${routes[0].a} → ${routes[0].b}`);
    if (!lines.some((l) => /^(departure|departs?|arrival|arrives?)\b/i.test(l))) {
      const dep = near(all, /depart|departure|departs|leaves/i, dates, times);
      const arr = near(all, /arriv/i, dates, times);
      if (dep) push('Departs', [dep.date && fmtISO(dep.date), dep.time].filter(Boolean).join(' '));
      if (arr) push('Arrives', [arr.date && fmtISO(arr.date), arr.time].filter(Boolean).join(' '));
    }
  }
  // stays
  let cin = null; let cout = null;
  if (type === 'stay') {
    cin = near(all, /check[- ]?in/i, dates, times, 200);
    cout = near(all, /check[- ]?out/i, dates, times, 200);
    if (cin) push('Check-in', [cin.date && fmtISO(cin.date), cin.time].filter(Boolean).join(' '));
    if (cout) push('Check-out', [cout.date && fmtISO(cout.date), cout.time].filter(Boolean).join(' '));
  }
  let pick = null; let drop = null;
  if (type === 'car') {
    pick = near(all, /pick[- ]?up/i, dates, times, 200); drop = near(all, /drop[- ]?off|return/i, dates, times, 200);
    if (pick) push('Pick-up', [pick.date && fmtISO(pick.date), pick.time].filter(Boolean).join(' '));
    if (drop) push('Drop-off', [drop.date && fmtISO(drop.date), drop.time].filter(Boolean).join(' '));
  }

  labelled(lines).forEach((f) => push(f.k, f.v));

  // address / phone / total, if not labelled
  const addr = lines.find((l) => l.length < 120 && /\d/.test(l) && /\b(street|st|road|rd|avenue|ave|drive|dr|lane|ln|terrace|tce|highway|hwy|parade|pde|place|pl|way|crescent|cres|boulevard|blvd|esplanade|square|close)\b\.?/i.test(l) && /\b(WA|NSW|VIC|QLD|SA|TAS|NT|ACT|\d{4,5}|[A-Z]{1,2}\d{1,2}[A-Z]?\s?\d[A-Z]{2})\b/.test(l));
  if (addr && !fields.some((f) => /address|location/i.test(f.k))) push('Address', addr.replace(/^address\s*[:：]?\s*/i, ''));
  const phone = all.match(/(?:phone|tel|telephone|call|contact)[^\d+\n]{0,12}(\+?\d[\d\s()-]{6,18}\d)/i);
  if (phone && !fields.some((f) => /phone|tel|contact/i.test(f.k))) push('Phone', phone[1].replace(/\s+/g, ' '));
  const total = all.match(/\b(?:total(?: price| paid| amount| cost)?|amount paid|grand total|you paid)\b[^\d$£€\n]{0,20}?((?:[A-Z]{3}|AU\$|A\$|US\$|[$£€])\s?\d[\d,]*(?:\.\d{2})?|\d[\d,]*(?:\.\d{2})?\s?(?:[A-Z]{3}))/i);
  if (total && !fields.some((f) => /total|paid|price|cost/i.test(f.k))) push('Total', total[1]);

  // title
  const prop = fields.find((f) => /^(property|hotel|accommodation|airline|operator|provider|restaurant)$/i.test(f.k));
  const named = lines.slice(0, 40).find((l) => l.length < 60 && /\b(hotel|resort|apartments?|lodge|motel|inn|suites|villa|cottage|house|retreat|airways|airlines|air|ferry|express|tours?|experiences?|restaurant|caf[eé]|bar)\b/i.test(l) && !/[:@]/.test(l));
  const cleanSubject = subject.replace(/^(re|fwd?|fw)\s*:\s*/i, '').replace(/\b(your|booking|reservation|confirmation|confirmed|is confirmed|e-?ticket|receipt|itinerary)\b[:!-]*/gi, ' ').replace(/\s+/g, ' ').trim();
  const cleanLine = (l) => String(l || '').replace(/^.*?\b(?:confirmed|booked|reservation|booking|stay)\s+(?:at|with|for)\s+/i, '').replace(/\b(your|booking|reservation|confirmation|confirmed|is confirmed|e-?ticket|tickets?|receipt|itinerary|car rental|car hire)\b[:!-]*/gi, ' ').replace(/\s+/g, ' ').trim();
  const brand = lines.slice(0, 15).find((l) => l.length < 60 && /\b(hertz|avis|europcar|sixt|thrifty|budget|enterprise|east coast|bayswater|qantas|virgin|jetstar|malaysia airlines|emirates|singapore airlines|rottnest express|sealink|transwa|airbnb|booking\.com|expedia)\b/i.test(l));
  let title = type === 'flight' && flights.length
    ? (flights.length > 1 && flights[0].route && flights[flights.length - 1].route
      ? `${flights.map((f) => f.code).join(' + ')} ${flights[0].route.split(' → ')[0]} → ${flights[flights.length - 1].route.split(' → ')[1]}`
      : `${flights[0].code}${flights[0].route ? ' ' + flights[0].route : ''}`)
    : (prop && prop.v) || cleanLine(named) || cleanLine(brand) || cleanSubject || cleanLine(lines[0]) || TYPES[type].n;
  if (!title) title = TYPES[type].n;
  title = title.slice(0, 70);

  // calendar suggestions within the trip
  const inTrip = (d) => trip && d && d >= trip.start_date && d <= trip.end_date;
  const events = [];
  const ev = (when, label) => { if (when && inTrip(when.date)) events.push({ date: when.date, time: when.time || '', title: label, on: true }); };
  if (type === 'flight') {
    if (flights.length) flights.forEach((f) => ev(f.date && { date: f.date, time: f.time }, `${TYPES.flight.e} ${f.code}${f.route ? ' ' + f.route : ''}`));
    else { const dep = near(all, /depart|departure|departs|leaves/i, dates, times); ev(dep || (dates[0] && { date: dates[0].date, time: times[0] && times[0].time }), `${TYPES.flight.e} ${title}`); }
  } else if (type === 'stay') {
    ev(cin, `Check in: ${title}`); ev(cout, `Check out: ${title}`);
  } else if (type === 'car') {
    ev(pick, `Pick up car: ${title}`); ev(drop, `Drop off car: ${title}`);
  } else if (dates.length) {
    ev({ date: dates[0].date, time: times[0] && times[0].time }, title);
  }
  // start / end for the structured booking
  let start = null; let end = null;
  if (type === 'flight' && flights.length) { start = flights[0].date ? { date: flights[0].date, time: flights[0].time } : null; }
  else if (type === 'stay') { start = cin; end = cout; }
  else if (type === 'car') { start = pick; end = drop; }
  if (!start && dates.length) start = { date: dates[0].date, time: times[0] && times[0].time };
  return { type, title, fields: fields.slice(0, 18).map((f) => ({ ...f, on: true })), events, start, end, found: dates.length + fields.length };
}

export function fmtISO(d) {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// ======================================================================= v2: structured bookings
// Fallback reader used when Claude isn't available. Returns [{type, title, provider, reference, start_date, start_time,
// end_date, end_time, location, details:[{k,v}]}]. One entry per flight leg / ferry or train leg.
const NOISE = /https?:\/\/|file:\/\/|^\d{1,2}\/\d{1,2}\/\d{2,4},\s*\d{1,2}:\d{2}|^page \d+ (of|\/) \d+$|^\d+\/\d+$/i;
const CUT = /^(copies of receipts|receipt for\b|terms (&|and) conditions$|purchase conditions$|important information$)/i;
const IGN = /(date of reservation|reservation date|booked on|booking date|created|issued|order date|receipt|transaction|txn|payment|paid on|printed|date of issue|invoice date)/i;
const START = /(plan start|starts?\b|start (date|time)|depart|departure|leaves|pick[- ]?up|check[- ]?in|^date\b|arrival date|tour date|session|time slot|reservation (for|time))/i;
const END = /(plan finish|finish|ends?\b|end (date|time)|return\b|arriv|drop[- ]?off|check[- ]?out)/i;
const JUNK_VAL = /^(selection|allowance|book a|book now|rentals|find us|learn more|checked|purchase now|rent a car|book a room|confirmed|yes|no)$/i;
const BAD_LABEL = /(system|details$|status|summary|info$|conditions|selection|contact|operator|^email|e-mail|^mobile|^txn|^receipt|^location$|^card)/i;
const BRANDS = /\b(qatar airways|qantas|virgin australia|jetstar|malaysia airlines|emirates|singapore airlines|british airways|etihad|cathay pacific|air new zealand|rottnest express|sealink|transwa|transperth|hertz|avis|europcar|sixt|thrifty|budget|enterprise|east coast car rentals|airbnb|booking\.com|expedia|hotels\.com|agoda|opentable|getyourguide|viator|klook)\b/i;

const cleanHint = (h) => String(h || '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_]+/g, ' ')
  .replace(/\b\d{1,2}(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\d{2,4}\b/gi, ' ')
  .replace(/\b(booking|reservation|order)?\s*(confirmation|confirmed|receipt|invoice|e-?ticket|itinerary)\b/gi, ' ')
  .replace(/\b[A-Z0-9]{6,}\b/g, ' ').replace(/^[\s\-–|:]+|[\s\-–|:]+$/g, '').replace(/\s*[-–|]\s*$/g, '').replace(/\s+/g, ' ').trim();

export function parseBookings(input, trip) {
  const year = trip && trip.start_date ? +trip.start_date.slice(0, 4) : new Date().getFullYear();
  const inTrip = (d) => trip && d && d >= trip.start_date && d <= trip.end_date;
  const raw = (input.text || '').replace(/\r/g, '').replace(/\u00a0/g, ' ').replace(/ *\t[ \t]*/g, '\t').replace(/ +/g, ' ');
  let lines = raw.split('\n').map((l) => l.replace(/^\t+|\t+$/g, '').trim()).filter((l) => l && !NOISE.test(l));
  const cut = lines.findIndex((l) => CUT.test(l));
  if (cut > 3) lines = lines.slice(0, cut);
  const text = lines.join('\n');
  const low = text.toLowerCase();
  const hint = cleanHint(input.subject || input.name || '');

  // per-line dates and times (ignoring booking/payment dates)
  const info = lines.map((l, i) => {
    const ds = findDates(l, year); const ts = findTimes(l);
    return { i, l, date: ds[0] && ds[0].date, time: ts[0] && ts[0].time, ign: IGN.test(l) || IGN.test(lines[i - 1] || '') && !ds.length };
  });
  const whenAt = (i, span = 3) => { // date on line i (or the next lines) + the nearest time
    let date = null; let time = null;
    for (let k = i; k < Math.min(lines.length, i + span); k++) { if (!date && info[k].date && !info[k].ign) date = info[k].date; if (!time && info[k].time && !info[k].ign) time = info[k].time; if (date && time) break; }
    return date || time ? { date, time } : null;
  };
  const labelled = (re, span) => { for (const x of info) if (re.test(x.l) && !x.ign) { const w = whenAt(x.i, span); if (w && w.date) return w; } return null; };

  // ---- type
  const cnt = (re) => (low.match(re) || []).length;
  const score = {
    flight: cnt(/\b(flight|boarding|airline|e-?ticket|baggage|terminal|airport|pnr)\b/g) * 2,
    stay: cnt(/\b(check-?in|check-?out|nights?)\b/g) * 3 + cnt(/\b(hotel|resort|accommodation|airbnb|room type|apartment|motel|lodge|guesthouse|chalet|villa)\b/g),
    car: cnt(/\b(car hire|car rental|rental car|vehicle|hertz|avis|europcar|sixt|thrifty)\b/g) * 3,
    transport: cnt(/\b(ferry|ferries|train|coach|bus|rail|platform|carriage|sealink|transwa|transperth|rottnest express)\b/g) * 2,
    activity: cnt(/\b(tour|tickets?|admission|entry|experience|event|activity|session|show|museum|kayak|cruise|bikes?|snorkel|hire|rental|lesson|class)\b/g),
    food: cnt(/\b(table for|restaurant|dinner|lunch|brunch|opentable|covers|dining)\b/g) * 2,
  };
  if (/check-?in/.test(low) && /check-?out/.test(low)) score.stay += 6;
  let type = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  type = type[1] >= 2 ? type[0] : 'other';

  // ---- shared fields
  let reference = '';
  { const re = /\b(?:booking|confirmation|reservation|order|itinerary|pnr|reference)\b[ \t]*(?:reference|ref\.?|number|no\.?|code|id|#)?[ \t]*(?:\((?:pnr|ref)\))?[ \t]*(?:is)?[ \t]*[:#]?[ \t]*([A-Z0-9][A-Z0-9-]{4,15})\b/gi; let m;
    while ((m = re.exec(text))) { if (/\d/.test(m[1]) || /^[A-Z0-9]{6}$/.test(m[1])) { reference = m[1].toUpperCase(); break; } } }
  let provider = '';
  { const m = text.match(/\b(?:booking|booked|travelling|traveling|flying|staying|reservation) with ([A-Z][\w&'.-]*(?: [A-Z][\w&'.-]*){0,4})/); if (m) provider = m[1].replace(/[.,]$/, ''); }
  if (!provider) { const b = text.match(BRANDS); if (b) provider = b[0].replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\.Com\b/, '.com'); }
  if (!provider) provider = lines.slice(0, 6).find((l) => l.length < 45 && !/\d|:|@/.test(l) && l.split(' ').length <= 5 && !/^(tax invoice|invoice|receipt|booking|confirm|order|thank|dear|details|your|hello|hi\b)/i.test(l)) || '';

  const details = [];
  const add = (k, v) => { v = String(v || '').replace(/^[:\s]+/, '').trim(); if (v && !details.some((d) => d.k.toLowerCase() === k.toLowerCase() || d.v.toLowerCase() === v.toLowerCase())) details.push({ k, v }); };
  // passengers written like "/Name One/Name Two"
  { const blk = []; lines.forEach((l, i) => { if (/^\/[A-Za-z]/.test(l)) blk.push(l + (lines[i + 1] && /^[a-z]+\/?[A-Za-z ]*$/.test(lines[i + 1]) ? ' ' + lines[i + 1] : '')); });
    const names = [...new Set(blk.join('/').split('/').map((x) => x.trim().replace(/\b\w/g, (c) => c.toUpperCase())).filter((x) => x.length > 2))];
    if (names.length) add('Passengers', names.join(', ')); }
  // order items "1 Adult Bike - Small 1 $35.00"
  { const items = lines.map((l) => l.match(/^\d{1,2}\s+(.{3,50}?)\s+(\d{1,2})\s+[$£€]\s?[\d.,]+$/)).filter(Boolean).map((m) => `${m[1]}${+m[2] > 1 ? ' × ' + m[2] : ''}`);
    if (items.length) add('Items', items.join(', ')); }
  // "Label: value" lines
  labelledLines(lines).forEach((f) => { if (!BAD_LABEL.test(f.k) && !JUNK_VAL.test(f.v.replace(/^[:\s]+/, '')) && !/^(date|time|booking ref|reference|booking reference|confirmation number|reservation number|order number|pnr|plan start at|plan finish at|created at)$/i.test(f.k) && !IGN.test(f.k)) add(f.k, f.v); });
  // address (joins a line ending in a comma with the next)
  let location = '';
  for (let i = 0; i < lines.length && !location; i++) {
    const cand = lines[i] + (lines[i].endsWith(',') && lines[i + 1] ? ' ' + lines[i + 1] : '');
    if (cand.length < 140 && /\b(street|st|road|rd|avenue|ave|drive|dr|lane|terrace|tce|highway|hwy|parade|pde|place|pl|way|crescent|boulevard|esplanade|square|close|wharf|jetty|quay)\b\.?/i.test(cand) && /\b(WA|NSW|VIC|QLD|SA|TAS|NT|ACT|\d{4,5}|[A-Z]{1,2}\d{1,2}[A-Z]?\s?\d[A-Z]{2})\b/.test(cand)) location = cand.replace(/^(address|location|located)\s*[:：]?\s*/i, '').replace(/,$/, '');
  }
  { const biz = lines.filter((l) => !/@|^(customer|guest|passenger|mobile|your)/i.test(l)).map((l) => l.match(/(\+\d{1,3}\s?\(?\d{1,2}\)?[\d\s]{6,14}\d)\s*$/)).filter(Boolean);
    const m = text.match(/(?:phone|tel|telephone|call us|contact us)[^\d+\n]{0,12}(\+?\d[\d\s()-]{6,18}\d)/i) || biz[biz.length - 1];
    if (m && !details.some((d) => /phone|tel/i.test(d.k))) add('Phone', m[1].replace(/\s+/g, ' ')); }
  { const order = [/grand total[^\d$£€\n]{0,12}((?:[A-Z]{3}|A?U?\$|[$£€])\s?\d[\d,]*(?:\.\d{2})?)/i, /total paid[^\d$£€\n]{0,12}((?:[A-Z]{3}|A?U?\$|[$£€])\s?\d[\d,]*(?:\.\d{2})?)/i, /total (?:gross|price|amount|cost)?[^\d$£€\n]{0,20}?((?:[A-Z]{3}|A?U?\$|[$£€])\s?\d[\d,]*(?:\.\d{2})?)/i];
    for (const re of order) { const m = text.match(re); if (m) { add('Total paid', m[1]); break; } } }
  const base = { provider, reference, location, details };

  // ---- flights: one booking per leg
  if (type === 'flight') {
    const fl = [];
    lines.forEach((l, i) => {
      const re = /\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{1,4})\b(?![/\d])/g; let m;
      while ((m = re.exec(l))) {
        if (/^(AM|PM|TO|NO|OF|IN|ON|AT|BY|UK|US|AU|WA|ID|FY|PO|GST|AB)$/.test(m[1]) || /^\d{4}$/.test(m[2]) && +m[2] > 1900 && +m[2] < 2100 && !/flight|^\s*[A-Z\d]{2}\s?\d{4}\s*$/i.test(l)) continue;
        if (l.length > 50 && !/flight|operated|→|->/i.test(l)) continue;
        const code = m[1] + ' ' + m[2];
        if (!fl.some((f) => f.code === code)) fl.push({ code, i });
      }
    });
    if (fl.length) {
      const firstDate = info.findIndex((x) => x.date && !x.ign);
      const before = firstDate >= 0 && firstDate < fl[0].i;
      return fl.map((f, k) => {
        const a = before ? (k ? fl[k - 1].i + 1 : 0) : f.i;
        const z = before ? f.i + 1 : (fl[k + 1] ? fl[k + 1].i : lines.length);
        const seg = info.slice(a, z);
        let whens = []; seg.forEach((x) => { if (x.date && !x.ign) { const w = whenAt(x.i, 3); if (w) whens.push(w); } });
        // a heading date with no time ("Thursday, 31 December 2026") gives way to the same date with a time
        whens = whens.filter((w, k) => w.time || !whens.slice(k + 1).some((v) => v.date === w.date && v.time));
        const codes = []; seg.forEach((x) => { const m = x.l.match(/^([A-Z]{3})$/) || x.l.match(/\(([A-Z]{3})\)/); if (m && !/^(AUD|GBP|USD|EUR|PNR|GST|ABN|QAR)$/.test(m[1])) codes.push(m[1]); const r = x.l.match(/\b([A-Z]{3})\s*(?:→|->|–|-|to)\s*([A-Z]{3})\b/); if (r) codes.push(r[1], r[2]); });
        const dep = codes[0]; const arr = codes.length > 1 ? codes[codes.length - 1] : '';
        const airport = seg.map((x) => x.l).find((l) => /airport/i.test(l)) || '';
        const s0 = whens[0]; const s1 = whens.length > 1 ? whens[whens.length - 1] : null;
        return {
          ...base, type: 'flight', title: `${f.code.replace(' ', '')}${dep && arr ? ` ${dep} → ${arr}` : ''}`,
          start_date: (s0 && s0.date) || '', start_time: (s0 && s0.time) || '', end_date: (s1 && s1.date) || '', end_time: (s1 && s1.time) || '',
          location: airport.replace(/^[^,]*,\s*/, '') || (dep ? dep + ' airport' : ''), details: k === 0 ? details : [],
        };
      });
    }
  }
  // ---- ferry / train legs written as "10:30 am B Shed Fremantle to Rottnest Island"
  const legs = [];
  info.forEach((x) => {
    const m = x.l.match(/^(\d{1,2}[:.]\d{2}\s*(?:am|pm)?)\s+(.{2,60}?)\s+to\s+(.{2,60}?)(?:\s*\(.*\))?$/i);
    if (!m) return;
    let date = null; for (let k = x.i; k >= 0 && !date; k--) if (info[k].date && !info[k].ign) date = info[k].date;
    legs.push({ date, time: findTimes(m[1])[0] && findTimes(m[1])[0].time, from: m[2].trim(), to: m[3].trim() });
  });
  if (legs.length) {
    const who = provider || btypeName(type);
    return legs.map((g, k) => ({ ...base, type: type === 'activity' ? 'transport' : type, title: `${who}: ${g.from} → ${g.to}`, start_date: g.date || '', start_time: g.time || '', end_date: '', end_time: '', location: g.from, details: k === 0 ? details : [] }));
  }
  // ---- everything else: one booking
  const start = labelled(START, 3) || (() => { const x = info.find((y) => y.date && !y.ign && inTrip(y.date)) || info.find((y) => y.date && !y.ign); return x ? whenAt(x.i, 3) : null; })();
  const end = labelled(END, 3);
  const title = (type !== 'flight' && hint && hint.split(' ').length >= 2 ? hint : '') || provider || hint || btypeName(type);
  return [{
    ...base, type, title: title.slice(0, 70),
    start_date: (start && start.date) || '', start_time: (start && start.time) || '',
    end_date: end && end.date && (!start || end.date >= start.date) ? end.date : '', end_time: (end && end.date && (!start || end.date >= start.date) && end.time) || '',
  }];
}
const btypeName = (t) => (TYPES[t] || TYPES.other).n;
function labelledLines(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m = l.match(/^([A-Za-z][A-Za-z0-9 /&'()#.-]{1,34}?)\s*(?:[:：]|\t)\s*(.{1,140})$/);
    if (m && /\d$/.test(m[1].trim()) && /^\d/.test(m[2])) m = null;
    if (m && LABELS.test(m[1].trim()) && m[1].trim().split(' ').length <= 4) { out.push({ k: tidyLabel(m[1]), v: m[2].trim() }); continue; }
    if (l.length < 36 && LABELS.test(l) && l.split(' ').length <= 4 && /^[A-Za-z][A-Za-z /&'()#-]*$/.test(l) && i + 1 < lines.length) {
      const v = lines[i + 1].trim();
      if (v && v.length <= 120 && /\d|[A-Z]{2}/.test(v) && !LABELS.test(v.split(/\s/)[0] + ' ')) { out.push({ k: tidyLabel(l), v }); i++; }
    }
  }
  return out;
}

// Everything in a document a person might want to pick by hand in the review screen.
export function pickList(plain, trip) {
  const year = trip && trip.start_date ? +trip.start_date.slice(0, 4) : new Date().getFullYear();
  const lines = String(plain || '').replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !NOISE.test(l));
  const whens = []; const seenW = new Set();
  lines.forEach((l, i) => {
    const ds = findDates(l, year); const ts = findTimes(l);
    ds.forEach((d) => {
      let t = ts[0] && ts[0].time;
      if (!t) for (let k = i + 1; k < Math.min(lines.length, i + 3) && !t; k++) { const tt = findTimes(lines[k])[0]; if (tt && !findDates(lines[k], year).length) t = tt.time; }
      const key = d.date + ' ' + (t || '');
      if (!seenW.has(key)) { seenW.add(key); whens.push({ date: d.date, time: t || '', ctx: l.length > 60 ? l.slice(0, 57) + '…' : l }); }
    });
    if (!ds.length) ts.forEach((t) => { const key = ' ' + t.time; if (!seenW.has(key)) { seenW.add(key); whens.push({ date: '', time: t.time, ctx: l.length > 60 ? l.slice(0, 57) + '…' : l }); } });
  });
  const texts = [...new Set(lines.flatMap((l) => {
    const out = [];
    if (l.length >= 3 && l.length <= 90) out.push(l);
    const kv = l.match(/^[^:：]{2,40}[:：]\s*(.{2,90})$/); if (kv) out.push(kv[1].trim());
    (l.match(/\b[A-Z0-9][A-Z0-9-]{4,15}\b/g) || []).filter((c) => /\d/.test(c) && /[A-Z]|\d{5,}/.test(c)).forEach((c) => out.push(c));
    return out;
  }))].slice(0, 250);
  return { whens, texts };
}
