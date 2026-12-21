import React from 'react';
import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(<App />);

// hover tooltip for anything with data-tip (instant, unlike the browser's title delay)
(() => {
  const tip = document.createElement('div');
  tip.className = 'tip';
  document.body.appendChild(tip);
  let cur = null;
  const hide = () => { cur = null; tip.style.opacity = 0; };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (!el) return hide();
    if (el === cur) return;
    cur = el; tip.textContent = el.getAttribute('data-tip');
    const r = el.getBoundingClientRect();
    tip.style.opacity = 1;
    const w = tip.offsetWidth;
    tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + 'px';
    tip.style.top = (r.top > 40 ? r.top - tip.offsetHeight - 6 : r.bottom + 6) + 'px';
  });
  document.addEventListener('pointerdown', hide);
  document.addEventListener('scroll', hide, true);
})();

// offline support (only on the built site, not while developing)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
