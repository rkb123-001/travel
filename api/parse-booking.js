// Vercel serverless function: reads booking confirmations with Claude and returns structured bookings (JSON schema output).
// Needs ANTHROPIC_API_KEY in the Vercel project's environment variables.
// Only signed-in users of this app can call it (their Supabase session is checked).

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const MAX_BODY = 4_200_000;

// JSON shape Claude must return (structured outputs: output_config.format)
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['bookings'],
  properties: {
    bookings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['source', 'type', 'title', 'provider', 'reference', 'start_date', 'start_time', 'end_date', 'end_time', 'location', 'details'],
        properties: {
          source: { type: 'integer', description: 'Number of the Document this booking came from.' },
          type: { type: 'string', enum: ['flight', 'stay', 'car', 'transport', 'activity', 'food', 'other'], description: 'transport = train, ferry, bus or coach; activity = tour, ticket, attraction, bike/snorkel/equipment hire' },
          title: { type: 'string', description: 'Short, specific name. Flight leg: "QR901 PER → DOH". Ferry/train leg: "Rottnest Express: Fremantle → Rottnest Island". Stay: property name. Car: company + car. Hire/tour/restaurant: what it is, e.g. "Bike & snorkel hire".' },
          provider: { type: 'string', description: 'Company: airline, hotel, operator, rental company. Empty if unknown.' },
          reference: { type: 'string', description: 'The main booking reference / confirmation number / PNR / order number. Not a payment, receipt, transaction or ticket number. Empty if none.' },
          start_date: { type: 'string', description: 'YYYY-MM-DD when it happens: departure, check-in, pick-up, start. Never the date it was booked, paid or printed. Empty if unknown.' },
          start_time: { type: 'string', description: 'HH:MM, 24-hour, local time. Empty if unknown.' },
          end_date: { type: 'string', description: 'YYYY-MM-DD: arrival, check-out, drop-off, finish. Empty if unknown.' },
          end_time: { type: 'string', description: 'HH:MM, 24-hour. Empty if unknown.' },
          location: { type: 'string', description: 'Where it starts, written to be found on a map: place name + full address if given. Flight: departure airport name. Ferry: departure terminal. Empty if unknown.' },
          details: {
            type: 'array',
            description: 'Useful things for the day, short label/value pairs: passengers/guests, seats, terminal, baggage allowance, room or vehicle, items hired, what is included, check-in or boarding instructions, contact phone, total paid with currency, cancellation deadline. Not repeated from the fields above. Max 12.',
            items: { type: 'object', additionalProperties: false, required: ['label', 'value'], properties: { label: { type: 'string' }, value: { type: 'string' } } },
          },
        },
      },
    },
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
    text: `These are travel booking confirmations for a trip "${trip.title || ''}" running ${trip.start_date || '?'} to ${trip.end_date || '?'}.
Find every booking in every Document and say which Document each came from. Rules:
- One entry per flight leg (a connection = two legs, same reference), each with its own departure and arrival date/time.
- A return ferry, train or bus = one entry per direction.
- A stay, car hire, tour, hire or restaurant = one entry.
- Ignore booking/order/payment/receipt dates, declined payments, adverts, upsells and terms.
- Use the trip dates to work out a year that isn't written. Use only what is written; never guess a time, reference or price.
- If a Document has no booking, return nothing for it.`
      + (textPart ? `\n\n${textPart}` : ''),
  });

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: 6000, output_config: { format: { type: 'json_schema', schema: SCHEMA } }, messages: [{ role: 'user', content }] }),
    });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: (j.error && j.error.message) || 'Claude could not read this' });
    if (j.stop_reason !== 'end_turn') return res.status(502).json({ error: j.stop_reason === 'max_tokens' ? 'Too many bookings in one go. Try fewer files at once.' : 'Claude did not finish reading this' });
    const txt = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    let out; try { out = JSON.parse(txt); } catch { return res.status(502).json({ error: 'Claude returned something unreadable' }); }
    return res.status(200).json({ bookings: out.bookings || [] });
  } catch (e) {
    return res.status(502).json({ error: e.message || 'Claude could not read this' });
  }
}
