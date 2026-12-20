import { useEffect, useState } from 'react';
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BellRing, Check, CircleDot, Clock3, Command, Layers3, ShieldCheck, UsersRound, Workflow } from 'lucide-react';
import { Button } from '../components/Button.jsx';
import { Card } from '../components/Card.jsx';
import { fetchHealth } from '../services/api.js';

const capabilities = [
  { icon: BellRing, title: 'A clear front door', text: 'Give every technical issue one place to land, with the context needed to act.' },
  { icon: UsersRound, title: 'Ownership that sticks', text: 'Make it easy to see who is handling an incident and what happens next.' },
  { icon: Activity, title: 'Progress in view', text: 'Follow incidents from first report through investigation and resolution.' },
  { icon: ShieldCheck, title: 'Built around roles', text: 'Shape the workspace for the people reporting, resolving, and overseeing work.' },
];

export function HomePage() {
  const [apiStatus, setApiStatus] = useState('checking');
  useEffect(() => {
    let active = true;
    fetchHealth().then(() => active && setApiStatus('online')).catch(() => active && setApiStatus('offline'));
    return () => { active = false; };
  }, []);

  return <>
    <section className="hero section-wrap">
      <div className="hero-copy">
        <div className="eyebrow"><span className="eyebrow-line" /> INCIDENT MANAGEMENT, MADE CLEAR</div>
        <h1>Keep the work moving.<br /><span>Make every issue</span><br />easier to resolve.</h1>
        <p className="hero-description">A considered workspace for reporting, assigning, and resolving IT incidents—so the right people can focus on the right next step.</p>
        <div className="hero-actions"><Button to="/register">Explore IncidentDesk <ArrowUpRight size={17} /></Button><a className="text-link" href="#capabilities">See how it works <ArrowRight size={16} /></a></div>
        <div className="hero-meta"><span className="status-dot" />Designed for the people behind reliable IT</div>
      </div>
      <div className="hero-visual" aria-label="Illustration of an incident moving through a clear resolution workflow">
        <div className="visual-orbit orbit-one" /><div className="visual-orbit orbit-two" />
        <div className="visual-caption"><span>INCIDENT FLOW</span><span>01 — 04</span></div>
        <div className="visual-card incident-card">
          <div className="incident-card-top"><div className="incident-icon"><Layers3 size={17} /></div><span className="priority-tag"><i /> Priority · High</span><button aria-label="More incident options" className="more-button">•••</button></div>
          <span className="incident-id">INCIDENT · #ID-2048</span>
          <h2>Access gateway<br />responding slowly</h2>
          <div className="incident-divider" />
          <div className="incident-owner"><div className="avatar">JM</div><div><strong>Jordan Miller</strong><span>Assigned technician</span></div><span className="owner-arrow"><ArrowUpRight size={15} /></span></div>
          <div className="progress-track"><span /></div><div className="progress-caption"><span>Investigation in progress</span><span>02 / 04</span></div>
        </div>
        <div className="flow-node node-report"><span className="node-icon"><CircleDot size={17} /></span><span><b>Reported</b><small>Context captured</small></span><Check size={15} className="node-check" /></div>
        <div className="flow-node node-resolve"><span className="node-icon"><Check size={17} /></span><span><b>Resolved</b><small>Ready for review</small></span><ArrowUpRight size={15} className="node-check" /></div>
        <div className="mini-note"><span className="mini-note-icon"><Clock3 size={15} /></span><span><b>Every step, visible.</b><small>From report to resolution.</small></span></div>
        <span className="visual-index">FIG. 01 <i /> INCIDENT LIFECYCLE</span>
      </div>
      <div className="hero-bottom"><span>ONE SHARED VIEW, FROM REPORT TO RESOLUTION</span><span className="api-indicator"><i className={`api-dot api-${apiStatus}`} />API {apiStatus === 'checking' ? 'checking' : apiStatus}</span></div>
    </section>

    <section className="intro-band" id="approach"><div className="section-wrap intro-inner"><span className="section-kicker">THE IDEA</span><p>Incidents interrupt the day.<br /><strong>Managing them shouldn’t add more friction.</strong></p><span className="intro-aside">A shared, structured path helps teams replace scattered updates with clearer ownership and steady progress.</span></div></section>

    <section className="capabilities section-wrap" id="capabilities">
      <div className="section-heading"><div><span className="section-kicker">A BETTER WAY TO RESPOND</span><h2>Make the next step<br />easy to find.</h2></div><p>IncidentDesk brings the essentials of incident work together, helping teams move from a report to a resolution with less guesswork.</p></div>
      <div className="capability-grid">{capabilities.map(({ icon: Icon, title, text }, index) => <Card className="capability-card" key={title}><span className="capability-number">0{index + 1}</span><span className="capability-icon"><Icon size={20} strokeWidth={1.7} /></span><h3>{title}</h3><p>{text}</p><ArrowDownRight className="capability-arrow" size={19} /></Card>)}</div>
    </section>

    <section className="workflow-section"><div className="section-wrap workflow-inner"><div className="workflow-copy"><span className="section-kicker">A SHARED WORKFLOW</span><h2>From first signal<br />to clear outcome.</h2><p>Give reporters a straightforward way to raise an issue. Give technicians the information and ownership they need to investigate. Keep everyone aligned as the work progresses.</p><Button to="/register" variant="outline">See the foundation <ArrowRight size={16} /></Button></div><div className="workflow-steps"><div className="workflow-step"><span className="step-mark"><CircleDot size={17} /></span><div><span>01 / REPORT</span><h3>Capture the issue</h3><p>Describe what’s happening and where it’s getting in the way.</p></div><span className="step-link"><ArrowUpRight size={17} /></span></div><div className="workflow-step"><span className="step-mark"><UsersRound size={17} /></span><div><span>02 / ASSIGN</span><h3>Put an owner on it</h3><p>Make responsibility clear so the next action has a home.</p></div><span className="step-link"><ArrowUpRight size={17} /></span></div><div className="workflow-step"><span className="step-mark"><Workflow size={17} /></span><div><span>03 / RESOLVE</span><h3>Track it to resolution</h3><p>Keep progress legible for the people who need to know.</p></div><span className="step-link"><ArrowUpRight size={17} /></span></div></div></div></section>

    <section className="closing-cta section-wrap"><div className="cta-mark"><Command size={22} /></div><div><span className="section-kicker">START WITH CLARITY</span><h2>Better incident work<br />starts with a shared view.</h2></div><Button to="/register">Get started <ArrowUpRight size={17} /></Button></section>
    <div className="api-sr" aria-live="polite">{apiStatus === 'online' ? 'Backend API connected' : apiStatus === 'offline' ? 'Backend API unavailable' : 'Checking backend API'}</div>
  </>;
}
