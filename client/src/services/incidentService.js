import { api } from './api.js';
import { mutateApi } from './authService.js';

export async function listIncidents(params = {}) { return (await api.get('/incidents', { params })).data.data; }
export async function exportIncidents(params = {}) {
  const response = await api.get('/incidents/export', { params, responseType: 'blob' });
  const blobUrl = URL.createObjectURL(response.data);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = `incidentdesk-incidents-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}
export async function getIncident(id, { signal } = {}) { return (await api.get(`/incidents/${id}`, { signal })).data.data.incident; }
export async function getIncidentActivity(id, params = {}, { signal } = {}) { return (await api.get(`/incidents/${id}/activity`, { params, signal })).data.data; }
export async function getIncidentComments(id, params = {}) {
  const { signal, ...query } = params;
  return (await api.get(`/incidents/${id}/comments`, { params: query, signal })).data.data;
}
export function createIncident(input) { return mutateApi('post', '/incidents', input); }
export function createIncidentComment(id, input) { return mutateApi('post', `/incidents/${id}/comments`, input); }
export function updateIncident(id, input) { return mutateApi('patch', `/incidents/${id}`, input); }
export function assignIncident(id, input) { return mutateApi('patch', `/incidents/${id}/assign`, input); }
export function changeIncidentStatus(id, input) { return mutateApi('patch', `/incidents/${id}/status`, input); }
