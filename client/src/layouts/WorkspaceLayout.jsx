import { BarChart3, ClipboardList, Command, LogOut, Menu, Plus, Settings2, ShieldCheck, UserRound, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { NotificationCenter } from '../components/NotificationCenter.jsx';
import { AppearanceControl } from '../components/AppearanceControl.jsx';
import { getInitials } from '../services/userPresentation.js';

export function WorkspaceLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const role = user.role;
  const workspaceTitle = {
    admin: 'Administrator workspace',
    technician: 'Technician workspace',
    reporter: 'Reporter workspace',
  }[role] ?? 'Incident workspace';
  const closeMenu = () => setMenuOpen(false);
  return <section className="workspace-shell">
    <a className="skip-link" href="#workspace-content">Skip to workspace content</a>
    <aside className={`workspace-sidebar ${menuOpen ? 'workspace-sidebar-open' : ''}`} aria-label="Workspace navigation">
      <Link className="workspace-brand" to="/workspace"><span className="brand-mark"><Command size={17} /></span>IncidentDesk</Link>
      <div className="workspace-nav-label">WORKSPACE</div>
      <nav className="workspace-nav">
        <NavLink end to="/workspace" onClick={closeMenu}><BarChart3 size={16} /> Dashboard</NavLink>
        {role !== 'reporter' && <NavLink to="/workspace/incidents" onClick={closeMenu}><ClipboardList size={16} /> Incidents</NavLink>}
        {role !== 'reporter' && <NavLink to="/workspace/incidents/new" onClick={closeMenu}><Plus size={16} /> Report incident</NavLink>}
        {role === 'technician' && <NavLink to="/workspace/incidents?mine=assigned" onClick={closeMenu}><Wrench size={16} /> Assigned to me</NavLink>}
        {role === 'reporter' && <NavLink to="/workspace/incidents?mine=reported" onClick={closeMenu}><UserRound size={16} /> My incidents</NavLink>}
        {role === 'admin' && <NavLink to="/workspace/users" onClick={closeMenu}><Settings2 size={16} /> User management</NavLink>}
        <NavLink to="/workspace/settings" onClick={closeMenu}><Settings2 size={16} /> Settings</NavLink>
      </nav>
      <div className="workspace-sidebar-bottom">
        <div className="workspace-role"><ShieldCheck size={16} /><span><small>ROLE</small><strong>{role}</strong></span></div>
        <Link className="workspace-user" to="/workspace/settings" onClick={closeMenu} aria-label="Account settings"><span className="workspace-avatar" aria-hidden="true">{getInitials(user.name)}</span><span><strong title={user.name}>{user.name}</strong><small title={user.email}>{user.email}</small></span></Link>
        <button className="workspace-logout" type="button" onClick={() => { closeMenu(); void logout(); }}><LogOut size={15} /> Sign out</button>
      </div>
    </aside>
    {menuOpen && <button className="workspace-backdrop" aria-label="Close navigation" onClick={closeMenu} />}
    <div className="workspace-main">
      <header className="workspace-topbar">
        <button className="workspace-menu-button" type="button" aria-label={menuOpen ? 'Close workspace navigation' : 'Open workspace navigation'} aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><Menu size={19} /></button>
        <div className="workspace-heading"><span className="workspace-top-kicker">INCIDENT MANAGEMENT</span><strong>{workspaceTitle}</strong></div>
        <NotificationCenter userId={user.id} />
        <AppearanceControl />
        <Link className="workspace-new-button" to="/workspace/incidents/new"><Plus size={15} /> New incident</Link>
      </header>
      <main id="workspace-content" className="workspace-content">{location.state?.roleNotice && <p className="workspace-notice auth-role-notice" role="status">{location.state.roleNotice}</p>}<Outlet /></main>
    </div>
  </section>;
}
