import React, { useState } from 'react';
import { api } from '../lib/api.js';

export default function Auth() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState('idle'); // idle | sending | sent
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setState('sending');
    try { await api.signIn(email.trim()); setState('sent'); } catch (x) { setErr(x.message); setState('idle'); }
  };
  return (
    <div className="authbox">
      <h1>Travel planner</h1>
      <p className="muted">Plan trips on a map, day by day. Keep them private or share them with people you travel with.</p>
      {state === 'sent' ? (
        <div className="notice">Check your inbox for <b>{email}</b>. Open the link in the email to sign in. You can close this tab.</div>
      ) : (
        <form onSubmit={submit}>
          <label className="f" htmlFor="em">Email</label>
          <input id="em" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <p className="small muted">We email you a one-time sign-in link. No password needed.</p>
          {err && <p className="err small">{err}</p>}
          <button className="btn pri" disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Email me a link'}</button>
        </form>
      )}
    </div>
  );
}
