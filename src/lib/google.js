// Loads the Google Maps JavaScript API once.
export const GOOGLE_KEY = (import.meta.env && import.meta.env.VITE_GOOGLE_MAPS_KEY) || '';
let loading;
export function loadGoogle() {
  if (window.google && window.google.maps && window.google.maps.importLibrary) return Promise.resolve(window.google);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    window.__gmReady = () => resolve(window.google);
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_KEY)}&v=weekly&loading=async&callback=__gmReady`;
    s.async = true;
    s.onerror = () => { loading = null; reject(new Error('Could not load Google Maps. Check the API key and its allowed websites.')); };
    window.gm_authFailure = () => reject(new Error('Google rejected the API key. Check it is enabled for Maps JavaScript API and Places API (New), and that this website is allowed.'));
    document.head.appendChild(s);
  });
  return loading;
}
