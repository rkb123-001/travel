import { createClient } from '@supabase/supabase-js';
import { buildRows } from './importer.js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const sb = url && key ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }) : null;

const ok = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

export const supabaseApi = {
  async getUser() {
    const { data } = await sb.auth.getSession();
    const u = data.session && data.session.user;
    return u ? { id: u.id, email: (u.email || '').toLowerCase() } : null;
  },
  onAuth(cb) {
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      const u = session && session.user;
      cb(u ? { id: u.id, email: (u.email || '').toLowerCase() } : null, event);
    });
    return () => data.subscription.unsubscribe();
  },
  async signIn(email) {
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
    if (error) throw new Error(error.message);
  },
  // Email + password. Sign-up still sends one confirmation email (so nobody can claim someone else's address).
  async signInPassword(email, password) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
  },
  async signUp(email, password) {
    const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } });
    if (error) throw new Error(error.message);
    return { needsConfirm: !data.session };
  },
  async resetPassword(email) {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    if (error) throw new Error(error.message);
  },
  async updatePassword(password) {
    const { error } = await sb.auth.updateUser({ password });
    if (error) throw new Error(error.message);
  },
  async signOut() {
    await sb.auth.signOut();
  },

  async listTrips(user) {
    const trips = ok(await sb.from('trips').select('*').order('start_date', { ascending: false }));
    const mem = ok(await sb.from('trip_members').select('trip_id, role').eq('email', user.email));
    const roleOf = Object.fromEntries(mem.map((m) => [m.trip_id, m.role]));
    return trips.map((t) => ({ ...t, role: t.owner_id === user.id ? 'owner' : roleOf[t.id] || 'viewer' }));
  },
  async createTrip(row) {
    return ok(await sb.from('trips').insert(row).select().single());
  },
  async updateTrip(id, patch) {
    ok(await sb.from('trips').update(patch).eq('id', id).select('id'));
  },
  async deleteTrip(id) {
    ok(await sb.from('trips').delete().eq('id', id));
  },

  async loadTrip(id, user) {
    const [trip, members, days, places, stops, todos, bookings] = await Promise.all([
      sb.from('trips').select('*').eq('id', id).maybeSingle(),
      sb.from('trip_members').select('email, role').eq('trip_id', id).order('created_at'),
      sb.from('days').select('*').eq('trip_id', id),
      sb.from('places').select('*').eq('trip_id', id).order('created_at'),
      sb.from('stops').select('*').eq('trip_id', id).order('sort'),
      sb.from('todos').select('*').eq('trip_id', id).order('sort'),
      sb.from('bookings').select('*').eq('trip_id', id).order('start_date', { ascending: true, nullsFirst: false }),
    ]);
    const t = ok(trip);
    if (!t) return null;
    const m = ok(members);
    const role = t.owner_id === user.id ? 'owner' : (m.find((x) => x.email === user.email) || {}).role || 'viewer';
    return {
      trip: t, role, members: m,
      days: Object.fromEntries(ok(days).map((d) => [d.idx, d])),
      places: ok(places), stops: ok(stops), todos: ok(todos),
      // bookings needs supabase/migration-bookings.sql; until it is run the rest of the app still works
      bookings: bookings.error ? [] : bookings.data, bookingsReady: !bookings.error,
    };
  },

  async upsertDay(row) {
    ok(await sb.from('days').upsert(row, { onConflict: 'trip_id,idx' }).select('idx'));
  },
  async addPlace(row) {
    ok(await sb.from('places').insert(row).select('id'));
  },
  async updatePlace(id, patch) {
    ok(await sb.from('places').update(patch).eq('id', id).select('id'));
  },
  async deletePlace(id) {
    ok(await sb.from('places').delete().eq('id', id));
  },
  async addStop(row) {
    ok(await sb.from('stops').insert(row).select('id'));
  },
  async updateStop(id, patch) {
    ok(await sb.from('stops').update(patch).eq('id', id).select('id'));
  },
  async deleteStop(id) {
    ok(await sb.from('stops').delete().eq('id', id));
  },
  // bulk versions: one request for many rows
  async addStops(rows) { if (rows.length) ok(await sb.from('stops').insert(rows).select('id')); },
  async saveStops(rows) { if (rows.length) ok(await sb.from('stops').upsert(rows).select('id')); },
  async updateStops(ids, patch) { if (ids.length) ok(await sb.from('stops').update(patch).in('id', ids).select('id')); },
  async deleteStops(ids) { if (ids.length) ok(await sb.from('stops').delete().in('id', ids)); },
  async saveTodos(rows) { if (rows.length) ok(await sb.from('todos').upsert(rows).select('id')); },
  async upsertDays(rows) { if (rows.length) ok(await sb.from('days').upsert(rows, { onConflict: 'trip_id,idx' }).select('idx')); },
  async addTodo(row) {
    ok(await sb.from('todos').insert(row).select('id'));
  },
  async updateTodo(id, patch) {
    ok(await sb.from('todos').update(patch).eq('id', id).select('id'));
  },
  async deleteTodo(id) {
    ok(await sb.from('todos').delete().eq('id', id));
  },

  async addBooking(row) {
    ok(await sb.from('bookings').insert(row).select('id'));
  },
  async updateBooking(id, patch) {
    ok(await sb.from('bookings').update(patch).eq('id', id).select('id'));
  },
  async deleteBooking(id) {
    ok(await sb.from('bookings').delete().eq('id', id));
  },
  async uploadFile(path, file) {
    const { error } = await sb.storage.from('trip-files').upload(path, file, { upsert: true, contentType: file.type || undefined });
    if (error) throw new Error(error.message);
  },
  async fileUrl(path) {
    const { data, error } = await sb.storage.from('trip-files').createSignedUrl(path, 600);
    if (error) throw new Error(error.message);
    return data.signedUrl;
  },
  async removeFiles(paths) {
    if (paths.length) await sb.storage.from('trip-files').remove(paths);
  },
  async setCalendarFeed(tripId, reset = false) {
    const { data, error } = await sb.rpc('set_calendar_feed', { t: tripId, reset });
    if (error) throw new Error(/function|schema cache/i.test(error.message) ? 'Run supabase/migration-calendar.sql in Supabase first.' : error.message);
    return data;
  },
  async clearCalendarFeed(tripId) {
    const { error } = await sb.rpc('clear_calendar_feed', { t: tripId });
    if (error) throw new Error(error.message);
  },
  // personal documents: private to the signed-in person (RLS + private storage folder)
  async listDocs() {
    const { data, error } = await sb.from('personal_docs').select('*').order('created_at');
    if (error) throw new Error(/relation|does not exist|schema cache/i.test(error.message) ? 'NEEDS_MIGRATION' : error.message);
    return data;
  },
  async addDoc(row) { ok(await sb.from('personal_docs').insert(row).select('id')); },
  async updateDoc(id, patch) { ok(await sb.from('personal_docs').update(patch).eq('id', id).select('id')); },
  async deleteDoc(id) { ok(await sb.from('personal_docs').delete().eq('id', id)); },
  async uploadPersonal(path, file) {
    const { error } = await sb.storage.from('personal-files').upload(path, file, { upsert: true, contentType: file.type || undefined });
    if (error) throw new Error(error.message);
  },
  async personalUrl(path) {
    const { data, error } = await sb.storage.from('personal-files').createSignedUrl(path, 300);
    if (error) throw new Error(error.message);
    return data.signedUrl;
  },
  async removePersonal(paths) { if (paths.length) await sb.storage.from('personal-files').remove(paths); },
  async token() {
    const { data } = await sb.auth.getSession();
    return data.session ? data.session.access_token : '';
  },

  async addMember(trip_id, email, role) {
    ok(await sb.from('trip_members').insert({ trip_id, email: email.trim().toLowerCase(), role }).select('email'));
  },
  async updateMember(trip_id, email, role) {
    ok(await sb.from('trip_members').update({ role }).eq('trip_id', trip_id).eq('email', email).select('email'));
  },
  async removeMember(trip_id, email) {
    ok(await sb.from('trip_members').delete().eq('trip_id', trip_id).eq('email', email));
  },

  async importBundle(bundle) {
    const t = bundle.trip;
    const created = ok(await sb.from('trips').insert({
      title: t.title || 'Imported trip', subtitle: t.subtitle || '', start_date: t.start_date, end_date: t.end_date,
      info: t.info || [], banner_defs: t.banner_defs || [], map_center: t.map_center || null,
    }).select().single());
    const rows = buildRows(bundle, created.id);
    if (rows.places.length) ok(await sb.from('places').insert(rows.places).select('id'));
    if (rows.days.length) ok(await sb.from('days').insert(rows.days).select('idx'));
    if (rows.stops.length) ok(await sb.from('stops').insert(rows.stops).select('id'));
    if (rows.todos.length) ok(await sb.from('todos').insert(rows.todos).select('id'));
    return created;
  },

  // Live updates from collaborators. Calls cb() whenever anything in the trip changes.
  // Who has this trip open right now. cb receives an array of lower-case emails.
  presence(tripId, user, cb) {
    const me = String(user.email || '').toLowerCase();
    const ch = sb.channel('presence-' + tripId, { config: { presence: { key: me } } });
    ch.on('presence', { event: 'sync' }, () => cb(Object.keys(ch.presenceState())));
    ch.subscribe((status) => { if (status === 'SUBSCRIBED') ch.track({ email: me, at: Date.now() }); });
    return () => { sb.removeChannel(ch); };
  },
  subscribe(tripId, cb) {
    const ch = sb.channel('trip-' + tripId);
    ['days', 'places', 'stops', 'todos', 'trip_members', 'bookings'].forEach((table) => {
      ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `trip_id=eq.${tripId}` }, cb);
    });
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'trips', filter: `id=eq.${tripId}` }, cb);
    ch.subscribe();
    return () => { sb.removeChannel(ch); };
  },
};
