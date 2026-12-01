import { uid } from './dates.js';

// A "bundle" is the portable JSON format used for import/export (and the Perth starter file).
// { format:'travel-trip', version:1, trip:{title,subtitle,start_date,end_date,info,banner_defs,map_center},
//   days:[{idx,title,note,banners,soc}], places:[{id,name,cat,src,lat,lng,addr,note,links,done}],
//   stops:[{day_idx,place_id,title,time,sort,done,soc,note}], todos:[{text,done,sort}] }

export function validateBundle(b) {
  if (!b || b.format !== 'travel-trip') throw new Error('That file is not a trip export from this app.');
  if (!b.trip || !b.trip.start_date || !b.trip.end_date) throw new Error('The trip in that file has no dates.');
  return b;
}

// Turns a bundle into rows for a brand-new trip, giving everything fresh ids.
export function buildRows(bundle, tripId) {
  const idMap = {};
  const places = (bundle.places || []).map((p) => {
    const id = uid();
    idMap[p.id] = id;
    return {
      id, trip_id: tripId, name: p.name || 'Untitled place', cat: p.cat || 'idea', src: p.src || 'yours',
      lat: p.lat ?? null, lng: p.lng ?? null, addr: p.addr || '', note: p.note || '', links: p.links || [], done: !!p.done,
    };
  });
  const stops = (bundle.stops || []).map((s, i) => ({
    id: uid(), trip_id: tripId, day_idx: s.day_idx, place_id: s.place_id ? idMap[s.place_id] || null : null,
    title: s.title || '', time: s.time || '', sort: s.sort ?? i, done: !!s.done, soc: s.soc || [], note: s.note || '',
  })).filter((s) => s.place_id || s.title);
  const days = (bundle.days || []).map((d) => ({
    trip_id: tripId, idx: d.idx, title: d.title || '', note: d.note || '', banners: d.banners || [], soc: d.soc || [],
  }));
  const todos = (bundle.todos || []).map((t, i) => ({ id: uid(), trip_id: tripId, text: t.text, done: !!t.done, sort: t.sort ?? i }));
  return { places, stops, days, todos };
}

export function exportBundle(data) {
  const { trip, places, stops, days, todos } = data;
  return {
    format: 'travel-trip',
    version: 1,
    trip: {
      title: trip.title, subtitle: trip.subtitle, start_date: trip.start_date, end_date: trip.end_date,
      info: trip.info, banner_defs: trip.banner_defs, map_center: trip.map_center,
    },
    days: Object.values(days),
    places: places.map(({ id, name, cat, src, lat, lng, addr, note, links, done }) => ({ id, name, cat, src, lat, lng, addr, note, links, done })),
    stops: stops.map(({ day_idx, place_id, title, time, sort, done, soc, note }) => ({ day_idx, place_id, title, time, sort, done, soc, note })),
    todos: todos.map(({ text, done, sort }) => ({ text, done, sort })),
  };
}
