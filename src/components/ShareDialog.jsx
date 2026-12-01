import React, { useState } from 'react';
import { demoMode } from '../lib/api.js';

export default function ShareDialog({ data, actions, user, go, online, onClose }) {
  const { trip, members, role } = data;
  const isOwner = role === 'owner';
  const [email, setEmail] = useState('');
  const [r, setR] = useState('editor');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const link = window.location.origin + '/trip/' + trip.id;

  const add = async (e) => {
    e.preventDefault(); setErr('');
    const em = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(em)) { setErr('Enter a valid email address.'); return; }
    if (members.some((m) => m.email === em)) { setErr('That person already has access.'); return; }
    await actions.addMember(em, r);
    setEmail('');
  };
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch (e) { window.prompt('Copy this link', link); } };
  const mail = (m) => 'mailto:' + encodeURIComponent(m) + '?subject=' + encodeURIComponent("You're invited to plan " + trip.title) + '&body=' + encodeURIComponent('I shared the trip "' + trip.title + '" with you. Open it here and sign in with this email address (' + m + '):\n' + link);

  return (
    <div className="modal" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Share trip">
        <h2>Share “{trip.title}”</h2>
        {demoMode && <div className="notice">Sharing needs the database. In demo mode trips only live in this browser.</div>}
        <p className="small muted">This trip is private. Only the people below can open it, and they need to sign in with the email you invite. Editors can change the plan; viewers can only look.</p>
        <div className="row"><span className={'odot' + (online && online.has(trip.owner_email) ? ' on' : '')} title={online && online.has(trip.owner_email) ? 'Online now' : 'Offline'} /><span className="sp"><b>{trip.owner_email || 'Owner'}</b>{trip.owner_id === user.id ? ' (you)' : ''}</span><span className="badge owner">owner</span></div>
        {members.map((m) => (
          <div key={m.email} className="row">
            <span className={'odot' + (online && online.has(m.email) ? ' on' : '')} title={online && online.has(m.email) ? 'Online now' : 'Offline'} />
            <span className="sp">{m.email}{m.email === String(user.email).toLowerCase() ? ' (you)' : ''}</span>
            {isOwner ? (
              <>
                <select aria-label={'Role for ' + m.email} value={m.role} onChange={(e) => actions.setMemberRole(m.email, e.target.value)}>
                  <option value="editor">Editor</option><option value="viewer">Viewer</option>
                </select>
                <a className="mini" href={mail(m.email)}>Email link</a>
                <button className="mini" aria-label={'Remove ' + m.email} onClick={() => actions.removeMember(m.email)}>✕</button>
              </>
            ) : <span className="badge">{m.role}</span>}
          </div>
        ))}
        {!members.length && <div className="empty">Not shared with anyone yet.</div>}
        {isOwner && !demoMode && (
          <form onSubmit={add}>
            <label className="f" htmlFor="inv">Invite by email</label>
            <div className="row" style={{ border: 0, padding: 0 }}>
              <input id="inv" type="email" className="sp" placeholder="friend@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              <select aria-label="Role" value={r} onChange={(e) => setR(e.target.value)}><option value="editor">Editor</option><option value="viewer">Viewer</option></select>
              <button className="btn pri">Invite</button>
            </div>
            {err && <p className="err small">{err}</p>}
            <p className="small muted">An invite gives access straight away, but no email is sent automatically. Send them the link below.</p>
          </form>
        )}
        <div className="row"><button className="btn" onClick={copy}>{copied ? 'Copied ✓' : 'Copy trip link'}</button></div>
        <div className="row">
          {!isOwner && <button className="btn danger" onClick={async () => { if (window.confirm('Leave this trip? You will lose access.')) { await actions.removeMember(user.email.toLowerCase()); go('/'); } }}>Leave trip</button>}
          <span className="sp" /><button className="btn" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
