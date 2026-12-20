import { api } from './api.js';
import { mutateApi } from './authService.js';

export async function listUsers(params = {}) { return (await api.get('/users', { params })).data.data; }
export async function listTechnicians({ signal } = {}) { return (await api.get('/users/technicians', { signal })).data.data.users; }
export function updateUserRole(id, role) { return mutateApi('patch', `/users/${id}/role`, { role }); }
export function updateUserStatus(id, isActive) { return mutateApi('patch', `/users/${id}/status`, { isActive }); }
