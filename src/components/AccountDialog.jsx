import React, { useState } from 'react';
import { api } from '../lib/api.js';

// Set or change your password. Also used after following a "reset password" email (recovery = true).
export default function AccountDialog({ user, recovery, onClose }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault(); setErr(''); setMsg('');
    if (pw.length < 8) { setErr('Use at least 8 characters.'); return; }
    if (pw !== pw2) { setErr('The two passwords don’t match.'); return; }
    setBusy(true);
    try { await api.updatePassword(pw); setMsg('Password saved. You can now sign in with it on any device.'); setPw(''); setPw2(''); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  };
  return (
    <div className="modal" onClick={recovery ? undefined : onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Account">
        <h2>{recovery ? 'Choose a new password' : 'Your account'}</h2>
        <p className="small muted">Signed in as {user.email}. {recovery ? '' : 'Set a password so you can sign in without waiting for an email.'}</p>
        <form onSubmit={save}>
          <label className="f" htmlFor="np">New password</label>
          <input id="np" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="At least 8 characters" />
          <label className="f" htmlFor="np2">Repeat password</label>
          <input id="np2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
          {err && <p className="err small">{err}</p>}
          {msg && <p className="small" style={{ color: '#9be8b0' }}>{msg}</p>}
          <div className="row" style={{ border: 0 }}>
            <button className="btn pri" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
            <span className="sp" />
            <button type="button" className="btn" onClick={onClose}>{msg ? 'Done' : recovery ? 'Skip' : 'Close'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
