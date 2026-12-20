import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { parseEnvironment } from '../src/config/env.js';
import jwt from 'jsonwebtoken';
import { AUTH_COOKIE_NAME, CSRF_COOKIE_NAME } from '../src/utils/authCookies.js';
import { createCsrfToken } from '../src/services/csrfService.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

test('GET /api/v1/health reports liveness without database details', async () => {
  const app = createApp({ databaseReady: () => false });
  const response = await request(app).get('/api/v1/health');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { success: true, message: 'IncidentDesk API is running', data: { status: 'ok' } });
  assert.equal(JSON.stringify(response.body).includes('database'), false);
});

test('unknown routes return the standard 404 error shape', async () => {
  const response = await request(createApp()).get('/api/v1/missing');
  assert.equal(response.status, 404);
  assert.deepEqual(response.body, {
    success: false,
    message: 'Route GET /api/v1/missing was not found',
    error: { code: 'NOT_FOUND' },
  });
});

test('request parsing errors use the centralized error response shape', async () => {
  const response = await request(createApp()).post('/api/v1/health').set('Content-Type', 'application/json').send('{broken');
  assert.equal(response.status, 400);
  assert.equal(response.body.success, false);
  assert.equal(response.body.error.code, 'REQUEST_ERROR');
  assert.equal(typeof response.body.message, 'string');
});

test('duplicate-key diagnostics expose index metadata without logging conflicting values', () => {
  const originalError = console.error;
  const log = [];
  let response;
  console.error = (...args) => log.push(args.join(' '));
  try {
    const res = {
      status(status) { response = { status }; return this; },
      json(body) { response.body = body; return this; },
    };
    errorHandler({
      code: 11000,
      ns: 'incidentdesk.incidents',
      index: 0,
      keyPattern: { referenceNumber: 1 },
      keyValue: { referenceNumber: 'private-reference-sentinel' },
      message: 'E11000 duplicate key error collection: incidentdesk.incidents index: referenceNumber_1 dup key: { referenceNumber: private-reference-sentinel }',
    }, {}, res, () => {});
  } finally {
    console.error = originalError;
  }
  assert.equal(response.status, 409);
  assert.equal(response.body.error.code, 'DUPLICATE_RESOURCE');
  assert.match(log[0], /"code":11000/);
  assert.match(log[0], /"collection":"incidents"/);
  assert.match(log[0], /"indexName":"referenceNumber_1"/);
  assert.match(log[0], /"keyPattern":\{"referenceNumber":1\}/);
  assert.equal(log.join(' ').includes('private-reference-sentinel'), false);
});

test('readiness reports MongoDB unavailable while liveness remains healthy', async () => {
  const app = createApp({ databaseReady: () => false });
  const [ready, health] = await Promise.all([
    request(app).get('/api/v1/ready'),
    request(app).get('/api/v1/health'),
  ]);
  assert.equal(ready.status, 503);
  assert.deepEqual(ready.body.data, { status: 'not_ready', checks: { database: 'disconnected' } });
  assert.equal(health.status, 200);
});

test('environment validation applies development defaults', () => {
  const config = parseEnvironment({ JWT_SECRET: 'a'.repeat(48), CSRF_SECRET: 'b'.repeat(48) });
  assert.equal(config.PORT, 5000);
  assert.equal(config.CLIENT_ORIGIN, 'http://localhost:5173');
  assert.equal(config.MONGODB_URI, 'mongodb://127.0.0.1:27017/incidentdesk');
});

test('environment validation rejects an invalid port', () => {
  assert.throws(() => parseEnvironment({ PORT: '70000', JWT_SECRET: 'a'.repeat(48), CSRF_SECRET: 'b'.repeat(48) }), /Invalid environment configuration: PORT/);
});

test('incident and user endpoints enforce authentication, role scope, and strict request fields before database work', async () => {
  const config = parseEnvironment();
  const userId = '0123456789abcdef01234567';
  const userRepository = { findById: async () => ({ id: userId, name: 'Reporter', email: 'reporter@example.test', role: 'reporter', isActive: true }) };
  const app = createApp({ userRepository });
  await request(app).get('/api/v1/incidents').expect(401);
  const token = jwt.sign({}, config.JWT_SECRET, { subject: userId, expiresIn: '5m', issuer: 'incidentdesk', audience: 'incidentdesk-client' });
  const agent = request.agent(app);
  await agent.get('/api/v1/incidents').set('Cookie', `${AUTH_COOKIE_NAME}=${token}`).query({ pageSize: '101' }).expect(400);
  await agent.get('/api/v1/users').set('Cookie', `${AUTH_COOKIE_NAME}=${token}`).expect(403);
  const csrfToken = createCsrfToken({ sessionToken: token });
  const mutation = await agent.post('/api/v1/incidents').set('Cookie', `${AUTH_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrfToken}`).set('X-CSRF-Token', csrfToken).send({ title: 'A valid report title', description: 'A sufficiently detailed incident description.', category: 'software', reportedBy: 'fedcba9876543210fedcba98' }).expect(400);
  assert.equal(mutation.body.error.code, 'VALIDATION_ERROR');
});

test('dashboard requires an active session and rejects unsupported query fields before aggregation', async () => {
  const userId = '0123456789abcdef01234567';
  const userRepository = { findById: async () => ({ id: userId, name: 'Reporter', email: 'reporter@example.test', role: 'reporter', isActive: true }) };
  const app = createApp({ userRepository, dashboardService: { overview: async () => { throw new Error('must not aggregate'); } } });
  await request(app).get('/api/v1/dashboard').expect(401);
  const config = parseEnvironment();
  const token = jwt.sign({}, config.JWT_SECRET, { subject: userId, expiresIn: '5m', issuer: 'incidentdesk', audience: 'incidentdesk-client' });
  const agent = request.agent(app);
  await agent.get('/api/v1/dashboard').set('Cookie', `${AUTH_COOKIE_NAME}=${token}`).query({ range: '365d' }).expect(400);
  await agent.get('/api/v1/dashboard').set('Cookie', `${AUTH_COOKIE_NAME}=${token}`).query({ $where: 'true' }).expect(400);
});

test('unexpected authenticated API failures return a generic sanitized 500 response', async () => {
  const userId = '0123456789abcdef01234567';
  const app = createApp({
    userRepository: { findById: async () => ({ id: userId, name: 'Reporter', email: 'reporter@example.test', role: 'reporter', isActive: true }) },
    dashboardService: { overview: async () => { throw new Error('private-api-error-sentinel'); } },
  });
  const config = parseEnvironment();
  const token = jwt.sign({}, config.JWT_SECRET, { subject: userId, expiresIn: '5m', issuer: 'incidentdesk', audience: 'incidentdesk-client' });
  const response = await request(app).get('/api/v1/dashboard').set('Cookie', `${AUTH_COOKIE_NAME}=${token}`).expect(500);
  assert.deepEqual(response.body, { success: false, message: 'An unexpected server error occurred', error: { code: 'INTERNAL_ERROR' } });
  const serialized = JSON.stringify(response.body);
  assert.equal(serialized.includes('private-api-error-sentinel'), false);
  assert.equal(serialized.includes('stack'), false);
  assert.equal(serialized.includes('Error:'), false);
});

test('notification routes require authentication, strict queries, and CSRF on state changes', async () => {
  const userId = '0123456789abcdef01234567';
  const app = createApp({ userRepository: { findById: async () => ({ id: userId, name: 'Reporter', email: 'reporter@example.test', role: 'reporter', isActive: true }) } });
  await request(app).get('/api/v1/notifications').expect(401);
  const config = parseEnvironment();
  const token = jwt.sign({}, config.JWT_SECRET, { subject: userId, expiresIn: '5m', issuer: 'incidentdesk', audience: 'incidentdesk-client' });
  const agent = request.agent(app);
  await agent.get('/api/v1/notifications').set('Cookie', `${AUTH_COOKIE_NAME}=${token}`).query({ pageSize: '101' }).expect(400);
  await agent.patch('/api/v1/notifications/read-all').set('Cookie', `${AUTH_COOKIE_NAME}=${token}`).send({}).expect(403);
});

test('incident CSV export is authenticated, uses the static route, and returns safe download headers', async () => {
  const userId = '0123456789abcdef01234567';
  let received;
  const app = createApp({
    userRepository: { findById: async () => ({ id: userId, name: 'Reporter', email: 'reporter@example.test', role: 'reporter', isActive: true }) },
    incidentService: { export: async (query, user) => { received = { query, role: user.role }; return 'Reference,Title\r\nINC-1,Issue\r\n'; } },
  });
  await request(app).get('/api/v1/incidents/export').expect(401);
  const config = parseEnvironment();
  const token = jwt.sign({}, config.JWT_SECRET, { subject: userId, expiresIn: '5m', issuer: 'incidentdesk', audience: 'incidentdesk-client' });
  const response = await request(app).get('/api/v1/incidents/export').set('Cookie', `${AUTH_COOKIE_NAME}=${token}`).query({ priority: 'high', slaStatus: 'at_risk' }).expect(200);
  assert.match(response.headers['content-type'], /text\/csv; charset=utf-8/);
  assert.match(response.headers['content-disposition'], /^attachment; filename="incidentdesk-incidents-\d{4}-\d{2}-\d{2}\.csv"$/);
  assert.equal(response.headers['cache-control'], 'no-store, private');
  assert.equal(response.text, 'Reference,Title\r\nINC-1,Issue\r\n');
  assert.equal(received.role, 'reporter');
  assert.equal(received.query.slaStatus, 'at_risk');
});

test('incident comment routes authenticate, validate strictly, and enforce CSRF before service access', async () => {
  const userId = '0123456789abcdef01234567';
  let created;
  let listed = false;
  const app = createApp({
    userRepository: { findById: async () => ({ id: userId, name: 'Reporter', email: 'reporter@example.test', role: 'reporter', isActive: true }) },
    commentService: {
      list: async () => { listed = true; return { comments: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } }; },
      create: async (id, input, user) => { created = { id, input, role: user.role }; return { comment: { id: 'comment-id', body: input.body, visibility: input.visibility, author: { id: user.id, name: user.name, role: user.role } } }; },
    },
  });
  const path = `/api/v1/incidents/${userId}/comments`;
  await request(app).get(path).expect(401);
  const config = parseEnvironment();
  const token = jwt.sign({}, config.JWT_SECRET, { subject: userId, expiresIn: '5m', issuer: 'incidentdesk', audience: 'incidentdesk-client' });
  const cookie = `${AUTH_COOKIE_NAME}=${token}`;
  const agent = request.agent(app);
  await agent.get(path).set('Cookie', cookie).query({ pageSize: '101' }).expect(400);
  await agent.get(path).set('Cookie', cookie).query({ page: '1001' }).expect(400);
  assert.equal(listed, false);
  await agent.get(path).set('Cookie', cookie).expect(200);
  assert.equal(listed, true);
  await agent.post(path).set('Cookie', cookie).send({ body: 'Missing CSRF token.' }).expect(403);
  const csrf = createCsrfToken({ sessionToken: token });
  const csrfCookie = `${cookie}; ${CSRF_COOKIE_NAME}=${csrf}`;
  await agent.post(path).set('Cookie', csrfCookie).set('X-CSRF-Token', csrf).send({ body: 'Unknown field', author: userId }).expect(400);
  const response = await agent.post(path).set('Cookie', csrfCookie).set('X-CSRF-Token', csrf).send({ body: '  Publicly visible update  ' }).expect(201);
  assert.equal(created.id, userId);
  assert.equal(created.input.body, 'Publicly visible update');
  assert.equal(created.input.visibility, 'public');
  assert.equal(created.role, 'reporter');
  assert.equal(response.body.data.comment.author.email, undefined);
});
