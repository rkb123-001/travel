import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { dayCount, parseDate, uid } from './dates.js';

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
    } catch (e) { setError(e.message); }
  }, [id, user, setData]);

  useEffect(() => { setData(null); reload(); }, [reload, setData]);

  useEffect(() => {
    const off = api.subscribe(id, () => {
      if (Date.now() - lastOwn.current < 1500) return; // our own change echoing back
      clearTimeout(timer.current);
      timer.current = setTimeout(reload, 400);
    });
    return () => { off(); clearTimeout(timer.current); };
  }, [id, reload]);

  const can = !!data && (data.role === 'owner' || data.role === 'editor');
  const fail = useCallback((e) => { setToast('Could not save: ' + e.message); reload(); }, [reload]);
  const run = useCallback((fn) => { lastOwn.current = Date.now(); return Promise.resolve().then(fn).catch(fail); }, [fail]);
  const mut = useCallback((fn) => { if (dataRef.current) setData(fn(dataRef.current)); }, [setData]);

  const dayOf = (d, idx) => d.days[idx] || { trip_id: id, idx, title: '', note: '', banners: [], soc: [] };

  const actions = {
    dismissToast: () => setToast(''),
    reload,

    setTrip(patch) {
      mut((d) => ({ ...d, trip: { ...d.trip, ...patch } }));
      return run(() => api.updateTrip(id, patch));
    },
    // keepDates (default): plans stay on their calendar dates when the start moves; false: plans keep their day numbers.
    setDates(start_date, end_date, keepDates = true) {
      const cur = dataRef.current;
      const n = dayCount({ start_date, end_date });
      const last = Math.max(0, n - 1);
      const shift = keepDates && cur ? Math.round((parseDate(cur.trip.start_date) - parseDate(start_date)) / 864e5) : 0;
      const clamp = (i) => Math.min(last, Math.max(0, i + shift));
      const stopPatches = (cur ? cur.stops : []).map((s) => ({ s, to: clamp(s.day_idx) })).filter((x) => x.to !== x.s.day_idx);
      const oldDays = cur ? cur.days : {};
      const newDays = {};
      Object.values(oldDays).forEach((d) => { const ni = d.idx + shift; if (ni >= 0 && ni <= last) newDays[ni] = { ...d, idx: ni }; });
      const touched = new Set([...Object.keys(oldDays).map(Number), ...Object.keys(newDays).map(Number)]);
      const blank = (idx) => ({ trip_id: id, idx, title: '', note: '', banners: [], soc: [] });
      const finalDays = {};
      touched.forEach((i) => { if (i <= last || newDays[i]) finalDays[i] = newDays[i] || blank(i); });
      const prune = (m) => Object.fromEntries(Object.entries(m).filter(([k, v]) => +k <= last && (v.title || v.note || (v.banners || []).length || (v.soc || []).length)));
      mut((d) => ({ ...d, trip: { ...d.trip, start_date, end_date }, days: prune(finalDays), stops: d.stops.map((st) => { const q = stopPatches.find((x) => x.s.id === st.id); return q ? { ...st, day_idx: q.to } : st; }) }));
      return run(async () => {
        await api.updateTrip(id, { start_date, end_date });
        for (const { s, to } of stopPatches) await api.updateStop(s.id, { day_idx: to });
        for (const i of Object.keys(oldDays).map(Number).filter((k) => k > last && !finalDays[k])) await api.upsertDay(blank(i));
        if (shift !== 0) for (const i of Object.keys(finalDays)) { const r = finalDays[i]; await api.upsertDay({ trip_id: id, idx: +i, title: r.title, note: r.note, banners: r.banners, soc: r.soc }); }
      });
    },

    setDay(idx, patch) {
      let row;
      mut((d) => { row = { ...dayOf(d, idx), ...patch }; return { ...d, days: { ...d.days, [idx]: row } }; });
      return run(() => api.upsertDay({ trip_id: id, idx, title: row.title, note: row.note, banners: row.banners, soc: row.soc }));
    },

    addPlace(p) {
      const row = { id: uid(), trip_id: id, name: 'New place', cat: 'idea', src: 'yours', lat: null, lng: null, addr: '', note: '', links: [], done: false, created_at: new Date().toISOString(), ...p };
      mut((d) => ({ ...d, places: [...d.places, row] }));
      run(() => api.addPlace({ ...row, created_at: undefined }));
      return row.id;
    },
    setPlace(pid, patch) {
      mut((d) => ({ ...d, places: d.places.map((p) => (p.id === pid ? { ...p, ...patch } : p)) }));
      return run(() => api.updatePlace(pid, patch));
    },
    removePlace(pid) {
      mut((d) => ({ ...d, places: d.places.filter((p) => p.id !== pid), stops: d.stops.filter((s) => s.place_id !== pid) }));
      return run(() => api.deletePlace(pid));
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
      return run(() => api.updateStop(sid, patch));
    },
    removeStop(sid) {
      mut((d) => ({ ...d, stops: d.stops.filter((s) => s.id !== sid) }));
      return run(() => api.deleteStop(sid));
    },
    moveStop(sid, day_idx) {
      let sort = 0;
      mut((d) => {
        sort = d.stops.filter((s) => s.day_idx === day_idx && s.id !== sid).reduce((m, s) => Math.max(m, s.sort), -1) + 1;
        return { ...d, stops: d.stops.map((s) => (s.id === sid ? { ...s, day_idx, sort } : s)) };
      });
      return run(() => api.updateStop(sid, { day_idx, sort }));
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
      return run(async () => { for (let k = 0; k < order.length; k++) await api.updateStop(order[k], { sort: k }); });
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
      return run(async () => { for (const c of changed) await api.updateTodo(c.id, { sort: c.sort }); });
    },
    setTodo(tid, patch) {
      mut((d) => ({ ...d, todos: d.todos.map((t) => (t.id === tid ? { ...t, ...patch } : t)) }));
      return run(() => api.updateTodo(tid, patch));
    },
    removeTodo(tid) {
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
