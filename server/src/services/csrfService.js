import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { parseEnvironment } from '../config/env.js';

export const CSRF_COOKIE_NAME = 'incidentdesk_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';
export const CSRF_TOKEN_TTL_MS = 15 * 60 * 1000;
const FUTURE_CLOCK_SKEW_MS = 30 * 1000;

function deriveSessionBinding(secret, sessionToken) {
  if (typeof sessionToken !== 'string' || sessionToken.length === 0) return 'anonymous';
  return createHmac('sha256', secret).update('session-binding\0').update(sessionToken).digest('base64url');
}

function signCsrfPayload(secret, timestamp, nonce, binding) {
  return createHmac('sha256', secret).update(`${timestamp}.${nonce}.${binding}`).digest();
}

export function createCsrfToken({ secret = parseEnvironment().CSRF_SECRET, sessionToken = null, now = Date.now() } = {}) {
  const timestamp = String(now);
  const nonce = randomBytes(32).toString('base64url');
  const binding = deriveSessionBinding(secret, sessionToken);
  const signature = signCsrfPayload(secret, timestamp, nonce, binding).toString('base64url');
  return `${timestamp}.${nonce}.${signature}`;
}

export function verifyCsrfToken(token, { secret = parseEnvironment().CSRF_SECRET, sessionToken = null, now = Date.now() } = {}) {
  if (typeof token !== 'string') return false;
  const [timestamp, nonce, signature, ...rest] = token.split('.');
  if (!timestamp || !nonce || !signature || rest.length || !/^\d{13}$/.test(timestamp) || !/^[A-Za-z0-9_-]{43}$/.test(nonce) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return false;
  const issuedAt = Number(timestamp);
  if (!Number.isSafeInteger(issuedAt) || issuedAt > now + FUTURE_CLOCK_SKEW_MS || now - issuedAt > CSRF_TOKEN_TTL_MS) return false;
  const binding = deriveSessionBinding(secret, sessionToken);
  const expected = signCsrfPayload(secret, timestamp, nonce, binding);
  const supplied = Buffer.from(signature, 'base64url');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function sameToken(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  if (left.length > 128 || right.length > 128) return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}
