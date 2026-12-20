import axios from 'axios';
import { createSingleFlightRequest } from './singleFlight.js';

const healthRequest = createSingleFlightRequest();

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1',
  timeout: 4000,
  withCredentials: true,
  headers: { Accept: 'application/json' },
});

api.interceptors.response.use((response) => response, (error) => {
  const status = error.response?.status;
  const url = error.config?.url ?? '';
  if (status === 401 && url !== '/auth/me' && !url.startsWith('/auth/login') && !url.startsWith('/auth/register')) {
    window.dispatchEvent(new CustomEvent('incidentdesk:session-expired'));
  }
  if (status === 403 && error.response?.data?.error?.code === 'CSRF_INVALID') window.dispatchEvent(new CustomEvent('incidentdesk:csrf-invalid'));
  return Promise.reject(error);
});

export async function fetchHealth() {
  return healthRequest.run(async () => {
    const { data } = await api.get('/health');
    return data.data.status;
  });
}

export { api };
