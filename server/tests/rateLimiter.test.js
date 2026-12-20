import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';

function testApp(authRateLimitOptions) {
  return createApp({
    authRateLimitOptions,
    userRepository: { findById: async () => null },
    authService: { login: async () => { throw Object.assign(new Error('Email or password is incorrect'), { status: 401, code: 'INVALID_CREDENTIALS' }); } },
  });
}

test('production-configured authentication limiter rejects the 11th attempt', async () => {
  const agent = request.agent(testApp());
  const token = (await agent.get('/api/v1/auth/csrf').expect(200)).body.data.token;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await agent.post('/api/v1/auth/login').set('X-CSRF-Token', token).send({ email: 'person@example.test', password: 'not-correct' }).expect(401);
  }
  const limited = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', token).send({ email: 'person@example.test', password: 'not-correct' }).expect(429);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
});

test('separate application instances do not share limiter counters', async () => {
  const options = { windowMs: 60_000, limit: 1 };
  const first = request.agent(testApp(options));
  const second = request.agent(testApp(options));
  const firstToken = (await first.get('/api/v1/auth/csrf').expect(200)).body.data.token;
  const secondToken = (await second.get('/api/v1/auth/csrf').expect(200)).body.data.token;
  await first.post('/api/v1/auth/login').set('X-CSRF-Token', firstToken).send({ email: 'person@example.test', password: 'not-correct' }).expect(401);
  await second.post('/api/v1/auth/login').set('X-CSRF-Token', secondToken).send({ email: 'person@example.test', password: 'not-correct' }).expect(401);
});
