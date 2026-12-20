import { ArrowUpRight, LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Button } from '../components/Button.jsx';

export function WorkspacePage() {
  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  async function handleLogout() {
    setSigningOut(true);
    try { await logout(); } finally { setSigningOut(false); }
  }
  return <section className="workspace-page section-wrap">
    <span className="section-kicker">YOUR WORKSPACE</span>
    <h1>Welcome, {user.name}.</h1>
    <p className="workspace-lede">Your account is ready. Incident reporting and team workflows are planned for a future phase.</p>
    <div className="workspace-profile card"><span className="profile-icon"><UserRound size={21} /></span><div><span className="profile-label">SIGNED IN AS</span><strong>{user.email}</strong><span className="role-pill"><ShieldCheck size={13} /> {user.role}</span></div><button className="button button-outline" onClick={handleLogout} disabled={signingOut}>{signingOut ? 'Signing out…' : <><LogOut size={15} /> Sign out</>}</button></div>
    <div className="workspace-next"><span className="section-kicker">A FOUNDATION IN PLACE</span><h2>One clear home for the work ahead.</h2><p>Account access is connected to a signed, expiring session. Incident management will arrive in Phase 3.</p><Link className="workspace-link" to="/"><ArrowUpRight size={15} /> Return to the overview</Link></div>
  </section>;
}

export function UnauthorizedPage() {
  return <section className="not-found section-wrap"><span className="not-found-icon"><ShieldCheck size={24} /></span><span className="section-kicker">ACCESS RESTRICTED</span><h1>This area isn’t<br />available to your role.</h1><p>Your account does not have permission to access this page.</p><Button to="/workspace">Return to your workspace <ArrowUpRight size={16} /></Button></section>;
}

export function RoleWorkspacePage({ role }) {
  return <section className="workspace-page section-wrap"><span className="section-kicker">{role.toUpperCase()} ACCESS</span><h1>{role} workspace</h1><p className="workspace-lede">Your role is authorized for this area. Role-specific incident tools are planned for a future phase.</p><div className="workspace-profile card"><span className="profile-icon"><ShieldCheck size={21} /></span><div><span className="profile-label">ACCESS CHECK</span><strong>Verified on the client and API foundation</strong></div><Link className="button button-outline" to="/workspace">Back to workspace</Link></div></section>;
}
