import React, { useState } from 'react';
import { api } from '../lib/api.js';

const friendly = (m) => {
  if (/invalid login/i.test(m)) return 'That email and password don’t match. If you signed up with an email link, use “Forgot password?” to set one.';
  if (/not confirmed/i.test(m)) return 'Please confirm your email first. Check your inbox for the confirmation link.';
  if (/rate limit/i.test(m)) return 'Too many emails sent just now. Please wait a few minutes and try again.';
  if (/at least|weak|short/i.test(m)) return 'Choose a longer password (at least 8 characters).';
  return m;
};

export default function Auth() {
  const [mode, setMode] = useState('in');           // in | up | link | forgot
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState('');             // message shown after an email was sent

  const go = (m) => { setMode(m); setErr(''); setSent(''); };
  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    const em = email.trim();
    try {
      if (mode === 'in') await api.signInPassword(em, pw);
      else if (mode === 'up') {
        if (pw.length < 8) throw new Error('Choose a longer password (at least 8 characters).');
        const r = await api.signUp(em, pw);
        if (r.needsConfirm) setSent('Almost there. We emailed ' + em + ' a confirmation link. Open it once, then come back here and sign in with your password.');
      } else if (mode === 'link') { await api.signIn(em); setSent('We emailed a sign-in link to ' + em + '. Open it on this device.'); }
      else if (mode === 'forgot') { await api.resetPassword(em); setSent('If ' + em + ' has an account, a link to set a new password is on its way.'); }
    } catch (x) { setErr(friendly(x.message)); }
    setBusy(false);
  };

  const title = { in: 'Sign in', up: 'Create account', link: 'Email me a link', forgot: 'Reset password' }[mode];
  return (
    <div className="authbox">
      <img src="/plane.png" alt="" width="64" height="64" className="logo" />
      <h1>Travel planner</h1>
      <p className="muted">Plan trips on a map, day by day. Keep them private or share them with people you travel with.</p>
      {sent ? (
        <>
          <div className="notice">{sent}</div>
          <button className="btn" onClick={() => go('in')}>Back to sign in</button>
        </>
      ) : (
        <form onSubmit={submit}>
          <h2 className="authh">{title}</h2>
          <label className="f" htmlFor="em">Email</label>
          <input id="em" type="email" required autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          {(mode === 'in' || mode === 'up') && (
            <>
              <label className="f" htmlFor="pw">Password</label>
              <input id="pw" type="password" required minLength={mode === 'up' ? 8 : undefined} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} value={pw} onChange={(e) => setPw(e.target.value)} placeholder={mode === 'up' ? 'At least 8 characters' : ''} />
            </>
          )}
          {err && <p className="err small">{err}</p>}
          <div className="seg" style={{ marginTop: 14 }}>
            <button className="btn pri" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Send email'}</button>
          </div>
          <div className="authlinks small">
            {mode === 'in' && (<>
              <button type="button" className="lnk" onClick={() => go('up')}>Create an account</button>
              <button type="button" className="lnk" onClick={() => go('forgot')}>Forgot password?</button>
              <button type="button" className="lnk" onClick={() => go('link')}>Email me a sign-in link instead</button>
            </>)}
            {mode !== 'in' && <button type="button" className="lnk" onClick={() => go('in')}>Back to sign in</button>}
          </div>
          {mode === 'up' && <p className="small muted">Creating an account sends one confirmation email to prove the address is yours. After that you only need your password.</p>}
        </form>
      )}
    </div>
  );
}
