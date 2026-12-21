import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { dayCount, dayRange, parseDate, uid } from './dates.js';
import { calendarItems, stopTitle } from './bookings.js';
import * as offline from './offline.js';

// Loads one trip and exposes optimistic actions. Every change updates the screen immediately,
// is saved in the background, and the trip is reloaded if a save fails or a collaborator changes something.
export function useTrip(id, user) {
  const [data, setDataState] = useState(null);
  const dataRef = useRef(null);
  const setData = useCallback((v) => { dataRef.current = v; setDataState(v); }, []);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const lastOwn = useRef(0);
  const timer = useRef(null);

  const reload = useCallback(async () => {
    try {
      const d = await api.loadTrip(id, user);
      if (!d) { setError('This trip was not found, or you do not have access to it.'); setData(null); return; }
      setError('');
      setData(d);
      offline.save('trip-' + id, d);
    } catch (e) {
      // no signal: show the copy saved on this device (read-only)
      const saved = offline.isNetErr(e) && offline.load('trip-' + id);
      if (saved) { setError(''); setData({ ...saved.data, offline: saved.at }); } else setError(e.message);
    }
  }, [id, user, setData]);

  // full reset only when a different trip (or person) is opened; otherwise refresh quietly in place
  const loadedFor = useRef('');
  useEffect(() => {
    const k = id + '|' + (user && user.id);
    if (loadedFor.current !== k) { loadedFor.current = k; setData(null); }
    reload();
  }, [id, user && user.id]); // eslint-disable-line

  // Saves go out one at a time, in order. Quick repeat edits to the same thing are merged into one request.
  const chain = useRef(Promise.resolve());
  const busy = useRef(0);
  const pend = useRef(new Map());   // key -> { fn, patch }
  const flushT = useRef(null);

  useEffect(() => {
    const off = api.subscribe(id, () => {
      // ignore our own saves echoing back (while saving, and for a moment after)
      if (busy.current > 0 || pend.current.size || Date.now() - lastOwn.current < 2000) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(reload, 800);
    });
    return () => { off(); clearTimeout(timer.current); };
  }, [id, reload]);

  const can = !!data && !data.offline && (data.role === 'owner' || data.role === 'editor');
  // back online: refresh
  useEffect(() => { const h = () => reload(); window.addEventListener('online', h); return () => window.removeEventListener('online', h); }, [reload]);
  // keep attached tickets on this device so they open without signal (each file is fetched once)
  useEffect(() => {
    if (!data || data.offline || !('caches' in window)) return undefined;
    let stop = false;
    (async () => {
      for (const b of data.bookings || []) for (const f of b.files || []) {
        if (stop) return;
        try { if (!(await offline.hasFile(f.path))) await offline.keepFile(f.path, await api.fileUrl(f.path)); } catch (e) { /* try again next time */ }
      }
    })();
    return () => { stop = true; };
  }, [data && (data.bookings || []).map((b) => (b.files || []).map((f) => f.path).join()).join()]); // eslint-disable-line
  const fail = useCallback((e) => { setToast('Could not save: ' + e.message); reload(); }, [reload]);
  const run = useCallback((fn) => {
    busy.current++; lastOwn.current = Date.now();
    chain.current = chain.current.then(fn).catch(fail).finally(() => { busy.current--; lastOwn.current = Date.now(); });
    return chain.current;
  }, [fail]);
  const flush = useCallback(() => {
    clearTimeout(flushT.current);
    const jobs = [...pend.current.values()];
    pend.current.clear();
    if (jobs.length) run(async () => { for (const j of jobs) await j.fn(j.patch); });
  }, [run]);
  const later = (key, fn, patch = {}) => {
    const p = pend.current.get(key);
    pend.current.set(key, { fn, patch: { ...(p ? p.patch : {}), ...patch } });
    lastOwn.current = Date.now();
    clearTimeout(flushT.current);
    flushT.current = setTimeout(flush, 700);
  };
  const drop = (key) => pend.current.delete(key);
  useEffect(() => {
    const h = () => flush();
    window.addEventListener('pagehide', h);
    document.addEventListener('visibilitychange', h);
    return () => { window.removeEventListener('pagehide', h); document.removeEventListener('visibilitychange', h); flush(); };
  }, [flush]);
  // full stop rows for bulk saves (every row must have the same columns)
  const STOP_COLS = ['id', 'trip_id', 'day_idx', 'place_id', 'title', 'time', 'sort', 'done', 'soc', 'note'];
  const fullStop = (s) => {
    const o = {}; STOP_COLS.forEach((k) => { o[k] = s[k] === undefined ? (k === 'soc' ? [] : k === 'done' ? false : k === 'place_id' ? null : k === 'sort' || k === 'day_idx' ? 0 : '') : s[k]; });
    if (dataRef.current && dataRef.current.bookingsReady) { o.booking_id = s.booking_id || null; o.booking_role = s.booking_role || ''; }
    return o;
  };
  const mut = useCallback((fn) => { if (dataRef.current) setData(fn(dataRef.current)); }, [setData]);

  const dayOf = (d, idx) => d.days[idx] || { trip_id: id, idx, title: '', note: '', banners: [], soc: [] };

  // calendar rows for a booking (only dates inside the trip)
  const bookingStops = (cur, b, items) => {
    const [lo, hi] = dayRange(cur.trip);
    const next = {};
    return items.map((w) => {
      const di = Math.round((parseDate(w.date) - parseDate(cur.trip.start_date)) / 864e5);
      if (!(di >= lo && di <= hi)) return null;
      if (next[di] == null) next[di] = cur.stops.filter((s) => s.day_idx === di).reduce((m, s) => Math.max(m, s.sort), -1) + 1;
      return { id: uid(), trip_id: id, day_idx: di, place_id: b.place_id || null, title: stopTitle(b, w.role), time: w.time || '', sort: next[di]++, done: false, soc: [], note: '', booking_id: b.id, booking_role: w.role };
    }).filter(Boolean);
  };
  const safeName = (n) => String(n || 'file').replace(/[^\w.\- ]+/g, '_').slice(-80);
  const upload = async (bid, files) => {
    const metas = [];
    for (const f of files) {
      const path = `${id}/${bid}/${Date.now().toString(36)}-${safeName(f.name)}`;
      await api.uploadFile(path, f);
      metas.push({ path, name: f.name || 'file', size: f.size || 0, type: f.type || '' });
    }
    return metas;
  };
  // upload files and record them on the booking
  const attach = async (bid, files) => {
    const metas = await upload(bid, files);
    const b = (dataRef.current.bookings || []).find((x) => x.id === bid);
    const next = [...((b && b.files) || []), ...metas];
    mut((d) => ({ ...d, bookings: d.bookings.map((x) => (x.id === bid ? { ...x, files: next } : x)) }));
    await api.updateBooking(bid, { files: next });
  };

  const actions = {
    dismissToast: () => setToast(''),
    reload,

    setTrip(patch) {
      mut((d) => ({ ...d, trip: { ...d.trip, ...patch } }));
      later('trip', (p) => api.updateTrip(id, p), patch);
    },
    // keepDates (default): plans stay on their calendar dates when the start moves; false: plans keep their day numbers.
    setDates(start_date, end_date, keepDates = true) {
      const cur = dataRef.current;
      const n = dayCount({ start_date, end_date });
      const [first, last] = dayRange({ ...(cur ? cur.trip : {}), start_date, end_date }); // includes the before/after days
      const shift = keepDates && cur ? Math.round((parseDate(cur.trip.start_date) - parseDate(start_date)) / 864e5) : 0;
      const clamp = (i) => Math.min(last, Math.max(first, i + shift));
      const stopPatches = (cur ? cur.stops : []).map((s) => ({ s, to: clamp(s.day_idx) })).filter((x) => x.to !== x.s.day_idx);
      const oldDays = cur ? cur.days : {};
      const newDays = {};
      Object.values(oldDays).forEach((d) => { const ni = d.idx + shift; if (ni >= first && ni <= last) newDays[ni] = { ...d, idx: ni }; });
      const touched = new Set([...Object.keys(oldDays).map(Number), ...Object.keys(newDays).map(Number)]);
      const blank = (idx) => ({ trip_id: id, idx, title: '', note: '', banners: [], soc: [] });
      const finalDays = {};
      touched.forEach((i) => { if ((i >= first && i <= last) || newDays[i]) finalDays[i] = newDays[i] || blank(i); });
      const prune = (m) => Object.fromEntries(Object.entries(m).filter(([k, v]) => +k >= first && +k <= last && (v.title || v.note || (v.banners || []).length || (v.soc || []).length)));
      mut((d) => ({ ...d, trip: { ...d.trip, start_date, end_date }, days: prune(finalDays), stops: d.stops.map((st) => { const q = stopPatches.find((x) => x.s.id === st.id); return q ? { ...st, day_idx: q.to } : st; }) }));
      return run(async () => {
        await api.updateTrip(id, { start_date, end_date });
        await api.saveStops(stopPatches.map(({ s, to }) => fullStop({ ...s, day_idx: to })));
        const dayRows = Object.keys(oldDays).map(Number).filter((k) => (k > last || k < first) && !finalDays[k]).map(blank);
        if (shift !== 0) Object.keys(finalDays).forEach((i) => { const r = finalDays[i]; dayRows.push({ trip_id: id, idx: +i, title: r.title, note: r.note, banners: r.banners, soc: r.soc }); });
        await api.upsertDays(dayRows);
      });
    },

    setDay(idx, patch) {
      let row;
      mut((d) => { row = { ...dayOf(d, idx), ...patch }; return { ...d, days: { ...d.days, [idx]: row } }; });
      later('day:' + idx, () => { const r = dayOf(dataRef.current, idx); return api.upsertDay({ trip_id: id, idx, title: r.title, note: r.note, banners: r.banners, soc: r.soc }); });
    },

    addPlace(p) {
      const row = { id: uid(), trip_id: id, name: 'New place', cat: 'idea', src: 'yours', lat: null, lng: null, addr: '', note: '', links: [], done: false, created_at: new Date().toISOString(), ...p };
      mut((d) => ({ ...d, places: [...d.places, row] }));
      run(() => api.addPlace({ ...row, created_at: undefined }));
      return row.id;
    },
    setPlace(pid, patch) {
      mut((d) => ({ ...d, places: d.places.map((p) => (p.id === pid ? { ...p, ...patch } : p)) }));
      later('place:' + pid, (p) => api.updatePlace(pid, p), patch);
    },
    removePlace(pid) {
      drop('place:' + pid);
      // calendar items that belong to a booking stay; they just lose the map link
      const keep = dataRef.current.stops.filter((s) => s.place_id === pid && s.booking_id).map((s) => s.id);
      const bks = (dataRef.current.bookings || []).filter((b) => b.place_id === pid).map((b) => b.id);
      mut((d) => ({
        ...d, places: d.places.filter((p) => p.id !== pid),
        stops: d.stops.filter((s) => s.place_id !== pid || keep.includes(s.id)).map((s) => (keep.includes(s.id) ? { ...s, place_id: null } : s)),
        bookings: (d.bookings || []).map((b) => (bks.includes(b.id) ? { ...b, place_id: null } : b)),
      }));
      return run(async () => {
        // bookings lose the link automatically when the place is deleted (on delete set null)
        await api.updateStops(keep, { place_id: null });
        await api.deletePlace(pid);
      });
    },

    addStop(day_idx, fields) {
      let row;
      mut((d) => {
        const sort = d.stops.filter((s) => s.day_idx === day_idx).reduce((m, s) => Math.max(m, s.sort), -1) + 1;
        row = { id: uid(), trip_id: id, day_idx, place_id: null, title: '', time: '', sort, done: false, soc: [], note: '', ...fields };
        return { ...d, stops: [...d.stops, row] };
      });
      run(() => api.addStop(row));
      return row.id;
    },
    setStop(sid, patch) {
      mut((d) => ({ ...d, stops: d.stops.map((s) => (s.id === sid ? { ...s, ...patch } : s)) }));
      later('stop:' + sid, (p) => api.updateStop(sid, p), patch);
    },
    removeStop(sid) {
      drop('stop:' + sid);
      mut((d) => ({ ...d, stops: d.stops.filter((s) => s.id !== sid) }));
      return run(() => api.deleteStop(sid));
    },
    moveStop(sid, day_idx) {
      let sort = 0;
      mut((d) => {
        sort = d.stops.filter((s) => s.day_idx === day_idx && s.id !== sid).reduce((m, s) => Math.max(m, s.sort), -1) + 1;
        return { ...d, stops: d.stops.map((s) => (s.id === sid ? { ...s, day_idx, sort } : s)) };
      });
      later('stop:' + sid, (p) => api.updateStop(sid, p), { day_idx, sort });
    },
    shiftStop(sid, dir) {
      const cur = dataRef.current && dataRef.current.stops.find((s) => s.id === sid);
      if (!cur) return;
      const list = dataRef.current.stops.filter((s) => s.day_idx === cur.day_idx).sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));
      const i = list.findIndex((s) => s.id === sid), j = i + dir;
      if (j < 0 || j >= list.length) return;
      const order = list.map((s) => s.id);
      [order[i], order[j]] = [order[j], order[i]];
      mut((d) => ({ ...d, stops: d.stops.map((s) => (order.includes(s.id) && s.day_idx === cur.day_idx ? { ...s, sort: order.indexOf(s.id) } : s)) }));
      const changed = order.filter((sid2, k) => (list.find((x) => x.id === sid2) || {}).sort !== k);
      changed.forEach((sid2) => later('stop:' + sid2, (p) => api.updateStop(sid2, p), { sort: order.indexOf(sid2) }));
    },

    // ---------------------------------------------------------------- bookings
    // fields: booking columns; opts.calendar adds linked calendar items; opts.files are File objects to attach.
    addBooking(fields, opts = {}) {
      const cur = dataRef.current; if (!cur) return null;
      const b = {
        id: uid(), trip_id: id, type: 'other', title: '', provider: '', reference: '', start_date: null, start_time: '', end_date: null, end_time: '',
        location: '', place_id: null, details: [], files: [], note: '', created_at: new Date().toISOString(), ...fields,
      };
      b.start_date = b.start_date || null; b.end_date = b.end_date || null;
      const stops = opts.calendar ? bookingStops(cur, b, calendarItems(b)) : [];
      mut((d) => ({ ...d, bookings: [...(d.bookings || []), b], stops: [...d.stops, ...stops] }));
      run(async () => {
        const metas = opts.files && opts.files.length ? await upload(b.id, opts.files) : [];
        if (metas.length) mut((d) => ({ ...d, bookings: d.bookings.map((x) => (x.id === b.id ? { ...x, files: metas } : x)) }));
        await api.addBooking({ ...b, files: metas });
        await api.addStops(stops.map(fullStop));
      });
      return b.id;
    },
    setBooking(bid, patch) {
      const cur = dataRef.current; if (!cur) return;
      const old = (cur.bookings || []).find((x) => x.id === bid); if (!old) return;
      const nb = { ...old, ...patch };
      if ('start_date' in patch) nb.start_date = nb.start_date || null;
      if ('end_date' in patch) nb.end_date = nb.end_date || null;
      // keep linked calendar items in step
      const linked = cur.stops.filter((s) => s.booking_id === bid);
      const want = linked.length ? calendarItems(nb) : [];
      const [lo, hi] = dayRange(cur.trip);
      const dayOfDate = (date) => Math.round((parseDate(date) - parseDate(cur.trip.start_date)) / 864e5);
      const ups = []; const adds = []; const dels = [];
      linked.forEach((s) => {
        const w = want.find((x) => x.role === s.booking_role);
        if (!w) { dels.push(s.id); return; }
        const p = {};
        const di = dayOfDate(w.date);
        if (di >= lo && di <= hi && di !== s.day_idx) p.day_idx = di;
        if ((w.time || '') !== (s.time || '')) p.time = w.time || '';
        if (s.title === stopTitle(old, s.booking_role) && stopTitle(nb, s.booking_role) !== s.title) p.title = stopTitle(nb, s.booking_role);
        if ('place_id' in patch && s.place_id !== nb.place_id) p.place_id = nb.place_id;
        if (Object.keys(p).length) ups.push({ id: s.id, p });
      });
      if (linked.length) adds.push(...bookingStops(cur, nb, want.filter((w) => !linked.some((s) => s.booking_role === w.role))));
      mut((d) => ({
        ...d,
        bookings: d.bookings.map((x) => (x.id === bid ? nb : x)),
        stops: [...d.stops.filter((s) => !dels.includes(s.id)).map((s) => { const u = ups.find((x) => x.id === s.id); return u ? { ...s, ...u.p } : s; }), ...adds],
      }));
      ups.forEach((u) => drop('stop:' + u.id));
      return run(async () => {
        const dbPatch = { ...patch };
        if ('start_date' in dbPatch) dbPatch.start_date = dbPatch.start_date || null;
        if ('end_date' in dbPatch) dbPatch.end_date = dbPatch.end_date || null;
        await api.updateBooking(bid, dbPatch);
        if (ups.length) await api.saveStops(ups.map((u) => fullStop(dataRef.current.stops.find((x) => x.id === u.id) || {})).filter((r) => r.id));
        await api.deleteStops(dels);
        await api.addStops(adds.map(fullStop));
      });
    },
    addBookingToCalendar(bid) {
      const cur = dataRef.current; const b = cur && (cur.bookings || []).find((x) => x.id === bid); if (!b) return 0;
      const stops = bookingStops(cur, b, calendarItems(b).filter((w) => !cur.stops.some((s) => s.booking_id === bid && s.booking_role === w.role)));
      if (!stops.length) return 0;
      mut((d) => ({ ...d, stops: [...d.stops, ...stops] }));
      run(() => api.addStops(stops.map(fullStop)));
      return stops.length;
    },
    removeBooking(bid) {
      const cur = dataRef.current; const b = cur && (cur.bookings || []).find((x) => x.id === bid); if (!b) return;
      cur.stops.filter((s) => s.booking_id === bid).forEach((s) => drop('stop:' + s.id));
      mut((d) => ({ ...d, bookings: d.bookings.filter((x) => x.id !== bid), stops: d.stops.filter((s) => s.booking_id !== bid) }));
      return run(async () => {
        await api.deleteBooking(bid); // its calendar items are deleted with it (on delete cascade)
        await api.removeFiles((b.files || []).map((f) => f.path));
      });
    },
    addBookingFiles(bid, files) { return run(() => attach(bid, files)); },
    removeBookingFile(bid, path) {
      const b = (dataRef.current.bookings || []).find((x) => x.id === bid); if (!b) return;
      const next = (b.files || []).filter((f) => f.path !== path);
      mut((d) => ({ ...d, bookings: d.bookings.map((x) => (x.id === bid ? { ...x, files: next } : x)) }));
      return run(async () => { await api.updateBooking(bid, { files: next }); await api.removeFiles([path]); });
    },
    fileUrl: async (path) => (await offline.cachedFile(path)) || api.fileUrl(path),
    async calendarFeed(mode) { // 'create' | 'reset' | 'off'
      if (mode === 'off') { await api.clearCalendarFeed(id); mut((d) => ({ ...d, trip: { ...d.trip, feed_token: null } })); return null; }
      const tok = await api.setCalendarFeed(id, mode === 'reset');
      mut((d) => ({ ...d, trip: { ...d.trip, feed_token: tok } }));
      lastOwn.current = Date.now();
      return tok;
    },

    addTodo(text) {
      let row;
      mut((d) => { row = { id: uid(), trip_id: id, text, done: false, sort: d.todos.reduce((m, t) => Math.max(m, t.sort), -1) + 1 }; return { ...d, todos: [...d.todos, row] }; });
      return run(() => api.addTodo(row));
    },
    reorderTodo(tid, targetId) {
      const cur = dataRef.current; if (!cur || tid === targetId) return;
      const list = [...cur.todos].sort((a, b) => (a.sort - b.sort) || String(a.id).localeCompare(String(b.id)));
      const from = list.findIndex((t) => t.id === tid), to = list.findIndex((t) => t.id === targetId);
      if (from < 0 || to < 0) return;
      const [it] = list.splice(from, 1); list.splice(to, 0, it);
      const changed = list.map((t, i) => ({ id: t.id, sort: i })).filter((x) => cur.todos.find((t) => t.id === x.id).sort !== x.sort);
      mut((d) => ({ ...d, todos: d.todos.map((t) => { const c = changed.find((x) => x.id === t.id); return c ? { ...t, sort: c.sort } : t; }) }));
      return run(() => api.saveTodos(dataRef.current.todos.filter((t) => changed.some((c) => c.id === t.id)).map((t) => ({ id: t.id, trip_id: t.trip_id, text: t.text, done: t.done, sort: t.sort }))));
    },
    setTodo(tid, patch) {
      mut((d) => ({ ...d, todos: d.todos.map((t) => (t.id === tid ? { ...t, ...patch } : t)) }));
      later('todo:' + tid, (p) => api.updateTodo(tid, p), patch);
    },
    removeTodo(tid) {
      drop('todo:' + tid);
      mut((d) => ({ ...d, todos: d.todos.filter((t) => t.id !== tid) }));
      return run(() => api.deleteTodo(tid));
    },

    // banners: trip-level definitions, assigned to days
    addBannerDef(n, c) {
      const def = { id: 'b' + uid().slice(0, 8), n, c };
      const defs = [...((dataRef.current && dataRef.current.trip.banner_defs) || []), def];
      actions.setTrip({ banner_defs: defs });
      return def.id;
    },
    removeBannerDef(bid) {
      const defs = ((dataRef.current && dataRef.current.trip.banner_defs) || []).filter((b) => b.id !== bid);
      actions.setTrip({ banner_defs: defs });
      Object.values((dataRef.current && dataRef.current.days) || {}).filter((d) => (d.banners || []).includes(bid)).forEach((d) => actions.setDay(d.idx, { banners: d.banners.filter((x) => x !== bid) }));
    },
    // fromDay null = from the tray (adds only); toDay null = drop on tray (removes only)
    moveBanner(bid, fromDay, toDay) {
      if (fromDay != null && toDay != null && fromDay === toDay) return;
      if (fromDay != null) { const fd = (dataRef.current.days[fromDay] || { banners: [] }); actions.setDay(fromDay, { banners: (fd.banners || []).filter((x) => x !== bid) }); }
      if (toDay != null) { const td = (dataRef.current.days[toDay] || { banners: [] }); if (!(td.banners || []).includes(bid)) actions.setDay(toDay, { banners: [...(td.banners || []), bid] }); }
    },

    addSocToDay(idx, key) {
      const dd = dataRef.current.days[idx] || { soc: [] };
      if (!(dd.soc || []).includes(key)) actions.setDay(idx, { soc: [...(dd.soc || []), key] });
    },
    addSocToStop(sid, key) {
      const s = dataRef.current.stops.find((x) => x.id === sid);
      if (s && !(s.soc || []).includes(key)) actions.setStop(sid, { soc: [...(s.soc || []), key] });
    },

    addMember: (email, role) => run(async () => { await api.addMember(id, email, role); await reload(); }),
    setMemberRole: (email, role) => run(async () => { await api.updateMember(id, email, role); await reload(); }),
    removeMember: (email) => run(async () => { await api.removeMember(id, email); await reload(); }),
  };

  return { data, error, toast, can, actions };
}
