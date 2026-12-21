// Live calendar feed: /api/calendar?t=<secret>  (subscribe with webcal://…)
// Calendar apps check it every so often; responses are cached at the edge for 15 minutes so it costs almost nothing.
import { tripICS } from '../src/lib/ics.js';

export default async function handler(req, res) {
  const tok = String((req.query && req.query.t) || '').replace(/\.ics$/i, '');
  if (!/^[a-f0-9]{40,80}$/.test(tok)) return res.status(404).send('Not found');
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) return res.status(500).send('Not configured');
  const r = await fetch(`${url}/rest/v1/rpc/calendar_feed`, {
    method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${anon}`, 'content-type': 'application/json' }, body: JSON.stringify({ tok }),
  });
  if (!r.ok) return res.status(502).send('Could not load the calendar');
  const d = await r.json();
  if (!d || !d.trip) return res.status(404).send('This calendar link has been turned off');
  const ics = tripICS({ trip: d.trip, bookings: d.bookings || [], stops: d.stops || [], places: d.places || [] }, { bookings: true, plans: true }, true);
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="trip.ics"');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600');
  return res.status(200).send(ics);
}
