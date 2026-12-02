import React, { useState } from 'react';
import { useDrag } from '../lib/useDrag.js';

export default function InfoTab({ data, actions, can }) {
  const { trip } = data;
  const todos = [...data.todos].sort((a, b) => (a.sort - b.sort) || String(a.id).localeCompare(String(b.id)));
  useDrag((drag, drop) => { const [dk, a] = (drag || '').split(':'); const [tk, t] = (drop || '').split(':'); if (can && dk === 'todo' && tk === 'todo') actions.reorderTodo(a, t); });
  const info = trip.info || [];
  const [t, setT] = useState('');
  const setInfo = (next) => actions.setTrip({ info: next });
  return (
    <div>
      <div className="card">
        <h2 style={{ fontSize: 16, marginBottom: 6 }}>Key info</h2>
        {!info.length && <div className="empty">Bookings, addresses, confirmation numbers, anything you want handy.</div>}
        {info.map((r, i) => (
          <div key={i} className="row">
            <input type="text" style={{ width: '38%' }} disabled={!can} defaultValue={r.k} aria-label="Label" onBlur={(e) => e.target.value !== r.k && setInfo(info.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} />
            <input type="text" className="sp" disabled={!can} defaultValue={r.v} aria-label="Detail" onBlur={(e) => e.target.value !== r.v && setInfo(info.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)))} />
            {can && <button className="mini" aria-label="Remove" onClick={() => setInfo(info.filter((_, j) => j !== i))}>✕</button>}
          </div>
        ))}
        {can && <div className="row"><button className="btn" onClick={() => setInfo([...info, { k: '', v: '' }])}>+ Add a line</button></div>}
      </div>
      <div className="card">
        <h2 style={{ fontSize: 16, marginBottom: 6 }}>To do</h2>
        {!todos.length && <div className="empty">Nothing on the list.</div>}
        {todos.map((x) => (
          <div key={x.id} className={'todo' + (x.done ? ' done' : '')} data-drop={'todo:' + x.id}>
            {can && todos.length > 1 && <span className="grip" data-drag={'todo:' + x.id} data-tip="Drag to reorder" aria-label="Drag to reorder">⋮⋮</span>}
            <input type="checkbox" disabled={!can} checked={x.done} aria-label={x.text} onChange={(e) => actions.setTodo(x.id, { done: e.target.checked })} />
            <input type="text" className="sp tdin" disabled={!can} key={x.id + x.text} defaultValue={x.text} aria-label="To-do text" onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== x.text) actions.setTodo(x.id, { text: v }); else e.target.value = x.text; }} />
            {can && <button className="mini" aria-label="Delete" onClick={() => actions.removeTodo(x.id)}>✕</button>}
          </div>
        ))}
        {can && (
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (t.trim()) { actions.addTodo(t.trim()); setT(''); } }}>
            <input type="text" className="sp" placeholder="Add a to-do" aria-label="New to-do" value={t} onChange={(e) => setT(e.target.value)} />
            <button className="btn">Add</button>
          </form>
        )}
      </div>
    </div>
  );
}
