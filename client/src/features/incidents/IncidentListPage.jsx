import { AlertCircle, ArrowUp, ChevronLeft, ChevronRight, CirclePlus, Download, LoaderCircle, Search, SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { exportIncidents, listIncidents } from '../../services/incidentService.js';
import { listTechnicians } from '../../services/userService.js';

const statuses = ['reported', 'assigned', 'in_progress', 'resolved', 'closed'];
const priorities = ['low', 'medium', 'high', 'critical'];
const categories = ['hardware', 'software', 'network', 'security', 'access', 'other'];
const display = (value = '') => value.replaceAll('_', ' ');
const date = (value) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(value));
const slaLabel = (value = '') => value.replaceAll('_', ' ');
function slaTime(incident) {
  if (['met', 'missed'].includes(incident.slaStatus)) return `${slaLabel(incident.slaStatus)} · ${date(incident.slaDueAt)}`;
  if (incident.slaRemainingMinutes == null) return 'Unavailable';
  return incident.slaStatus === 'breached' ? `${incident.slaOverdueMinutes} min overdue` : `${incident.slaRemainingMinutes} min left`;
}

export function IncidentListPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [resultState, setResultState] = useState({ key: '', data: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [technicians, setTechnicians] = useState([]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const page = Number(searchParams.get('page') || 1);
  const filters = { status: searchParams.get('status') || '', priority: searchParams.get('priority') || '', category: searchParams.get('category') || '' };
  const mine = searchParams.get('mine') || undefined;
  const assigneeId = searchParams.get('assigneeId') || undefined;
  const activeOnly = searchParams.get('active') === 'true';
  const unassignedOnly = searchParams.get('unassigned') === 'true';
  const slaStatus = searchParams.get('slaStatus') || '';
  const requestKey = searchParams.toString();
  const data = resultState.key === requestKey ? resultState.data : null;
  const hasFilters = Boolean(searchParams.get('search') || filters.status || filters.priority || filters.category || slaStatus || assigneeId || activeOnly || unassignedOnly);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setResultState({ key: '', data: null });
    listIncidents({ page, pageSize: 12, mine, assigneeId, active: activeOnly ? 'true' : undefined, unassigned: unassignedOnly ? 'true' : undefined, slaStatus: slaStatus || undefined, search: searchParams.get('search') || undefined, status: filters.status || undefined, priority: filters.priority || undefined, category: filters.category || undefined, sort: searchParams.get('sort') || 'updatedAt', direction: searchParams.get('direction') || 'desc' })
      .then((result) => { if (alive) { setResultState({ key: requestKey, data: result }); setError(''); } })
      .catch((requestError) => { if (alive) setError(requestError.response?.data?.message || 'Could not load incidents. Please try again.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [requestKey]);

  useEffect(() => { if (user.role === 'admin') listTechnicians().then(setTechnicians).catch(() => setTechnicians([])); }, [user.role]);

  function update(key, value) {
    const next = new URLSearchParams(searchParams);
    value ? next.set(key, value) : next.delete(key);
    next.delete('page');
    setSearchParams(next);
  }
  function submitSearch(event) { event.preventDefault(); update('search', search.trim()); }
  function goPage(value) { const next = new URLSearchParams(searchParams); value > 1 ? next.set('page', String(value)) : next.delete('page'); setSearchParams(next); }
  function clearFilters() {
    const next = new URLSearchParams(searchParams);
    for (const key of ['search', 'status', 'priority', 'category', 'slaStatus', 'assigneeId', 'active', 'unassigned', 'page']) next.delete(key);
    setSearch('');
    setSearchParams(next);
  }
  async function downloadCsv() {
    setExporting(true); setExportError('');
    try { await exportIncidents({ mine, assigneeId, active: activeOnly ? 'true' : undefined, unassigned: unassignedOnly ? 'true' : undefined, slaStatus: slaStatus || undefined, search: searchParams.get('search') || undefined, status: filters.status || undefined, priority: filters.priority || undefined, category: filters.category || undefined, sort: searchParams.get('sort') || 'updatedAt', direction: searchParams.get('direction') || 'desc' }); }
    catch (requestError) {
      let message = requestError.response?.data?.message;
      if (!message && requestError.response?.data instanceof Blob) {
        try { message = JSON.parse(await requestError.response.data.text()).message; } catch { /* use fallback below */ }
      }
      setExportError(message || 'CSV export failed. Try narrowing the selected filters.');
    }
    finally { setExporting(false); }
  }

  return <div className="incident-page">
    <div className="page-heading"><div><span className="workspace-eyebrow">INCIDENTS</span><h1>Incident queue</h1><p>Review reported issues and follow work through resolution.</p></div><div className="incident-heading-actions"><button className="secondary-action" type="button" onClick={() => void downloadCsv()} disabled={exporting}>{exporting ? <LoaderCircle size={15} /> : <Download size={15} />}{exporting ? 'Preparing CSV…' : 'Export CSV'}</button><Link className="primary-action" to="/workspace/incidents/new"><CirclePlus size={17} /> Report incident</Link></div></div>
    <div className="incident-toolbar"><form className="incident-search" onSubmit={submitSearch}><Search size={16} /><input aria-label="Search incidents" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search reference or title" /><button type="submit">Search</button></form><span className="filter-label"><SlidersHorizontal size={15} /> Filters</span><select aria-label="Filter status" value={filters.status} onChange={(event) => update('status', event.target.value)}><option value="">All statuses</option>{statuses.map((item) => <option key={item} value={item}>{display(item)}</option>)}</select><select aria-label="Filter priority" value={filters.priority} onChange={(event) => update('priority', event.target.value)}><option value="">All priorities</option>{priorities.map((item) => <option key={item} value={item}>{item}</option>)}</select><select aria-label="Filter category" value={filters.category} onChange={(event) => update('category', event.target.value)}><option value="">All categories</option>{categories.map((item) => <option key={item} value={item}>{item}</option>)}</select><select aria-label="Filter SLA status" value={slaStatus} onChange={(event) => update('slaStatus', event.target.value)}><option value="">All SLA states</option>{['on_track', 'at_risk', 'breached', 'met', 'missed'].map((item) => <option key={item} value={item}>{slaLabel(item)}</option>)}</select>{user.role === 'admin' && <select aria-label="Filter assigned technician" value={assigneeId || ''} onChange={(event) => update('assigneeId', event.target.value)}><option value="">All technicians</option>{technicians.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select>}<select aria-label="Sort incidents" value={searchParams.get('sort') || 'updatedAt'} onChange={(event) => update('sort', event.target.value)}><option value="updatedAt">Recently updated</option><option value="createdAt">Date reported</option><option value="priority">Priority</option><option value="referenceNumber">Reference</option></select></div>
    {error && <div className="workspace-alert" role="alert"><AlertCircle size={16} />{error}</div>}
    {exportError && <div className="workspace-alert" role="alert"><AlertCircle size={16} />{exportError}</div>}
    <div className="incident-table-card">
      {loading ? <div className="workspace-loading" role="status">Loading incidents…</div> : data?.incidents.length ? <><div className="incident-table-wrap"><table className="incident-table"><thead><tr><th>Incident</th><th>Priority</th><th>Status</th><th>SLA</th><th>Category</th><th>Reporter</th><th>Assigned to</th><th>Updated</th></tr></thead><tbody>{data.incidents.map((incident) => <tr key={incident.id}><td><Link className="incident-title-link" to={`/workspace/incidents/${incident.id}`}><small>{incident.referenceNumber}</small><strong>{incident.title}</strong></Link></td><td><span className={`priority-badge priority-${incident.priority}`}>{incident.priority}</span></td><td><span className={`status-badge status-${incident.status}`}>{display(incident.status)}</span></td><td><span className={`sla-badge sla-${incident.slaStatus || 'unavailable'}`}>{slaLabel(incident.slaStatus || 'unavailable')}</span><small className="sla-time-label">{slaTime(incident)}</small></td><td className="capitalize">{incident.category}</td><td>{incident.reportedBy?.name || '—'}</td><td>{incident.assignedTo?.name || 'Unassigned'}</td><td>{date(incident.updatedAt)}</td></tr>)}</tbody></table></div><div className="table-footer"><span>{data.pagination.total} incident{data.pagination.total === 1 ? '' : 's'} · page {data.pagination.page} of {Math.max(1, data.pagination.totalPages)}</span><div><button aria-label="Previous page" disabled={page <= 1} onClick={() => goPage(page - 1)}><ChevronLeft size={16} /></button><button aria-label="Next page" disabled={page >= data.pagination.totalPages} onClick={() => goPage(page + 1)}><ChevronRight size={16} /></button></div></div></> : data ? <div className={`incident-empty ${hasFilters ? 'incident-empty-filtered' : ''}`}><span><ArrowUp size={17} /></span><h2>{hasFilters ? 'No matching incidents' : 'Nothing in the queue yet'}</h2>{hasFilters ? <><p>Try adjusting your search or filters, or clear them to see more incidents.</p><button className="secondary-action" type="button" onClick={clearFilters}>Clear filters</button></> : <><p>Report an incident to give your team a clear place to start.</p><Link className="primary-action" to="/workspace/incidents/new"><CirclePlus size={16} /> Report incident</Link></>}</div> : <div className="workspace-loading" role="status">Incident results are unavailable.</div>}
    </div>
  </div>;
}
