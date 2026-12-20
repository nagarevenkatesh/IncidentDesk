import { api } from './api.js';
import { createSingleFlightRequest } from './singleFlight.js';

let csrfToken;
let csrfRequest;
let sessionGeneration = 0;
const sessionRequest = createSingleFlightRequest();

if (typeof window !== 'undefined') window.addEventListener('incidentdesk:csrf-invalid', () => { csrfToken = undefined; csrfRequest = undefined; });

export async function ensureCsrfToken() {
  if (csrfToken) return csrfToken;
  if (!csrfRequest) {
    csrfRequest = api.get('/auth/csrf').then(({ data }) => {
      csrfToken = data.data.token;
      return csrfToken;
    }).finally(() => { csrfRequest = undefined; });
  }
  return csrfRequest;
}

async function protectedMutation(method, path, body = {}) {
  const token = await ensureCsrfToken();
  try {
    const { data } = await api.request({ method, url: path, data: body, headers: { 'X-CSRF-Token': token } });
    if (data.data?.csrfToken) csrfToken = data.data.csrfToken;
    return data.data;
  } catch (error) {
    if (error.response?.status !== 403 || error.response?.data?.error?.code !== 'CSRF_INVALID') throw error;
    csrfToken = undefined;
    csrfRequest = undefined;
    const refreshedToken = await ensureCsrfToken();
    const { data } = await api.request({ method, url: path, data: body, headers: { 'X-CSRF-Token': refreshedToken } });
    if (data.data?.csrfToken) csrfToken = data.data.csrfToken;
    return data.data;
  }
}

export async function register(payload) {
  invalidateSessionRequest();
  try { return await protectedMutation('post', '/auth/register', payload); }
  finally { invalidateSessionRequest(); }
}

export async function login(payload) {
  invalidateSessionRequest();
  try { return await protectedMutation('post', '/auth/login', payload); }
  finally { invalidateSessionRequest(); }
}

export async function logout() {
  invalidateSessionRequest();
  try {
    return await protectedMutation('post', '/auth/logout');
  } finally {
    csrfToken = undefined;
    csrfRequest = undefined;
    invalidateSessionRequest();
  }
}

export function mutateApi(method, path, body) {
  return protectedMutation(method, path, body);
}

export async function changePassword(payload) {
  const result = await protectedMutation('patch', '/auth/password', payload);
  csrfToken = undefined;
  csrfRequest = undefined;
  invalidateSessionRequest();
  return result;
}

export function invalidateSessionRequest() {
  sessionGeneration += 1;
  sessionRequest.clear();
}

export function getCurrentUser() {
  const generation = sessionGeneration;
  return sessionRequest.run(async () => {
    try {
      const { data } = await api.get('/auth/me');
      return generation === sessionGeneration ? data.data.user : null;
    } catch (error) {
      if (generation !== sessionGeneration) return null;
      throw error;
    }
  });
}
