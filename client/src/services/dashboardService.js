import { api } from './api.js';

const inFlight = new Map();

export function loadDashboard(range, userId) {
  const key = `${userId}:${range}`;
  if (inFlight.has(key)) return inFlight.get(key);
  const request = api.get('/dashboard', { params: { range } }).then(({ data }) => data.data).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}
