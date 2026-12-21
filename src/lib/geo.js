// Helpers for places and map links.
import { GOOGLE_KEY, loadGoogle } from './google.js';
export function parseLL(s) {
  s = String(s || '').trim();
  let m = s.match(/!3d(-?\d+\.?\d*)!4d(-?\d+\.?\d*)/);
  if (!m) m = s.match(/@(-?\d+\.?\d*),(-?\d+\.?\d*)/);
  if (!m) m = s.match(/[?&](?:q|ll|query|destination)=(-?\d+\.?\d*)(?:,|%2C)\s*(-?\d+\.?\d*)/);
  if (!m) m = s.match(/^\s*(-?\d+\.?\d*)\s*[, ]\s*(-?\d+\.?\d*)\s*$/);
  if (!m) return null;
  const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export function guessCat(r) {
  const t = `${r.category || r.class || ''} ${r.type || ''}`.toLowerCase();
  if (/restaurant|cafe|bar|pub|food|bakery|ice_cream|fast_food|biergarten|catering|commercial.*(food|restaurant)/.test(t)) return 'food';
  if (/beach|water|bay|coast|marina|swimming/.test(t)) return 'water';
  if (/museum|gallery|theatre|art_gallery|tourist_attraction|arts|monument|castle|attraction|historic|library|place_of_worship/.test(t)) return 'culture';
  if (/park|national_park|nature|forest|wood|peak|garden|reserve|trail|wetland|cliff/.test(t)) return 'nature';
  if (/hotel|hostel|guest|apartment|camp|motel|lodging|tourism.*(hotel|hostel)/.test(t)) return 'stay';
  if (/shop|mall|market|boutique|supermarket|store/.test(t)) return 'shop';
  if (/station|airport|aerodrome|ferry|bus|terminal|railway|aeroway/.test(t)) return 'trip';
  if (/nightclub|club/.test(t)) return 'night';
  return 'idea';
}

// Place search. Uses Geoapify if VITE_GEOAPIFY_KEY is set (free key, better coverage),
// otherwise Photon (free, no key, typo-tolerant, built for search-as-you-type). Both are OpenStreetMap based.
const GEO_KEY = (import.meta.env && import.meta.env.VITE_GEOAPIFY_KEY) || '';

const addrOf = (p) => [p.name, p.housenumber && p.street ? p.housenumber + ' ' + p.street : p.street, p.suburb || p.district, p.city || p.town || p.village, p.state, p.country]
  .filter((x, i, a) => x && a.indexOf(x) === i).join(', ');

export function parseResults(json, provider) {
  return (json.features || []).map((f) => {
    const p = f.properties || {};
    const c = f.geometry && f.geometry.coordinates;
    if (!c) return null;
    const lat = provider === 'geoapify' ? p.lat : c[1];
    const lng = provider === 'geoapify' ? p.lon : c[0];
    if (lat == null || lng == null) return null;
    const first = p.name || (p.formatted || '').split(',')[0] || p.street || 'Place';
    return {
      name: String(first).trim(),
      addr: provider === 'geoapify' ? (p.formatted || addrOf(p)) : addrOf(p),
      lat, lng,
      cat: guessCat(provider === 'geoapify'
        ? { category: (p.category || '').split('.')[0], type: (p.category || '') }
        : { category: p.osm_key, type: p.osm_value }),
    };
  }).filter(Boolean);
}

export async function searchPlaces(q, bias) {
  let url, provider;
  if (GEO_KEY) {
    provider = 'geoapify';
    url = 'https://api.geoapify.com/v1/geocode/autocomplete?limit=7&text=' + encodeURIComponent(q) + (bias ? `&bias=proximity:${bias.lng},${bias.lat}` : '') + '&apiKey=' + GEO_KEY;
  } else {
    provider = 'photon';
    url = 'https://photon.komoot.io/api/?limit=7&q=' + encodeURIComponent(q) + (bias ? `&lat=${bias.lat}&lon=${bias.lng}` : '');
  }
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Search failed (' + r.status + ')');
  return parseResults(await r.json(), provider);
}

export const gmapsUrl = (p) => (p.lat != null
  ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`
  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name + ' ' + (p.addr || ''))}`);

// Short "where": the first couple of parts of an address.
export const shortAddr = (a) => String(a || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 3).join(', ');

export const stopName = (s, places) => {
  if (s.title) return s.title;
  const p = places.find((x) => x.id === s.place_id);
  return p ? p.name : '(removed place)';
};

// Find one place for a booking's location text. Google Places if a key is set, otherwise OpenStreetMap search.
export async function geocode(query, bias) {
  const q = String(query || '').trim();
  if (!q) return null;
  if (GOOGLE_KEY) {
    try {
      const g = await loadGoogle();
      const { Place } = await g.maps.importLibrary('places');
      const req = { textQuery: q, fields: ['displayName', 'location', 'formattedAddress', 'types'], maxResultCount: 1 };
      if (bias) req.locationBias = { lat: bias.lat, lng: bias.lng };
      const { places } = await Place.searchByText(req);
      const p = places && places[0];
      if (p && p.location) return { name: p.displayName || q, addr: p.formattedAddress || '', lat: +p.location.lat().toFixed(6), lng: +p.location.lng().toFixed(6), cat: guessCat({ type: (p.types || []).join(' ') }) };
    } catch (e) { /* fall through to OpenStreetMap */ }
  }
  try {
    const r = await searchPlaces(q, bias);
    if (r[0]) return r[0];
    const short = q.split(',').slice(1).join(',').trim(); // try without the business name
    if (short) { const r2 = await searchPlaces(short, bias); if (r2[0]) return { ...r2[0], name: q.split(',')[0].trim() }; }
  } catch (e) { /* not found */ }
  return null;
}
