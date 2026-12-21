// Saved copies for when there's no signal: trips (in localStorage) and attached tickets (in the browser's file cache).
const K = (k) => 'tp-offline-' + k;
export function save(key, data) {
  try { localStorage.setItem(K(key), JSON.stringify({ at: Date.now(), data })); } catch (e) { /* storage full: skip */ }
}
export function load(key) {
  try { return JSON.parse(localStorage.getItem(K(key)) || 'null'); } catch (e) { return null; }
}
export const isNetErr = (e) => !navigator.onLine || /failed to fetch|load failed|networkerror|network request failed|fetch/i.test(String((e && e.message) || e));

const FILES = 'tp-files';
const fkey = (path) => '/__file/' + path;
export async function cachedFile(path) {
  if (!('caches' in window)) return null;
  const hit = await caches.match(fkey(path));
  return hit ? URL.createObjectURL(await hit.blob()) : null;
}
export async function keepFile(path, signedUrl) {
  if (!('caches' in window)) return;
  const c = await caches.open(FILES);
  if (await c.match(fkey(path))) return;
  const r = await fetch(signedUrl);
  if (r.ok) await c.put(fkey(path), r);
}
export async function hasFile(path) { return !!('caches' in window && (await caches.match(fkey(path)))); }

// on sign-out: remove saved copies of private documents and downloaded files from this device
export async function clearPrivate() {
  try { Object.keys(localStorage).filter((k) => k.startsWith('tp-offline-')).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* ignore */ }
  try { if ('caches' in window) { await caches.delete('tp-files'); await caches.delete('tp-drafts'); } } catch (e) { /* ignore */ }
}
