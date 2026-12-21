import React, { useEffect, useState } from 'react';
import { api, demoMode } from './lib/api.js';
import { clearPrivate } from './lib/offline.js';
import Auth from './components/Auth.jsx';
import TripList from './components/TripList.jsx';
import TripView from './components/TripView.jsx';
import AccountDialog from './components/AccountDialog.jsx';

function usePath() {
  const [p, setP] = useState(window.location.pathname);
  useEffect(() => {
    const f = () => setP(window.location.pathname);
    window.addEventListener('popstate', f);
    return () => window.removeEventListener('popstate', f);
  }, []);
  const go = (to) => { window.history.pushState({}, '', to); setP(to); window.scrollTo(0, 0); };
  return [p, go];
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = still checking
  const [path, go] = usePath();
  const [account, setAccount] = useState(false);
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    let live = true;
    // keep the same user object unless the person actually changes: the session refreshes itself
    // whenever you come back to the page, and that must not reload the trip (it closed open windows)
    const same = (a, b) => (a && b ? a.id === b.id && a.email === b.email : a === b);
    const put = (u) => setUser((cur) => (same(cur, u || null) ? cur : u || null));
    api.getUser().then((u) => live && put(u));
    const off = api.onAuth((u, ev) => { if (!live) return; if (ev === 'SIGNED_OUT' || u) put(u); if (ev === 'PASSWORD_RECOVERY') setRecovery(true); });
    return () => { live = false; off(); };
  }, []);

  if (user === undefined) return <div className="page muted">Loading…</div>;
  if (!user) return <Auth />;

  const m = path.match(/^\/trip\/([^/]+)/);
  const signOut = async () => { await api.signOut(); await clearPrivate(); setUser(null); go('/'); };
  return (
    <>
      <div className="topbar noprint">
        <button className="brand" onClick={() => go('/')}><img src="/plane.png" alt="" width="26" height="26" />Travel planner</button>
        <span className="sp" />
        {demoMode && <span className="badge">Demo mode</span>}
        <span className="muted small">{user.email}</span>
        {!demoMode && <button className="btn" onClick={() => setAccount(true)}>Account</button>}
        {!demoMode && <button className="btn" onClick={signOut}>Sign out</button>}
      </div>
      {demoMode && <div className="notice noprint" style={{ margin: '10px 16px' }}>Demo mode: no database is connected, so trips are saved only in this browser and nothing can be shared. Add your Supabase keys to switch on sign-in and sharing.</div>}
      {(account || recovery) && <AccountDialog user={user} recovery={recovery} onClose={() => { setAccount(false); setRecovery(false); }} />}
      <div className="wrap">
        {m ? <TripView key={m[1]} id={m[1]} user={user} go={go} /> : <TripList user={user} go={go} />}
      </div>
    </>
  );
}
