import { ArrowLeft, CircleAlert, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createIncident } from '../../services/incidentService.js';

export function IncidentCreatePage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ title: '', description: '', category: 'software', priority: 'medium' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function set(key, value) { setForm((current) => ({ ...current, [key]: value })); }
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try { const result = await createIncident(form); navigate(`/workspace/incidents/${result.incident.id}`, { state: { created: true } }); }
    catch (requestError) { setError(requestError.response?.data?.message || 'The incident could not be reported. Please try again.'); }
    finally { setBusy(false); }
  }
  return <div className="form-page"><Link className="workspace-back-link" to="/workspace"><ArrowLeft size={15} /> Back to incidents</Link><div className="form-page-heading"><span className="workspace-eyebrow">NEW REPORT</span><h1>Report an incident</h1><p>Share enough detail to help the team understand and route the issue.</p></div><form className="incident-form-card" onSubmit={submit}>
    {error && <div className="workspace-alert" role="alert"><CircleAlert size={16} />{error}</div>}
    <label className="workspace-field">Incident title<input required minLength="4" maxLength="160" value={form.title} onChange={(event) => set('title', event.target.value)} placeholder="A clear summary of the issue" /></label>
    <label className="workspace-field">Description<textarea required minLength="10" maxLength="10000" rows="7" value={form.description} onChange={(event) => set('description', event.target.value)} placeholder="What happened, who is affected, and what have you tried?" /></label>
    <div className="workspace-form-row"><label className="workspace-field">Category<select value={form.category} onChange={(event) => set('category', event.target.value)}>{['hardware', 'software', 'network', 'security', 'access', 'other'].map((value) => <option key={value} value={value}>{value}</option>)}</select></label><label className="workspace-field">Priority<select value={form.priority} onChange={(event) => set('priority', event.target.value)}>{['low', 'medium', 'high', 'critical'].map((value) => <option key={value} value={value}>{value}</option>)}</select></label></div>
    <div className="form-actions"><Link className="secondary-action" to="/workspace">Cancel</Link><button className="primary-action" type="submit" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={16} /> Submitting…</> : 'Submit incident'}</button></div>
  </form></div>;
}
