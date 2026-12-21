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
    let line = ''; let lastY = null; const lines = [];
    c.items.forEach((it) => {
      const y = Math.round(it.transform[5]);
      if (lastY !== null && Math.abs(y - lastY) > 3) { lines.push(line); line = ''; }
      line += (line && !line.endsWith(' ') ? ' ' : '') + it.str; lastY = y;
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
  const re1 = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}\\.?,?\\s*(\\d{4})?\\b`, 'gi'); // 10 Dec 2026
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
  const re = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*(am|pm|a\.m\.|p\.m\.)?(?![\d.:])/gi;
  while ((r = re.exec(text))) {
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
