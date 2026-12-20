import { parseEnvironment } from '../config/env.js';
import { CSRF_TOKEN_TTL_MS } from '../services/csrfService.js';

const config = parseEnvironment();
export const AUTH_COOKIE_NAME = 'incidentdesk_session';
export const CSRF_COOKIE_NAME = 'incidentdesk_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

export function durationToMilliseconds(value) {
  const match = /^(\d+)(s|m|h|d)$/.exec(value);
  if (!match) throw new Error('JWT_EXPIRES_IN must use seconds, minutes, hours, or days');
  const factors = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return Number(match[1]) * factors[match[2]];
}

export function authCookieOptions() {
  return { httpOnly: true, secure: config.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v1', maxAge: durationToMilliseconds(config.JWT_EXPIRES_IN) };
}

export function csrfCookieOptions() {
  return { httpOnly: false, secure: config.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v1', maxAge: CSRF_TOKEN_TTL_MS };
}

export function clearCookieOptions() {
  return { httpOnly: true, secure: config.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v1' };
}
