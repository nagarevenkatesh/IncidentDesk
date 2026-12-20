import { AlertCircle, ArrowLeft, Clock3, LoaderCircle, RefreshCw, Save, ShieldCheck, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { assignIncident, changeIncidentStatus, getIncident, getIncidentActivity, updateIncident } from '../../services/incidentService.js';
import { listTechnicians } from '../../services/userService.js';
import { IncidentDiscussion } from './IncidentDiscussion.jsx';
import { createRequestScope, makeScopeKey, valueForScope } from './requestScope.js';

const humanize = (value = '') => value.replaceAll('_', ' ');
const dateTime = (value) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
const actionName = (action) => ({ incident_created: 'Incident reported', incident_updated: 'Incident details updated', technician_assigned: 'Technician assigned', technician_reassigned: 'Technician reassigned', status_changed: 'Status changed', incident_resolved: 'Incident resolved', incident_closed: 'Incident closed' })[action] || humanize(action);

export function IncidentDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const scopeKey = makeScopeKey(id, user.id, user.role);
  const [incidentState, setIncident] = useState(null);
  const [stateScopeKey, setStateScopeKey] = useState(null);
  const [activitiesState, setActivities] = useState([]);
  const [activityPageState, setActivityPage] = useState(1);
  const [activityPagesState, setActivityPages] = useState(1);
  const [techniciansState, setTechnicians] = useState([]);
  const [assigneeIdState, setAssigneeId] = useState('');
  const [formState, setForm] = useState(null);
  const [resolutionNotesState, setResolutionNotes] = useState('');
  const [errorState, setError] = useState('');
  const [noticeState, setNotice] = useState(location.state?.created ? 'Incident reported successfully.' : '');
  const [busyState, setBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [slaClock, setSlaClock] = useState(Date.now());
  const requestScope = useRef(createRequestScope());
  const readControllers = useRef(new Set());

  useEffect(() => {
    const timer = window.setInterval(() => setSlaClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const token = requestScope.current.start();
    const controller = new AbortController();
    readControllers.current.add(controller);
    const isCurrent = () => requestScope.current.isCurrent(token);
    setStateScopeKey(scopeKey);
    setIncident(null); setForm(null); setActivities([]); setActivityPage(1); setActivityPages(1);
    setTechnicians([]); setAssigneeId(''); setResolutionNotes(''); setError('');
    setNotice(location.state?.created ? 'Incident reported successfully.' : ''); setBusy(false);
    Promise.all([
      getIncident(id, { signal: controller.signal }),
      getIncidentActivity(id, { page: 1, pageSize: 20 }, { signal: controller.signal }),
    ]).then(([current, timeline]) => {
      if (isCurrent()) { setIncident(current); setForm({ title: current.title, description: current.description, category: current.category, priority: current.priority }); setAssigneeId(current.assignedTo?.id || ''); setActivities(timeline.activities); setActivityPages(timeline.pagination.totalPages); }
    }).catch((requestError) => { if (isCurrent() && requestError.code !== 'ERR_CANCELED') setError(requestError.response?.data?.message || 'Could not load this incident.'); })
      .finally(() => { if (isCurrent()) setBusy(false); });
    if (user.role === 'admin') listTechnicians({ signal: controller.signal }).then((list) => { if (isCurrent()) setTechnicians(list); }).catch((requestError) => { if (isCurrent() && requestError.code !== 'ERR_CANCELED') setError(requestError.response?.data?.message || 'Technicians could not be loaded.'); });
    return () => {
      controller.abort(); readControllers.current.delete(controller);
      for (const pending of readControllers.current) pending.abort();
      readControllers.current.clear();
      requestScope.current.invalidate(token);
    };
  }, [id, user.id, user.role, refreshKey, scopeKey, location.state?.created]);

  async function run(action) {
    const token = requestScope.current.current();
    if (!requestScope.current.isCurrent(token)) return;
    let controller;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await action();
      if (!requestScope.current.isCurrent(token)) return;
      setIncident(result.incident);
      setForm({ title: result.incident.title, description: result.incident.description, category: result.incident.category, priority: result.incident.priority });
      setAssigneeId(result.incident.assignedTo?.id || '');
      setNotice(result.activityRecorded === false ? 'Incident updated, but its activity entry could not be saved.' : result.notificationRecorded === false ? 'Incident updated, but one or more notifications could not be saved.' : 'Changes saved.');
      controller = new AbortController(); readControllers.current.add(controller);
      const timeline = await getIncidentActivity(id, { page: 1, pageSize: 20 }, { signal: controller.signal });
      readControllers.current.delete(controller); controller = undefined;
      if (!requestScope.current.isCurrent(token)) return;
      setActivities(timeline.activities); setActivityPages(timeline.pagination.totalPages); setActivityPage(1);
    } catch (requestError) {
      if (requestScope.current.isCurrent(token) && requestError.code !== 'ERR_CANCELED') setError(requestError.response?.data?.message || 'The change could not be saved.');
    } finally { if (controller) readControllers.current.delete(controller); if (requestScope.current.isCurrent(token)) setBusy(false); }
  }
  async function loadMoreActivity() {
    const token = requestScope.current.current();
    if (!requestScope.current.isCurrent(token)) return;
    const nextPage = activityPage + 1;
    const controller = new AbortController(); readControllers.current.add(controller);
    try { const result = await getIncidentActivity(id, { page: nextPage, pageSize: 20 }, { signal: controller.signal }); if (requestScope.current.isCurrent(token)) { setActivities((current) => [...current, ...result.activities]); setActivityPage(nextPage); setActivityPages(result.pagination.totalPages); } }
    catch (requestError) { if (requestScope.current.isCurrent(token) && requestError.code !== 'ERR_CANCELED') setError(requestError.response?.data?.message || 'Could not load more activity.'); }
    finally { readControllers.current.delete(controller); }
  }
  const visibleIncident = valueForScope(incidentState, stateScopeKey, scopeKey, null);
  const visibleForm = valueForScope(formState, stateScopeKey, scopeKey, null);
  const visibleError = valueForScope(errorState, stateScopeKey, scopeKey, '');
  const visibleNotice = valueForScope(noticeState, stateScopeKey, scopeKey, '');
  const visibleActivities = valueForScope(activitiesState, stateScopeKey, scopeKey, []);
  const visibleActivityPage = valueForScope(activityPageState, stateScopeKey, scopeKey, 1);
  const visibleActivityPages = valueForScope(activityPagesState, stateScopeKey, scopeKey, 1);
  const visibleBusy = valueForScope(busyState, stateScopeKey, scopeKey, false);
  const visibleAssigneeId = valueForScope(assigneeIdState, stateScopeKey, scopeKey, '');
  const visibleTechnicians = valueForScope(techniciansState, stateScopeKey, scopeKey, []);
  const visibleResolutionNotes = valueForScope(resolutionNotesState, stateScopeKey, scopeKey, '');
  if (visibleError && !visibleIncident) return <div className="workspace-alert" role="alert"><AlertCircle size={16} />{visibleError}<button type="button" onClick={() => setRefreshKey((value) => value + 1)}>Retry</button></div>;
  if (!visibleIncident || !visibleForm) return <div className="workspace-loading" role="status">Loading incident…</div>;

  const incident = visibleIncident;
  const form = visibleForm;
  const activities = visibleActivities;
  const activityPage = visibleActivityPage;
  const activityPages = visibleActivityPages;
  const busy = visibleBusy;
  const assigneeId = visibleAssigneeId;
  const technicians = visibleTechnicians;
  const resolutionNotes = visibleResolutionNotes;
  const isAdmin = user.role === 'admin';
  const isAssignee = user.role === 'technician' && incident.assignedTo?.id === user.id;
  const canEdit = incident.status !== 'closed' && (isAdmin || (user.role === 'reporter' && incident.reportedBy?.id === user.id && incident.status === 'reported' && !incident.assignedTo));
  const transition = (status, resolution) => run(() => changeIncidentStatus(id, { status, version: incident.version, ...(resolution ? { resolutionNotes } : {}) }));
  const slaRemaining = incident.slaDueAt ? new Date(incident.slaDueAt).getTime() - slaClock : null;
  const slaCountdown = slaRemaining == null ? 'Unavailable' : slaRemaining < 0 ? `${Math.floor(-slaRemaining / 60_000)} min past deadline` : `${Math.ceil(slaRemaining / 60_000)} min remaining`;

  return <div className="incident-detail-page">
    <Link className="workspace-back-link" to="/workspace"><ArrowLeft size={15} /> Incident queue</Link>
    <div className="detail-heading"><div><span className="workspace-eyebrow">{incident.referenceNumber}</span><h1>{incident.title}</h1><div className="detail-badges"><span className={`status-badge status-${incident.status}`}>{humanize(incident.status)}</span><span className={`priority-badge priority-${incident.priority}`}>{incident.priority} priority</span><span className="detail-category">{incident.category}</span></div></div>{isAdmin && incident.status !== 'closed' && <button className="secondary-action" onClick={() => setRefreshKey((value) => value + 1)}><RefreshCw size={14} /> Refresh</button>}</div>
    {visibleError && <div className="workspace-alert" role="alert"><AlertCircle size={16} />{visibleError}{visibleError.includes('changed since') && <button onClick={() => setRefreshKey((value) => value + 1)}>Refresh incident</button>}</div>}
    {visibleNotice && <div className="workspace-notice" role="status">{visibleNotice}</div>}
    <div className="detail-grid"><section className="detail-main-card">
      <div className="detail-section-heading"><div><span className="workspace-eyebrow">INCIDENT DETAILS</span><h2>What happened</h2></div>{canEdit && <button className="quiet-action" type="button" onClick={() => setForm((current) => ({ ...current, editing: !current.editing }))}>{form.editing ? 'Cancel edit' : 'Edit details'}</button>}</div>
      {form.editing && canEdit ? <form className="detail-edit-form" onSubmit={(event) => { event.preventDefault(); void run(() => updateIncident(id, { title: form.title, description: form.description, category: form.category, priority: form.priority, version: incident.version })); }}><label className="workspace-field">Title<input required minLength="4" maxLength="160" value={form.title} onChange={(event) => setForm((value) => ({ ...value, title: event.target.value }))} /></label><label className="workspace-field">Description<textarea required minLength="10" maxLength="10000" rows="6" value={form.description} onChange={(event) => setForm((value) => ({ ...value, description: event.target.value }))} /></label><div className="workspace-form-row"><label className="workspace-field">Category<select value={form.category} onChange={(event) => setForm((value) => ({ ...value, category: event.target.value }))}>{['hardware', 'software', 'network', 'security', 'access', 'other'].map((value) => <option key={value}>{value}</option>)}</select></label><label className="workspace-field">Priority<select value={form.priority} onChange={(event) => setForm((value) => ({ ...value, priority: event.target.value }))}>{['low', 'medium', 'high', 'critical'].map((value) => <option key={value}>{value}</option>)}</select></label></div><button className="primary-action" disabled={busy}><Save size={15} /> Save changes</button></form> : <><p className="incident-description">{incident.description}</p><div className="detail-meta"><div><small>REPORTED BY</small><span><UserRound size={14} /> {incident.reportedBy?.name || 'Unknown reporter'}</span></div><div><small>REPORTED</small><span><Clock3 size={14} /> {dateTime(incident.createdAt)}</span></div><div><small>LAST UPDATED</small><span><Clock3 size={14} /> {dateTime(incident.updatedAt)}</span></div></div></>}
      <section className="sla-detail-block"><span className="workspace-eyebrow">SERVICE LEVEL</span><div><span className={`sla-badge sla-${incident.slaStatus || 'unavailable'}`}>{humanize(incident.slaStatus || 'unavailable')}</span>{incident.slaOutcome && <span className="sla-outcome-label">Final outcome</span>}</div><dl><div><dt>Resolution target</dt><dd>{incident.slaTargetMinutes == null ? 'Unavailable' : `${incident.slaTargetMinutes / 60} elapsed hours`}</dd></div><div><dt>Deadline</dt><dd>{incident.slaDueAt ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(incident.slaDueAt)) + ' UTC' : 'Unavailable'}</dd></div><div><dt>{incident.slaOutcome ? 'Resolution outcome' : 'Time remaining'}</dt><dd>{incident.slaOutcome ? humanize(incident.slaOutcome) : slaCountdown}</dd></div></dl><p>The server determines SLA status; the countdown refreshes locally once per minute.</p></section>
      <div className="lifecycle-section"><span className="workspace-eyebrow">LIFECYCLE</span><div className="lifecycle-grid">{[['Assigned', incident.assignedAt], ['Work started', incident.startedAt], ['Resolved', incident.resolvedAt], ['Closed', incident.closedAt]].map(([label, value]) => <div key={label}><small>{label}</small><strong>{dateTime(value)}</strong></div>)}</div></div>
      {incident.resolutionNotes && <div className="resolution-block"><span className="workspace-eyebrow">RESOLUTION NOTES</span><p>{incident.resolutionNotes}</p></div>}
    </section><aside className="detail-side-column"><section className="detail-side-card"><span className="workspace-eyebrow">OWNERSHIP</span><div className="owner-row"><span className="owner-icon"><UserRound size={16} /></span><div><small>Reporter</small><strong>{incident.reportedBy?.name || 'Unknown'}</strong></div></div><div className="owner-row"><span className="owner-icon"><ShieldCheck size={16} /></span><div><small>Assigned technician</small><strong>{incident.assignedTo?.name || 'Not assigned'}</strong></div></div>
      {isAdmin && incident.status !== 'resolved' && incident.status !== 'closed' && <form className="assign-form" onSubmit={(event) => { event.preventDefault(); void run(() => assignIncident(id, { assigneeId, version: incident.version })); }}><label className="workspace-field">Assign to<select required value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}><option value="">Choose technician</option>{technicians.filter((item) => item.isActive).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button className="secondary-action" disabled={!assigneeId || busy}>{busy ? 'Saving…' : incident.assignedTo ? 'Save assignment' : 'Assign incident'}</button></form>}</section>
      {incident.status !== 'closed' && <section className="detail-side-card"><span className="workspace-eyebrow">AVAILABLE ACTIONS</span>{(isAdmin || isAssignee) && incident.status === 'assigned' && <button className="primary-action action-full" disabled={busy} onClick={() => void transition('in_progress')}>{busy ? 'Updating…' : 'Start work'}</button>}{(isAdmin || isAssignee) && incident.status === 'in_progress' && <><label className="workspace-field">Resolution notes<textarea rows="4" minLength="10" maxLength="4000" value={resolutionNotes} onChange={(event) => setResolutionNotes(event.target.value)} placeholder="Summarize the fix and outcome" /></label><button className="primary-action action-full" disabled={busy || resolutionNotes.trim().length < 10} onClick={() => void transition('resolved', true)}>Mark resolved</button></>}{isAdmin && incident.status === 'resolved' && <button className="primary-action action-full" disabled={busy} onClick={() => void transition('closed')}>Close incident</button>}{incident.status === 'reported' && <p className="action-hint">An administrator must assign this report before work can begin.</p>}{incident.status === 'resolved' && !isAdmin && <p className="action-hint">Waiting for an administrator to close this incident.</p>}</section>}</aside></div>
    <IncidentDiscussion key={makeScopeKey(id, user.id, user.role, isAdmin || isAssignee, incident.status === 'closed')} incident={incident} user={user} />
    <section className="activity-card"><div className="detail-section-heading"><div><span className="workspace-eyebrow">AUDIT HISTORY</span><h2>Activity</h2></div><span className="activity-count">{activities.length} recent events</span></div>{activities.length ? <ol className="activity-list">{activities.map((item) => <li key={item.id}><span className="activity-dot" /><div><strong>{actionName(item.action)}</strong><p>{item.actor?.name || 'A team member'}{item.newValue && item.action.includes('assigned') ? ` was assigned (${item.newValue})` : ''}</p><time dateTime={item.createdAt}>{dateTime(item.createdAt)}</time></div></li>)}</ol> : <p className="action-hint">No activity has been recorded yet.</p>}{activityPage < activityPages && <button className="secondary-action" onClick={() => void loadMoreActivity()}><LoaderCircle size={14} /> Load older activity</button>}</section>
  </div>;
}
