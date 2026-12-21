import React, { useEffect, useRef, useState } from 'react';

// An input that saves once you stop changing it (on leaving the field, or after a short pause),
// so picking a date or typing a time sends one save rather than one per click or keystroke.
export default function LazyInput({ value, onCommit, wait = 1200, ...props }) {
  const [v, setV] = useState(value || '');
  const t = useRef(null);
  const last = useRef(value || '');
  useEffect(() => { setV(value || ''); last.current = value || ''; }, [value]);
  const commit = (x) => { clearTimeout(t.current); if (x !== last.current) { last.current = x; onCommit(x); } };
  useEffect(() => () => clearTimeout(t.current), []);
  return (
    <input {...props} value={v}
      onChange={(e) => { const x = e.target.value; setV(x); clearTimeout(t.current); t.current = setTimeout(() => commit(x), wait); }}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(e.target.value); }} />
  );
}
