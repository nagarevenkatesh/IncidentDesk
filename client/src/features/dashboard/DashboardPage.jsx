import { Activity, AlertCircle, ArrowRight, BarChart3, CirclePlus, Clock3, RefreshCw, ShieldAlert, UserRound, UsersRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { loadDashboard } from '../../services/dashboardService.js';
import { DistributionChart, TrendChart, WorkloadChart } from './DashboardCharts.jsx';

const dateTime = (value) => value ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value)) : '—';
const humanize = (value = '') => value.replaceAll('_', ' ');
const actionTitle = (action) => ({ incident_created: 'Incident reported', incident_updated: 'Details updated', technician_assigned: 'Technician assigned', technician_reassigned: 'Incident reassigned', status_changed: 'Status changed', incident_resolved: 'Incident resolved', incident_closed: 'Incident closed' })[action] || humanize(action);

function resolutionTime(hours) {
  if (hours == null) return '—';
  if (hours < 24) return `${hours.toFixed(1)} hrs`;
  return `${(hours / 24).toFixed(1)} days`;
}

function MetricCard({ label, value, detail, icon: Icon, tone = 'teal' }) {
  return <article className={`metric-card metric-${tone}`}><div className="metric-icon"><Icon size={17} /></div><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function IncidentRows({ title, incidents, empty, link }) {
  return <section className="dashboard-panel dashboard-list-panel">
    <div className="dashboard-panel-heading"><h2>{title}</h2><Link to={link}>View incidents <ArrowRight size={13} /></Link></div>
    {incidents.length ? <div className="dashboard-incident-list">{incidents.map((incident) => <Link className="dashboard-incident-row" key={incident.id} to={`/workspace/incidents/${incident.id}`}><span className={`queue-priority priority-${incident.priority}`} /><span className="dashboard-incident-copy"><small>{incident.referenceNumber} · {incident.priority}</small><strong>{incident.title}</strong></span><span className={`status-badge status-${incident.status}`}>{humanize(incident.status)}</span><time>{dateTime(incident.updatedAt)}</time></Link>)}</div> : <p className="dashboard-empty-line">{empty}</p>}
  </section>;
}

function SlaSummary({ summary, isReporter, hasSlaData }) {
  if (isReporter && !hasSlaData) {
    return <section className="dashboard-sla-empty" aria-label="Service level agreement summary"><div><ShieldAlert size={16} /><div><strong>No SLA data yet</strong><p>SLA status appears when your incidents have an active deadline or a completed outcome.</p></div></div></section>;
  }
  return <div className="metric-grid dashboard-sla-metrics">
    <MetricCard label="SLA compliance" value={summary.sla.complianceRate == null ? '—' : `${summary.sla.complianceRate.toFixed(1)}%`} detail={summary.sla.completedWithOutcome ? `${summary.sla.completedWithOutcome} completed outcomes in range` : 'No completed SLA outcomes in range'} icon={ShieldAlert} tone="green" />
    <MetricCard label="Active SLA breaches" value={summary.sla.activeBreached} detail="Visible incidents past deadline" icon={AlertCircle} tone="red" />
    <MetricCard label="Approaching deadline" value={summary.sla.approachingDeadline} detail="25% or less of target remains" icon={Clock3} tone="amber" />
    <MetricCard label="Met SLA" value={summary.sla.completedMet} detail="Resolved within target in range" icon={Activity} tone="blue" />
  </div>;
}

export function DashboardPage() {
  const { user } = useAuth();
  const [range, setRange] = useState('30d');
  const [data, setData] = useState(null);
  const [dataUserId, setDataUserId] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [loadedAt, setLoadedAt] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    loadDashboard(range, user.id)
      .then((result) => { if (active) { setData(result); setDataUserId(user.id); setLoadedAt(new Date()); } })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message || 'Dashboard data could not be loaded. Try refreshing.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [range, refresh, user.id]);

  const isAdmin = user.role === 'admin';
  const isTechnician = user.role === 'technician';
  const isReporter = user.role === 'reporter';
  const visibleData = dataUserId === user.id ? data : null;
  const summary = visibleData?.summary;
  const recentIncidents = visibleData?.recentIncidents ?? [];
  const recentActivity = visibleData?.recentActivity ?? [];
  const workItems = isAdmin ? visibleData?.queues?.unassigned ?? [] : isTechnician ? visibleData?.queues?.assignedToMe ?? [] : recentIncidents;
  const queueTitle = isAdmin ? 'Unassigned priority queue' : isTechnician ? 'Assigned work queue' : 'My latest incidents';
  const queueLink = isAdmin ? '/workspace/incidents?unassigned=true' : isTechnician ? '/workspace/incidents?mine=assigned' : '/workspace/incidents?mine=reported';
  const sla = summary?.sla;
  const hasSlaData = Boolean(sla && (sla.activeBreached > 0 || sla.approachingDeadline > 0 || sla.activeOnTrack > 0 || sla.completedWithOutcome > 0));
  const hasNoReportedIncidents = isReporter && summary?.reported?.total === 0;
  const showReporterEmptyState = hasNoReportedIncidents && !loading && !error;

  return <div className="dashboard-page">
    <div className="dashboard-heading">
      <div><span className="workspace-eyebrow">OVERVIEW</span><h1>{isAdmin ? 'Operations dashboard' : isTechnician ? 'My work dashboard' : 'My incident dashboard'}</h1><p>{isAdmin ? 'A current view of incident activity and team workload.' : isTechnician ? 'Your assigned work and reported incidents in one place.' : 'Track the incidents you have reported and their latest updates.'}</p></div>
      <div className="dashboard-controls"><label className="dashboard-range-label">Analytics range<select aria-label="Analytics date range" value={range} onChange={(event) => setRange(event.target.value)}><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="90d">Last 90 days</option></select></label><button className="dashboard-refresh" type="button" onClick={() => setRefresh((value) => value + 1)} disabled={loading}><RefreshCw size={14} className={loading ? 'refreshing' : ''} /> Refresh</button></div>
    </div>
    {visibleData && <div className="dashboard-range-note">Trend and resolution metrics: {visibleData.range.start} – {visibleData.range.end} UTC · Current-state cards and distributions include all currently visible incidents.</div>}
    {error && <div className="workspace-alert" role="alert"><AlertCircle size={16} />{error}</div>}
    {loading && !visibleData ? <div className="dashboard-loading" role="status"><span /><span /><span /><span /><span /><span /></div> : visibleData && <>
      {isAdmin ? <>
        <div className="metric-grid metric-grid-admin"><MetricCard label="Total incidents" value={summary.total} detail="Current visible inventory" icon={BarChart3} /><MetricCard label="Active incidents" value={summary.active} detail="Reported, assigned or in progress" icon={Activity} tone="blue" /><MetricCard label="Unassigned" value={summary.unassigned} detail="Awaiting technician assignment" icon={UserRound} tone="amber" /><MetricCard label="Critical active" value={summary.criticalActive} detail="Needs close attention" icon={ShieldAlert} tone="red" /><MetricCard label="Resolved" value={summary.resolved} detail="Current resolved status" icon={Clock3} tone="green" /><MetricCard label="Closed" value={summary.closed} detail="Current closed status" icon={ShieldAlert} /></div>
        <div className="dashboard-kpi-strip"><div><span>Average resolution</span><strong>{resolutionTime(summary.averageResolutionHours)}</strong><small>{summary.resolutionSamples} resolution events in range</small></div><div><span>Resolution rate</span><strong>{summary.resolutionRate.toFixed(1)}%</strong><small>{summary.resolutionCohortCreated} incidents created in range; completed as of now</small></div></div>
      </> : isTechnician ? <div className="metric-grid"><MetricCard label="My assigned" value={summary.assigned.total} detail="All-time assigned work" icon={UsersRound} /><MetricCard label="Awaiting work" value={summary.assigned.awaitingWork} detail="Assigned, not started" icon={Clock3} tone="blue" /><MetricCard label="In progress" value={summary.assigned.inProgress} detail="Currently being worked" icon={Activity} tone="teal" /><MetricCard label="Critical assigned" value={summary.assigned.criticalActive} detail="Active critical work" icon={ShieldAlert} tone="red" /><MetricCard label="Resolved assigned" value={summary.assigned.resolved} detail="Work you have resolved" icon={ShieldAlert} tone="green" /><MetricCard label="My reports" value={summary.reported.total} detail="Incidents you reported" icon={CirclePlus} tone="amber" /></div> : <div className="metric-grid metric-grid-reporter"><MetricCard label="My reported" value={summary.reported.total} detail="All incidents you reported" icon={CirclePlus} /><MetricCard label="Active" value={summary.reported.active} detail="Reported, assigned or in progress" icon={Activity} tone="blue" /><MetricCard label="Resolved" value={summary.reported.resolved} detail="Marked resolved" icon={Clock3} tone="green" /><MetricCard label="Closed" value={summary.reported.closed} detail="Completed and closed" icon={ShieldAlert} /></div>}

      {(!hasNoReportedIncidents || (!loading && !error)) && <SlaSummary summary={summary} isReporter={isReporter} hasSlaData={hasSlaData} />}

      {showReporterEmptyState ? <section className="reporter-empty-state">
        <div className="reporter-empty-icon"><CirclePlus size={22} /></div>
        <span className="workspace-eyebrow">YOUR INCIDENTS</span>
        <h2>No incidents reported yet.</h2>
        <p>Report a technical issue to give your team a clear place to track updates, ownership and resolution.</p>
        <div className="reporter-empty-actions"><Link className="primary-action" to="/workspace/incidents/new"><CirclePlus size={15} /> Report your first incident</Link><Link className="quiet-action" to="/workspace/incidents?mine=reported">View my incidents</Link></div>
      </section> : hasNoReportedIncidents ? !error && <div className="dashboard-refresh-state" role="status">Refreshing your incident summary…</div> : <>
        <div className="dashboard-chart-grid"><section className="dashboard-panel dashboard-trend-panel"><div className="dashboard-panel-heading"><div><span className="dashboard-panel-kicker">EVENT DATE · UTC</span><h2>Incident activity</h2></div><span className="dashboard-range-chip">{visibleData.range.key}</span></div><TrendChart trends={visibleData.trends} /></section>{isAdmin ? <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><span className="dashboard-panel-kicker">CURRENT SNAPSHOT</span><h2>Priority distribution</h2></div></div><DistributionChart title="Incident priority" items={visibleData.distribution.priorities} palette="priority" /></section> : <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><span className="dashboard-panel-kicker">CURRENT SNAPSHOT</span><h2>Status distribution</h2></div></div><DistributionChart title="Incident status" items={visibleData.distribution.statuses} palette="status" /></section>}</div>
        {isAdmin && <div className="dashboard-chart-grid dashboard-secondary-charts"><section className="dashboard-panel"><div className="dashboard-panel-heading"><div><span className="dashboard-panel-kicker">CURRENT SNAPSHOT</span><h2>Status distribution</h2></div></div><DistributionChart title="Incident status" items={visibleData.distribution.statuses} palette="status" /></section><section className="dashboard-panel"><div className="dashboard-panel-heading"><div><span className="dashboard-panel-kicker">CURRENT SNAPSHOT</span><h2>Category distribution</h2></div></div><DistributionChart title="Incident category" items={visibleData.distribution.categories} palette="category" /></section></div>}
        {isAdmin && <section className="dashboard-panel dashboard-workload"><div className="dashboard-panel-heading"><div><span className="dashboard-panel-kicker">ASSIGNED INCIDENTS · CURRENT SNAPSHOT</span><h2>Technician workload</h2></div><span className="dashboard-subtle">Active assignments by technician</span></div><WorkloadChart technicians={visibleData.technicianWorkload} /></section>}
        <IncidentRows title="SLA attention queue" incidents={visibleData.queues.slaAttention} empty="No visible active incidents are at risk or breached." link="/workspace/incidents?slaStatus=attention" />
        <div className="dashboard-lower-grid"><IncidentRows title={queueTitle} incidents={workItems} empty={isAdmin ? 'No active unassigned incidents.' : isTechnician ? 'No active incidents are assigned to you.' : 'You have not reported any incidents yet.'} link={queueLink} /><section className="dashboard-panel"><div className="dashboard-panel-heading"><h2>Recent activity</h2><span className="dashboard-subtle">Latest 8</span></div>{recentActivity.length ? <ol className="dashboard-activity-list">{recentActivity.map((item) => <li key={item.id}><span className="dashboard-activity-mark"><Activity size={13} /></span><div><strong>{actionTitle(item.action)}</strong><Link to={`/workspace/incidents/${item.incident.id}`}>{item.incident.referenceNumber} · {item.incident.title}</Link><small>{item.actor?.name || 'Team member'} · {dateTime(item.createdAt)}</small></div></li>)}</ol> : <p className="dashboard-empty-line">No recent activity is available in your visible incident history.</p>}</section></div>
        {(isAdmin || isTechnician) && <div className="dashboard-quick-actions">{isAdmin && <><Link className="dashboard-quick-card" to="/workspace/incidents?unassigned=true"><span className="quick-icon quick-amber"><UserRound size={17} /></span><span><strong>Review unassigned</strong><small>{summary.unassigned} awaiting ownership</small></span><ArrowRight size={14} /></Link><Link className="dashboard-quick-card" to="/workspace/incidents?priority=critical&active=true"><span className="quick-icon quick-red"><ShieldAlert size={17} /></span><span><strong>Critical active work</strong><small>{summary.criticalActive} need attention</small></span><ArrowRight size={14} /></Link><Link className="dashboard-quick-card" to="/workspace/users"><span className="quick-icon quick-blue"><UsersRound size={17} /></span><span><strong>Manage users</strong><small>Roles and account access</small></span><ArrowRight size={14} /></Link></>}{isTechnician && <Link className="dashboard-quick-card" to="/workspace/incidents?mine=assigned"><span className="quick-icon quick-blue"><UsersRound size={17} /></span><span><strong>View my assigned work</strong><small>{summary.assigned.active} active assignments</small></span><ArrowRight size={14} /></Link>}</div>}
        {loadedAt && <p className="dashboard-updated">Updated {dateTime(loadedAt)}</p>}
      </>}
    </>}
  </div>;
}
