// Helpers for places and map links.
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
  if (/restaurant|cafe|bar|pub|food|bakery|ice_cream|fast_food|biergarten/.test(t)) return 'food';
  if (/beach|water|bay|coast|marina|swimming/.test(t)) return 'water';
  if (/museum|gallery|theatre|arts|monument|castle|attraction|historic|library|place_of_worship/.test(t)) return 'culture';
  if (/park|nature|forest|wood|peak|garden|reserve|trail|wetland|cliff/.test(t)) return 'nature';
  if (/hotel|hostel|guest|apartment|camp|motel|lodging|tourism.*(hotel|hostel)/.test(t)) return 'stay';
  if (/shop|mall|market|boutique|supermarket|store/.test(t)) return 'shop';
  if (/station|airport|aerodrome|ferry|bus|terminal|railway|aeroway/.test(t)) return 'trip';
  if (/nightclub|club/.test(t)) return 'night';
  return 'idea';
}

export async function searchPlaces(q) {
  const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=0&q=' + encodeURIComponent(q);
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Search failed (' + r.status + ')');
  return (await r.json()).map((x) => ({
    name: (x.name || x.display_name.split(',')[0]).trim(),
    addr: x.display_name,
    lat: parseFloat(x.lat), lng: parseFloat(x.lon),
    cat: guessCat(x),
  }));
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
