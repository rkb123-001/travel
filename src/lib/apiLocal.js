import { buildRows } from './importer.js';
import { uid } from './dates.js';

// Demo mode: everything is kept in this browser's localStorage. Used when no Supabase keys are set,
// so the app can be tried (and tested) without a backend. Nothing here is shared with anyone.
const KEY = 'travel-demo-v1';
const USER = { id: 'demo-user', email: 'demo@example.com' };
const empty = () => ({ trips: [], members: [], days: [], places: [], stops: [], todos: [] });
let db;
function load() {
  if (db) return db;
  try { db = Object.assign(empty(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { db = empty(); }
  return db;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* ignore */ }
}
const patchRow = (rows, test, patch) => { const r = rows.find(test); if (r) Object.assign(r, patch); };

export const localApi = {
  async getUser() { return USER; },
  onAuth() { return () => {}; },
  async signIn() {},
  async signInPassword() {},
  async signUp() { return { needsConfirm: false }; },
  async resetPassword() {},
  async updatePassword() {},
  async signOut() {},

  async listTrips() {
    return load().trips.map((t) => ({ ...t, role: 'owner' })).sort((a, b) => b.start_date.localeCompare(a.start_date));
  },
  async createTrip(row) {
    const t = { id: uid(), owner_id: USER.id, owner_email: USER.email, subtitle: '', map_center: null, info: [], banner_defs: [], created_at: new Date().toISOString(), ...row };
    load().trips.push(t); save();
    return t;
  },
  async updateTrip(id, patch) { patchRow(load().trips, (t) => t.id === id, patch); save(); },
  async deleteTrip(id) {
    const d = load();
    d.trips = d.trips.filter((t) => t.id !== id);
    ['members', 'days', 'places', 'stops', 'todos'].forEach((k) => { d[k] = d[k].filter((r) => r.trip_id !== id); });
    save();
  },
  async loadTrip(id) {
    const d = load();
    const trip = d.trips.find((t) => t.id === id);
    if (!trip) return null;
    const mine = (rows) => rows.filter((r) => r.trip_id === id).map((r) => ({ ...r }));
    return {
      trip: { ...trip }, role: 'owner', members: mine(d.members),
      days: Object.fromEntries(mine(d.days).map((x) => [x.idx, x])),
      places: mine(d.places), stops: mine(d.stops).sort((a, b) => a.sort - b.sort), todos: mine(d.todos).sort((a, b) => a.sort - b.sort),
    };
  },

  async upsertDay(row) {
    const d = load();
    const ex = d.days.find((x) => x.trip_id === row.trip_id && x.idx === row.idx);
    if (ex) Object.assign(ex, row); else d.days.push({ title: '', note: '', banners: [], soc: [], ...row });
    save();
  },
  async addPlace(row) { load().places.push({ ...row }); save(); },
  async updatePlace(id, patch) { patchRow(load().places, (r) => r.id === id, patch); save(); },
  async deletePlace(id) { const d = load(); d.places = d.places.filter((r) => r.id !== id); d.stops = d.stops.filter((r) => r.place_id !== id); save(); },
  async addStop(row) { load().stops.push({ ...row }); save(); },
  async updateStop(id, patch) { patchRow(load().stops, (r) => r.id === id, patch); save(); },
  async deleteStop(id) { const d = load(); d.stops = d.stops.filter((r) => r.id !== id); save(); },
  async addTodo(row) { load().todos.push({ ...row }); save(); },
  async updateTodo(id, patch) { patchRow(load().todos, (r) => r.id === id, patch); save(); },
  async deleteTodo(id) { const d = load(); d.todos = d.todos.filter((r) => r.id !== id); save(); },

  async addMember(trip_id, email, role) { load().members.push({ trip_id, email: email.trim().toLowerCase(), role }); save(); },
  async updateMember(trip_id, email, role) { patchRow(load().members, (m) => m.trip_id === trip_id && m.email === email, { role }); save(); },
  async removeMember(trip_id, email) { const d = load(); d.members = d.members.filter((m) => !(m.trip_id === trip_id && m.email === email)); save(); },

  async importBundle(bundle) {
    const t = bundle.trip;
    const created = await localApi.createTrip({ title: t.title || 'Imported trip', subtitle: t.subtitle || '', start_date: t.start_date, end_date: t.end_date, info: t.info || [], banner_defs: t.banner_defs || [], map_center: t.map_center || null });
    const rows = buildRows(bundle, created.id);
    const d = load();
    d.places.push(...rows.places); d.days.push(...rows.days); d.stops.push(...rows.stops); d.todos.push(...rows.todos);
    save();
    return created;
  },

  presence(tripId, user, cb) { cb([String(user.email).toLowerCase()]); return () => {}; },
  subscribe() { return () => {}; },
};
