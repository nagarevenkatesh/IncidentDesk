import { Globe2, LoaderCircle, LockKeyhole, MessageSquare, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createIncidentComment, getIncidentComments } from '../../services/incidentService.js';
import { createRequestScope, makeScopeKey, valueForScope } from './requestScope.js';

const PAGE_SIZE = 20;
const dateTime = (value) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const roleName = (value = '') => value.replaceAll('_', ' ');
const emptyState = (scopeKey = null) => ({ scopeKey, comments: [], page: 1, totalPages: 1, body: '', visibility: 'public', loading: true, posting: false, error: '' });

export function IncidentDiscussion({ incident, user }) {
  const incidentId = incident.id;
  const isAssignedTechnician = user.role === 'technician' && incident.assignedTo?.id === user.id;
  const canWriteInternal = user.role === 'admin' || isAssignedTechnician;
  const isClosed = incident.status === 'closed';
  const scopeKey = makeScopeKey(incidentId, user.id, user.role, canWriteInternal, isClosed);
  const [resource, setResource] = useState(() => emptyState());
  const requests = useRef(createRequestScope());
  const controllers = useRef(new Set());
  const submitLock = useRef(null);
  const current = valueForScope(resource, resource.scopeKey, scopeKey, emptyState(scopeKey));

  useEffect(() => {
    const token = requests.current.start();
    const controller = new AbortController();
    controllers.current.add(controller);
    submitLock.current = { token, locked: false };
    setResource(emptyState(scopeKey));
    getIncidentComments(incidentId, { page: 1, pageSize: PAGE_SIZE, signal: controller.signal }).then((result) => {
      if (requests.current.isCurrent(token)) setResource({ ...emptyState(scopeKey), comments: result.comments, page: 1, totalPages: result.pagination.totalPages, loading: false });
    }).catch((requestError) => {
      if (requests.current.isCurrent(token) && requestError.code !== 'ERR_CANCELED') setResource({ ...emptyState(scopeKey), loading: false, error: requestError.response?.data?.message || 'Comments could not be loaded.' });
    }).finally(() => {
      controllers.current.delete(controller);
    });
    return () => {
      requests.current.invalidate(token);
      for (const pending of controllers.current) pending.abort();
      controllers.current.clear();
      if (submitLock.current?.token === token) submitLock.current = null;
    };
  }, [incidentId, scopeKey]);

  async function loadMore() {
    const token = requests.current.current();
    if (!requests.current.isCurrent(token) || current.loading || current.page >= current.totalPages) return;
    const nextPage = current.page + 1;
    const controller = new AbortController();
    controllers.current.add(controller);
    setResource((state) => state.scopeKey === scopeKey ? { ...state, loading: true, error: '' } : state);
    try {
      const result = await getIncidentComments(incidentId, { page: nextPage, pageSize: PAGE_SIZE, signal: controller.signal });
      if (!requests.current.isCurrent(token)) return;
      setResource((state) => {
        if (state.scopeKey !== scopeKey) return state;
        const merged = [...state.comments, ...result.comments];
        const unique = [...new Map(merged.map((comment) => [comment.id, comment])).values()];
        unique.sort((left, right) => new Date(left.createdAt) - new Date(right.createdAt) || left.id.localeCompare(right.id));
        return { ...state, comments: unique, page: nextPage, totalPages: result.pagination.totalPages, loading: false };
      });
    } catch (requestError) {
      if (requests.current.isCurrent(token) && requestError.code !== 'ERR_CANCELED') setResource((state) => state.scopeKey === scopeKey ? { ...state, loading: false, error: requestError.response?.data?.message || 'More comments could not be loaded.' } : state);
    } finally { controllers.current.delete(controller); }
  }

  async function submit(event) {
    event.preventDefault();
    const token = requests.current.current();
    const lock = submitLock.current;
    const body = current.body.trim();
    if (!requests.current.isCurrent(token) || lock?.token !== token || lock.locked || !body || body.length > 2000 || isClosed) return;
    lock.locked = true;
    setResource((state) => state.scopeKey === scopeKey ? { ...state, posting: true, error: '' } : state);
    try {
      const result = await createIncidentComment(incidentId, { body, visibility: current.visibility });
      if (requests.current.isCurrent(token)) setResource((state) => {
        if (state.scopeKey !== scopeKey) return state;
        const comments = [...state.comments, result.comment].sort((left, right) => new Date(left.createdAt) - new Date(right.createdAt) || left.id.localeCompare(right.id));
        return { ...state, comments, body: '', posting: false };
      });
    } catch (requestError) {
      if (requests.current.isCurrent(token)) setResource((state) => state.scopeKey === scopeKey ? { ...state, posting: false, error: requestError.response?.data?.message || 'The comment could not be posted.' } : state);
    } finally { lock.locked = false; }
  }

  return <section className="incident-discussion" aria-labelledby="incident-discussion-heading">
    <header className="discussion-heading"><div><span className="workspace-eyebrow">TEAM CONVERSATION</span><h2 id="incident-discussion-heading">Discussion</h2></div><span className="discussion-count"><MessageSquare size={14} /> {current.comments.length}{current.totalPages > current.page ? '+' : ''} shown</span></header>
    {current.error && <p className="discussion-error" role="alert">{current.error}</p>}
    {current.loading && current.comments.length === 0 ? <p className="discussion-state" role="status"><LoaderCircle size={15} /> Loading discussion…</p> : current.comments.length ? <ol className="discussion-timeline">{current.comments.map((comment) => <li className={`discussion-comment discussion-${comment.visibility}`} key={comment.id}><span className="discussion-avatar" aria-hidden="true">{comment.author?.name?.trim().charAt(0)?.toUpperCase() || '?'}</span><article><header><div><strong>{comment.author?.name || 'Former team member'}</strong><span className="discussion-role">{roleName(comment.author?.role || 'member')}</span></div><time dateTime={comment.createdAt}>{dateTime(comment.createdAt)}</time></header><p className="discussion-visibility">{comment.visibility === 'internal' ? <><LockKeyhole size={12} /> Internal note</> : <><Globe2 size={12} /> Public comment</>}</p><p className="discussion-body">{comment.body}</p></article></li>)}</ol> : !current.error && <p className="discussion-state">No comments yet. Start the discussion with an update.</p>}
    {current.page < current.totalPages && <button className="secondary-action discussion-load-more" type="button" disabled={current.loading} onClick={() => void loadMore()}>{current.loading ? <LoaderCircle size={14} /> : null} Load more comments</button>}
    {isClosed ? <p className="discussion-closed" role="status">This incident is closed. Discussion is read-only.</p> : <form className="discussion-composer" onSubmit={(event) => void submit(event)}><label className="workspace-field" htmlFor={`comment-body-${incidentId}`}>Add to the discussion</label><textarea id={`comment-body-${incidentId}`} rows="4" maxLength="2000" value={current.body} onChange={(event) => setResource((state) => state.scopeKey === scopeKey ? { ...state, body: event.target.value } : state)} placeholder="Share a clear update with the incident team…" aria-describedby={`comment-count-${incidentId}`} /><div className="discussion-compose-footer"><span id={`comment-count-${incidentId}`} className="discussion-character-count">{current.body.trim().length}/2000 characters</span><div>{canWriteInternal && <label className="discussion-visibility-select"><span className="sr-only">Comment visibility</span><select value={current.visibility} onChange={(event) => setResource((state) => state.scopeKey === scopeKey ? { ...state, visibility: event.target.value } : state)} aria-label="Comment visibility"><option value="public">Public comment</option><option value="internal">Internal note</option></select></label>}<button className="primary-action" type="submit" disabled={current.posting || !current.body.trim() || current.body.trim().length > 2000}>{current.posting ? <><LoaderCircle size={14} /> Posting…</> : <><Send size={14} /> Post comment</>}</button></div></div></form>}
  </section>;
}
