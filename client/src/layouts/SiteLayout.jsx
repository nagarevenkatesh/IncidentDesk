import { Link, NavLink, Outlet } from 'react-router-dom';
import { ArrowUpRight, Command, LogOut, Menu } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useState } from 'react';

export function SiteLayout() {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  return <div className="site-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" to="/" aria-label="IncidentDesk home">
          <span className="brand-mark"><Command size={19} strokeWidth={2.3} /></span>
          <span>incident<span className="brand-light">desk</span></span>
        </Link>
        <nav aria-label="Main navigation" className={`main-nav ${menuOpen ? 'main-nav-open' : ''}`}>
          <NavLink to="/" end>Overview</NavLink>
          <a href="/#capabilities">Capabilities</a>
          <a href="/#approach">How it works</a>
          <Link className="mobile-nav-auth" to={user ? '/workspace' : '/login'}>{user ? 'Your workspace' : 'Sign in'}</Link>
          {!user && <Link className="mobile-nav-auth" to="/register">Create account <ArrowUpRight size={14} /></Link>}
        </nav>
        <div className="header-actions">
          {user ? <><Link className="login-link" to="/workspace">Workspace</Link><button className="header-cta" onClick={() => void logout()}><LogOut size={14} /> Sign out</button></> : <><Link className="login-link" to="/login">Sign in</Link><Link className="header-cta" to="/register">Get started <ArrowUpRight size={15} /></Link></>}
        </div>
        <button className="mobile-menu" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)} type="button"><Menu size={22} /></button>
      </div>
    </header>
    <main id="main-content"><Outlet /></main>
    <footer className="site-footer">
      <div className="footer-main">
        <Link className="brand footer-brand" to="/">
          <span className="brand-mark"><Command size={18} strokeWidth={2.3} /></span>
          <span>incident<span className="brand-light">desk</span></span>
        </Link>
        <p>Clear ownership. Calm resolution.</p>
        <span className="footer-note">An IT incident workspace, taking shape.</span>
      </div>
      <div className="footer-bottom"><span>© {new Date().getFullYear()} IncidentDesk</span><span>Built for teams that keep work moving.</span></div>
    </footer>
  </div>;
}
