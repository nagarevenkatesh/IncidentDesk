import { Bell, CheckCheck, LoaderCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { loadNotifications, markAllNotificationsRead, markNotificationRead } from '../services/notificationService.js';

const dateTime = (value) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));

export function NotificationCenter({ userId }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const triggerRef = useRef(null);
  const refresh = useCallback(async () => {
    try {
      const data = await loadNotifications(userId);
      setItems(data.notifications); setUnread(data.unreadCount); setError('');
    } catch { setError('Notifications could not be refreshed.'); }
  }, [userId]);

  useEffect(() => {
    if (!open) return undefined;
    function closeOnEscape(event) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  useEffect(() => {
    let active = true;
    setItems([]); setUnread(0); setError('');
    const update = () => { if (document.visibilityState === 'visible') void loadNotifications(userId).then((data) => { if (active) { setItems(data.notifications); setUnread(data.unreadCount); setError(''); } }).catch(() => { if (active) setError('Notifications could not be refreshed.'); }); };
    update();
    const timer = window.setInterval(update, 60_000);
    window.addEventListener('focus', update);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, [userId]);

  async function markOne(id) {
    setLoading(true);
    try { await markNotificationRead(id); await refresh(); }
    catch { setError('That notification could not be updated.'); }
    finally { setLoading(false); }
  }
  async function markAll() {
    setLoading(true);
    try { await markAllNotificationsRead(); await refresh(); }
    catch { setError('Notifications could not be updated.'); }
    finally { setLoading(false); }
  }

  return <div className="notification-center">
    <button ref={triggerRef} className="notification-trigger" type="button" aria-label={`Notifications, ${unread} unread`} aria-expanded={open} aria-controls="notification-panel" onClick={() => { setOpen((value) => !value); if (!open) void refresh(); }}><Bell size={17} />{unread > 0 && <span className="notification-count">{unread > 99 ? '99+' : unread}</span>}</button>
    {open && <><button className="notification-dismiss" aria-label="Close notifications" onClick={() => { setOpen(false); triggerRef.current?.focus(); }} /><section id="notification-panel" className="notification-panel" aria-label="Notifications"><header><strong>Notifications</strong><button type="button" disabled={loading || unread === 0} onClick={() => void markAll()}><CheckCheck size={13} /> Mark all read</button></header>{error && <p className="notification-error" role="alert">{error}</p>}{loading && !items.length ? <p className="notification-empty"><LoaderCircle size={15} /> Loading…</p> : items.length ? <ol>{items.map((item) => <li key={item.id} className={item.readAt ? 'notification-read' : 'notification-unread'}>{item.incident ? <Link to={`/workspace/incidents/${item.incident.id}`} onClick={() => { setOpen(false); if (!item.readAt) void markOne(item.id); }}><strong>{item.message}</strong><span>{item.incident.referenceNumber} · {item.incident.title}</span><time>{dateTime(item.createdAt)}</time></Link> : <div><strong>{item.message}</strong><time>{dateTime(item.createdAt)}</time></div>}{!item.readAt && <button className="notification-mark-read" type="button" disabled={loading} onClick={() => void markOne(item.id)}>Mark read</button>}</li>)}</ol> : <p className="notification-empty">No notifications yet.</p>}</section></>}
  </div>;
}
