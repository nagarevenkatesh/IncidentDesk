import { api } from './api.js';
import { mutateApi } from './authService.js';

const inFlight = new Map();
export function loadNotifications(userId) {
  if (inFlight.has(userId)) return inFlight.get(userId);
  const request = Promise.all([api.get('/notifications', { params: { page: 1, pageSize: 8 } }), api.get('/notifications/unread-count')])
    .then(([list, unread]) => ({ ...list.data.data, unreadCount: unread.data.data.count }))
    .finally(() => inFlight.delete(userId));
  inFlight.set(userId, request);
  return request;
}
export function markNotificationRead(id) { return mutateApi('patch', `/notifications/${id}/read`, {}); }
export function markAllNotificationsRead() { return mutateApi('patch', '/notifications/read-all', {}); }
