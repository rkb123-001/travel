import { useEffect, useRef } from 'react';

// Generic pointer-based drag and drop (works with mouse and touch).
// Draggable: any element with data-drag="kind:..."  Drop target: any element with data-drop="kind:...".
// onDrop(dragValue, dropValue) is called when released over a target.
export function useDrag(onDrop) {
  const cb = useRef(onDrop);
  cb.current = onDrop;
  useEffect(() => {
    let st = null;
    const targetAt = (x, y) => {
      const el = document.elementFromPoint(x, y);
      return el && el.closest ? el.closest('[data-drop]') : null;
    };
    const clearOver = () => document.querySelectorAll('.over').forEach((n) => n.classList.remove('over'));
    const down = (e) => {
      if (e.button != null && e.button !== 0) return;
      const el = e.target.closest && e.target.closest('[data-drag]');
      if (!el) return;
      st = { el, x: e.clientX, y: e.clientY, on: false, ghost: null, id: e.pointerId };
    };
    const move = (e) => {
      if (!st) return;
      if (!st.on) {
        if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < 7) return;
        st.on = true;
        const g = st.el.cloneNode(true);
        g.classList.add('ghost');
        g.removeAttribute('data-drag');
        document.body.appendChild(g);
        st.ghost = g;
        document.body.classList.add('dragging');
      }
      e.preventDefault();
      st.ghost.style.left = e.clientX + 'px';
      st.ghost.style.top = e.clientY + 'px';
      clearOver();
      const t = targetAt(e.clientX, e.clientY);
      if (t) t.classList.add('over');
    };
    const up = (e) => {
      if (!st) return;
      const s = st; st = null;
      if (!s.on) return;
      const t = targetAt(e.clientX, e.clientY);
      clearOver();
      s.ghost.remove();
      document.body.classList.remove('dragging');
      // swallow the click that follows a drag
      const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', stop, true), 50);
      cb.current(s.el.getAttribute('data-drag'), t ? t.getAttribute('data-drop') : '');
    };
    const cancel = () => {
      if (st && st.ghost) st.ghost.remove();
      document.body.classList.remove('dragging');
      clearOver(); st = null;
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('pointermove', move, { passive: false });
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', cancel);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', cancel);
    };
  }, []);
}
