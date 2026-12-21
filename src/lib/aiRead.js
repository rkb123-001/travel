// Turns dropped files / pasted text into draft bookings for the review screen.
// Everything dropped at once goes to Claude in as few requests as possible (usually one).
// If Claude isn't available, the built-in pattern reader is used for text and PDFs.
import { api, demoMode } from './api.js';
import { emlToText, htmlToText, pdfToText, parseBooking } from './bookingParse.js';

const LIMIT = 3_000_000; // bytes of base64 per request (Vercel accepts ~4.5 MB)
const b64 = (buf) => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };

async function shrinkImage(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
  return b64(await blob.arrayBuffer());
}

// one source -> { name, type?, data?, subject?, text?, plain }  (plain = text for the fallback reader)
async function prepare(src) {
  if (!src.file) return { name: src.name || 'Pasted text', text: src.text, plain: src.text };
  const file = src.file; const name = (file.name || '').toLowerCase();
  if (/^image\//.test(file.type) || /\.(png|jpe?g|webp|gif|heic)$/.test(name)) return { name: file.name, type: 'image/jpeg', data: await shrinkImage(file), plain: null };
  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    const buf = await file.arrayBuffer();
    let plain = '';
    try { plain = await pdfToText(buf.slice(0)); } catch (e) { /* scanned PDF */ }
    // text-based PDFs are sent as text (far smaller); scanned ones as the PDF itself
    if (plain.trim().length > 200 || buf.byteLength > LIMIT) return { name: file.name, text: plain, plain };
    return { name: file.name, type: 'application/pdf', data: b64(buf), plain };
  }
  const raw = await file.text();
  if (name.endsWith('.eml') || /^(received|from|return-path|mime-version|delivered-to):/im.test(raw.slice(0, 2000))) {
    const m = emlToText(raw); return { name: file.name, subject: m.subject, text: m.text, plain: m.text };
  }
  const text = (name.endsWith('.html') || name.endsWith('.htm') || /<html|<body|<table/i.test(raw.slice(0, 3000))) ? htmlToText(raw) : raw;
  return { name: file.name, text, plain: text };
}

const blank = { type: 'other', title: '', provider: '', reference: '', start_date: '', start_time: '', end_date: '', end_time: '', location: '', details: [] };

function fromLocal(doc, trip) {
  const r = parseBooking({ subject: doc.subject || '', text: doc.plain }, trip);
  const refF = r.fields.find((f) => /reference|confirmation|reservation|pnr|booking/i.test(f.k) && /\d|^[A-Z]{6}$/.test(f.v));
  const locF = r.fields.find((f) => /^(address|location|meeting point)$/i.test(f.k));
  const skip = new Set([refF, locF]);
  return [{
    ...blank, type: r.type, title: r.title, reference: refF ? refF.v : '',
    start_date: (r.start && r.start.date) || '', start_time: (r.start && r.start.time) || '',
    end_date: (r.end && r.end.date) || '', end_time: (r.end && r.end.time) || '',
    location: locF ? locF.v : '',
    details: r.fields.filter((f) => !skip.has(f) && !/^(check-?in|check-?out|pick-?up|drop-?off|departs|arrives)$/i.test(f.k)).map((f) => ({ k: f.k, v: f.v })),
  }];
}

// sources: [{ file } | { text, name }]
// returns [{ src, bookings, how, error? }]  one entry per source
export async function readSources(sources, trip) {
  const docs = [];
  for (const [i, src] of sources.entries()) {
    try { docs.push({ i, src, ...(await prepare(src)) }); } catch (e) { docs.push({ i, src, error: e.message || 'could not be read' }); }
  }
  const out = docs.map((d) => ({ src: d.src, name: d.name || (d.src.file && d.src.file.name) || 'Pasted text', bookings: [], how: 'claude', error: d.error }));
  const ok = docs.filter((d) => !d.error);

  let claudeDown = demoMode ? 'demo' : '';
  if (!claudeDown && ok.length) {
    // pack documents into as few requests as fit
    const batches = []; let cur = []; let size = 0;
    ok.forEach((d) => {
      const sz = (d.data ? d.data.length : 0) + (d.text ? Math.min(d.text.length, 40000) : 0);
      if (cur.length && (size + sz > LIMIT || cur.length >= 8)) { batches.push(cur); cur = []; size = 0; }
      cur.push(d); size += sz;
    });
    if (cur.length) batches.push(cur);
    const token = await api.token();
    for (const batch of batches) {
      try {
        const r = await fetch('/api/parse-booking', {
          method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify({
            trip: { title: trip.title, start_date: trip.start_date, end_date: trip.end_date },
            docs: batch.map((d, k) => ({ n: k + 1, name: d.name, type: d.type, data: d.data, subject: d.subject, text: d.data ? undefined : d.text })),
          }),
        });
        if (r.status === 404 || r.status === 501) { claudeDown = 'off'; break; }
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { batch.forEach((d) => { out[d.i].claudeError = j.error || 'Claude could not read this (' + r.status + ')'; }); continue; }
        (j.bookings || []).forEach((b) => {
          const d = batch[(b.source || 1) - 1] || batch[0];
          out[d.i].bookings.push({ ...blank, ...b, details: (b.details || []).map((x) => ({ k: x.label, v: x.value })) });
        });
      } catch (e) { batch.forEach((d) => { out[d.i].claudeError = e.message; }); }
    }
  }
  // fallback reader for anything Claude didn't handle
  ok.forEach((d) => {
    const o = out[d.i];
    if (!claudeDown && !o.claudeError) return;
    if (!d.plain || d.plain.trim().length < 15) { o.error = o.claudeError || (claudeDown === 'demo' ? 'photos and scanned PDFs need the Claude reader, which works on the live site' : 'photos and scanned PDFs need the Claude reader (add ANTHROPIC_API_KEY in Vercel)'); return; }
    o.how = 'basic'; o.note = o.claudeError ? `Claude couldn't read it (${o.claudeError}), so the basic reader was used.` : '';
    o.bookings = fromLocal(d, trip);
  });
  return out;
}
