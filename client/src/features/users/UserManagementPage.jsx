import { AlertCircle, ChevronLeft, ChevronRight, Search, ShieldCheck, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { listUsers, updateUserRole, updateUserStatus } from '../../services/userService.js';

export function UserManagementPage() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let alive = true; setLoading(true);
    listUsers({ page, pageSize: 20, search: query || undefined }).then((result) => { if (alive) { setUsers(result.users); setTotalPages(Math.max(1, result.pagination.totalPages)); setError(''); } }).catch((requestError) => { if (alive) setError(requestError.response?.data?.message || 'Could not load users.'); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [query, page, refresh]);
  async function changeUser(user, change) {
    const label = change.role ? `change ${user.name}'s role to ${change.role}` : `${change.isActive ? 'activate' : 'deactivate'} ${user.name}'s account`;
    if (!window.confirm(`Are you sure you want to ${label}?`)) return;
    setBusy(user.id); setError(''); setNotice('');
    try { if (change.role) await updateUserRole(user.id, change.role); else await updateUserStatus(user.id, change.isActive); setNotice(`Updated ${user.name}.`); setRefresh((value) => value + 1); }
    catch (requestError) { setError(requestError.response?.data?.message || 'The user could not be updated.'); }
    finally { setBusy(''); }
  }
  return <div className="incident-page"><div className="page-heading"><div><span className="workspace-eyebrow">ADMINISTRATION</span><h1>User management</h1><p>Manage account roles and active access for your team.</p></div></div><form className="incident-search user-search" onSubmit={(event) => { event.preventDefault(); setPage(1); setQuery(search.trim()); }}><Search size={16} /><input aria-label="Search users" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name or email" /><button type="submit">Search</button></form>{error && <div className="workspace-alert" role="alert"><AlertCircle size={16} />{error}</div>}{notice && <div className="workspace-notice" role="status">{notice}</div>}<div className="incident-table-card">{loading ? <div className="workspace-loading" role="status">Loading users…</div> : <div className="incident-table-wrap"><table className="incident-table user-table"><thead><tr><th>User</th><th>Role</th><th>Account status</th><th>Change role</th><th>Access</th></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td><span className="user-cell"><span className="owner-icon"><UserRound size={15} /></span><span><strong>{user.name}</strong><small>{user.email}</small></span></span></td><td><span className="role-label"><ShieldCheck size={14} /> {user.role}</span></td><td><span className={`status-badge ${user.isActive ? 'status-active' : 'status-closed'}`}>{user.isActive ? 'Active' : 'Inactive'}</span></td><td><select aria-label={`Role for ${user.name}`} value={user.role} disabled={busy === user.id} onChange={(event) => void changeUser(user, { role: event.target.value })}>{['reporter', 'technician', 'admin'].map((role) => <option key={role}>{role}</option>)}</select></td><td><button className="quiet-action" disabled={busy === user.id} onClick={() => void changeUser(user, { isActive: !user.isActive })}>{busy === user.id ? 'Saving…' : user.isActive ? 'Deactivate' : 'Activate'}</button></td></tr>)}</tbody></table>{users.length === 0 && <div className="incident-empty"><h2>No users found</h2><p>Try a different search term.</p></div>}<div className="table-footer"><span>Page {page} of {totalPages}</span><div><button aria-label="Previous user page" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}><ChevronLeft size={16} /></button><button aria-label="Next user page" disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}><ChevronRight size={16} /></button></div></div></div>}</div><p className="admin-note">Admins cannot remove or deactivate the last active administrator. Technicians with unresolved assigned incidents must be reassigned before role or account changes.</p></div>;
}
