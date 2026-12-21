// Vercel serverless function: reads booking confirmations with Claude and returns structured bookings.
// Needs ANTHROPIC_API_KEY in the Vercel project's environment variables.
// Only signed-in users of this app can call it (their Supabase session is checked).

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const MAX_BODY = 4_200_000;

const TOOL = {
  name: 'record_bookings',
  description: 'Record every booking found in the documents.',
  input_schema: {
    type: 'object',
    properties: {
      bookings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            source: { type: 'integer', description: 'Number of the Document this booking came from.' },
            type: { type: 'string', enum: ['flight', 'stay', 'car', 'transport', 'activity', 'food', 'other'], description: 'transport = train, ferry, bus or coach; activity = tour, ticket, event, attraction' },
            title: { type: 'string', description: 'Short name. Flight: "MH003 LHR → KUL". Stay: property name. Car: company + vehicle. Ferry/tour/restaurant: its name.' },
            provider: { type: 'string', description: 'Company: airline, hotel brand, rental company, operator. Empty if same as title.' },
            reference: { type: 'string', description: 'Booking reference / confirmation number / PNR. Empty if none.' },
            start_date: { type: 'string', description: 'YYYY-MM-DD. Departure, check-in, pick-up or start. Empty if unknown.' },
            start_time: { type: 'string', description: 'HH:MM 24-hour local time. Empty if unknown.' },
            end_date: { type: 'string', description: 'YYYY-MM-DD. Arrival, check-out, drop-off or end. Empty if unknown.' },
            end_time: { type: 'string', description: 'HH:MM 24-hour. Empty if unknown.' },
            location: { type: 'string', description: 'Where it happens, written so it can be found on a map: name + full address if given. Flight: departure airport. Car: pick-up location. Empty if unknown.' },
            details: {
              type: 'array',
              description: 'Other useful details someone would need on the day, as short label/value pairs: passengers, seats, terminal, gate, baggage, room type, guests, phone, check-in instructions, what is included, total paid (with currency), cancellation deadline. Do not repeat title, reference, dates, times or location. At most 14.',
              items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] },
            },
          },
          required: ['type', 'title', 'reference', 'start_date', 'start_time', 'end_date', 'end_time', 'location', 'details'],
        },
      },
    },
    required: ['bookings'],
  },
};

async function signedIn(req) {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  const auth = req.headers.authorization || '';
  if (!url || !anon || !auth.startsWith('Bearer ')) return false;
  const r = await fetch(url.replace(/\/+$/, '').replace(/\/rest\/v1$/, '') + '/auth/v1/user', { headers: { apikey: anon, Authorization: auth } });
  return r.ok;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(501).json({ error: 'ANTHROPIC_API_KEY is not set in Vercel' });
  if (!(await signedIn(req))) return res.status(401).json({ error: 'Please sign in again' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  if (JSON.stringify(body).length > MAX_BODY) return res.status(413).json({ error: 'File too large to read. Try a smaller file or paste the text.' });
  // docs: [{ n, name, type?, data?, subject?, text? }]  (n = document number, used to match results back)
  const { docs = [], trip = {} } = body;
  const content = [];
  const texts = [];
  for (const d of docs.slice(0, 8)) {
    if (d.data && d.type === 'application/pdf') { content.push({ type: 'text', text: `Document ${d.n}: ${d.name || 'PDF'}` }); content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: d.data } }); }
    else if (d.data && /^image\/(png|jpeg|gif|webp)$/.test(d.type)) { content.push({ type: 'text', text: `Document ${d.n}: ${d.name || 'image'}` }); content.push({ type: 'image', source: { type: 'base64', media_type: d.type, data: d.data } }); }
    else if (d.text) texts.push(`=== Document ${d.n}: ${d.name || 'text'} ===\n${d.subject ? 'Email subject: ' + d.subject + '\n' : ''}${String(d.text).slice(0, 40000)}`);
  }
  if (!content.length && !texts.length) return res.status(400).json({ error: 'Nothing to read' });
  const textPart = texts.join('\n\n');
  content.push({
    type: 'text',
    text: `These are travel booking confirmations for a trip "${trip.title || ''}" running ${trip.start_date || '?'} to ${trip.end_date || '?'}. `
      + 'Find every separate booking in every Document and say which Document each came from. Each flight leg is its own booking (connecting flights share the reference). '
      + 'Use the trip dates to work out the year when a date has none. Use only what is written; never guess a reference, time or price. '
      + 'If nothing is a booking, return an empty list.'
      + (textPart ? `\n\n---\n${textPart}` : ''),
  });

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: 4000, tools: [TOOL], tool_choice: { type: 'tool', name: 'record_bookings' }, messages: [{ role: 'user', content }] }),
    });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: (j.error && j.error.message) || 'Claude could not read this' });
    const use = (j.content || []).find((c) => c.type === 'tool_use');
    return res.status(200).json({ bookings: (use && use.input && use.input.bookings) || [] });
  } catch (e) {
    return res.status(502).json({ error: e.message || 'Claude could not read this' });
  }
}
