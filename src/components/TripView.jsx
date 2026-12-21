import React, { useEffect, useState } from 'react';
import { useTrip } from '../lib/useTrip.js';
import { fmtRange } from '../lib/dates.js';
import MapTab from './MapTab.jsx';
import GoogleMapTab from './GoogleMapTab.jsx';
import { GOOGLE_KEY } from '../lib/google.js';

const MapPane = GOOGLE_KEY ? GoogleMapTab : MapTab;
import PlanTab from './PlanTab.jsx';
import PlacesTab from './PlacesTab.jsx';
import InfoTab from './InfoTab.jsx';
import ShareDialog from './ShareDialog.jsx';
import SettingsDialog from './SettingsDialog.jsx';
import PrintPlan from './PrintPlan.jsx';
import People from './People.jsx';
import { usePresence } from '../lib/usePresence.js';

const TABS = [['map', 'Map'], ['plan', 'Plan'], ['places', 'Places'], ['info', 'Info']];
const wide = () => window.matchMedia && window.matchMedia('(min-width:900px)').matches;

export default function TripView({ id, user, go }) {
  const { data, error, toast, can, actions } = useTrip(id, user);
  const online = usePresence(id, user);
  const [tab, setTab] = useState(wide() ? 'plan' : 'map');
  const [sel, setSelRaw] = useState(null);
  const [pinMode, setPinMode] = useState(null);
  const [dlg, setDlg] = useState(null); // share | settings | print

  useEffect(() => { document.title = data ? data.trip.title + ' · Travel planner' : 'Travel planner'; }, [data && data.trip.title]); // eslint-disable-line

  if (error) return <div className="page"><p className="err">{error}</p><button className="btn" onClick={() => go('/')}>Back to your trips</button></div>;
  if (!data) return <div className="page muted">Loading…</div>;

  const setSel = (pid) => { setSelRaw(pid); if (pid && !wide()) setTab('map'); };
  const { trip } = data;
  return (
    <>
      <div className="thead noprint">
        <button className="lnk small muted" onClick={() => go('/')}>← All trips</button>
        <input className="ttl" aria-label="Trip name" disabled={!can} defaultValue={trip.title} key={trip.title} onBlur={(e) => e.target.value.trim() && e.target.value !== trip.title && actions.setTrip({ title: e.target.value.trim() })} />
        <div className="meta">
          <span>{fmtRange(trip)}</span>
          <span className={'badge' + (data.role === 'owner' ? ' owner' : '')}>{data.role === 'owner' ? (data.members.length ? 'Shared' : 'Private') : data.role}</span>
          <People data={data} user={user} online={online} onClick={() => setDlg('share')} />
          <button className="btn" onClick={() => setDlg('share')}>Share</button>
          <button className="btn" onClick={() => setDlg('settings')}>Settings</button>
        </div>
      </div>
      {data.offline && <div className="offline noprint">No signal: showing the copy saved on this device at {new Date(data.offline).toLocaleString('en-AU', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' })}. Bookings and saved tickets still open; editing is paused until you're back online.</div>}
      <nav className="tabs noprint" aria-label="Sections">
        {TABS.map(([k, n]) => <button key={k} data-tab={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}</button>)}
      </nav>
      <div className="cols noprint" data-tab={tab}>
        <div className="pane-map">
          <MapPane {...{ data, actions, can, sel, setSel, pinMode, setPinMode }} visible={tab === 'map' || wide()} />
        </div>
        <div className="pane-side">
          {tab === 'plan' && <PlanTab {...{ data, actions, can, setSel }} onPrint={() => setDlg('print')} />}
          {tab === 'places' && <PlacesTab {...{ data, actions, can, setSel }} />}
          {tab === 'info' && <InfoTab {...{ data, actions, can, setSel }} />}
        </div>
      </div>
      {dlg === 'share' && <ShareDialog {...{ data, actions, user, go, online }} onClose={() => setDlg(null)} />}
      {dlg === 'settings' && <SettingsDialog {...{ data, actions, go }} onClose={() => setDlg(null)} />}
      {dlg === 'print' && <PrintPlan data={data} onClose={() => setDlg(null)} />}
      {toast && <div className="toast" role="alert"><span>{toast}</span><button className="btn" onClick={actions.dismissToast}>Dismiss</button></div>}
    </>
  );
}
