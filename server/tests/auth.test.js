import test, { describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcrypt';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnvironment } from '../src/config/env.js';
import { createAuthMiddleware } from '../src/middleware/authentication.js';
import { createCsrfToken, verifyCsrfToken, sameToken } from '../src/services/csrfService.js';
import { ActivityLog } from '../src/models/ActivityLog.js';
import { Incident } from '../src/models/Incident.js';
import { User } from '../src/models/User.js';
import { createAuthService } from '../src/services/authService.js';
import { createUserRepository } from '../src/services/userRepository.js';
import { setupIsolatedTestEnvironment } from './testDatabaseSetup.js';
import { newPasswordSchema, isWithinBcryptByteLimit } from '../src/validation/password.js';
import { AUTH_COOKIE_NAME } from '../src/utils/authCookies.js';
import jwt from 'jsonwebtoken';

const config = parseEnvironment();
const testEmails = new Set();
const testIds = new Set();
const testIncidentIds = new Set();
const databaseStatus = await setupIsolatedTestEnvironment({
  applicationUri: config.MONGODB_URI,
  testUri: config.MONGODB_TEST_URI,
  suiteName: 'auth',
  connect: (uri) => connectDatabase(uri, { serverSelectionTimeoutMS: 1200 }),
  createApplication: () => createApp({ clientOrigin: config.CLIENT_ORIGIN, authRateLimitOptions: { windowMs: 15 * 60 * 1000, limit: 100 } }),
});
const databaseAvailable = databaseStatus.available;
if (!databaseAvailable) process.stdout.write(`MongoDB integration tests skipped: ${databaseStatus.skipReason}.\n`);
const app = databaseAvailable ? databaseStatus.app : undefined;

async function csrf(agent) {
  const response = await agent.get('/api/v1/auth/csrf').expect(200);
  return response.body.data.token;
}

function freshAccount() {
  return { name: 'IncidentDesk Test', email: `phase2-${randomUUID()}@example.test`, password: 'A-secure-test-password-28' };
}

async function registerAccount(agent, account = freshAccount(), extra = {}) {
  testEmails.add(account.email);
  const token = await csrf(agent);
  const response = await agent.post('/api/v1/auth/register').set('X-CSRF-Token', token).send({ ...account, ...extra }).expect(201);
  testIds.add(response.body.data.user.id);
  return { response, account };
}

describe('authentication integration (suite-isolated MongoDB test database)', { skip: databaseAvailable ? false : 'MongoDB test database is unavailable; integration tests were not run' }, () => {
  test('readiness reports connected database once the test connection opens', async () => {
    const response = await request(app).get('/api/v1/ready').expect(200);
    assert.equal(response.body.data.checks.database, 'connected');
  });

  after(async () => {
    if (databaseAvailable) {
      for (const id of testIncidentIds) await Incident.deleteOne({ _id: id });
      for (const id of testIds) await User.deleteOne({ _id: id });
      for (const email of testEmails) await User.deleteOne({ email });
      await disconnectDatabase();
    }
  });

  test('registration hashes passwords, returns a safe reporter profile, and sets HTTP-only session cookies', async () => {
    const agent = request.agent(app);
    const { account, response } = await registerAccount(agent);
    assert.equal(response.body.data.user.role, 'reporter');
    assert.equal(response.body.data.user.email, account.email);
    assert.equal('password' in response.body.data.user, false);
    assert.equal('passwordHash' in response.body.data.user, false);
    assert.equal(typeof response.body.data.csrfToken, 'string');
    assert.notEqual(response.body.data.csrfToken, await csrf(agent));
    const cookies = response.headers['set-cookie'].join('; ');
    assert.match(cookies, /incidentdesk_session=.*HttpOnly/i);
    const stored = await User.findById(response.body.data.user.id).select('+passwordHash');
    assert.notEqual(stored.passwordHash, account.password);
    assert.equal(await bcrypt.compare(account.password, stored.passwordHash), true);
  });

  test('registration rejects invalid fields and public role assignment', async () => {
    const agent = request.agent(app);
    const token = await csrf(agent);
    await agent.post('/api/v1/auth/register').set('X-CSRF-Token', token).send({ name: 'X', email: 'bad', password: 'short' }).expect(400);
    await agent.post('/api/v1/auth/register').set('X-CSRF-Token', token).send({ ...freshAccount(), role: 'admin' }).expect(400);
    const { response } = await registerAccount(agent);
    assert.equal(response.body.data.user.role, 'reporter');
  });

  test('duplicate email registration returns 409', async () => {
    const agent = request.agent(app);
    const account = freshAccount();
    await registerAccount(agent, account);
    const token = await csrf(agent);
    const response = await agent.post('/api/v1/auth/register').set('X-CSRF-Token', token).send(account).expect(409);
    assert.equal(response.body.error.code, 'EMAIL_EXISTS');
  });

  test('duplicate incident references are rejected by the isolated test database', async () => {
    const agent = request.agent(app);
    const { response } = await registerAccount(agent);
    const reportedBy = response.body.data.user.id;
    const referenceNumber = `INC-${randomUUID().slice(0, 12)}`;
    const incident = { referenceNumber, title: 'Database uniqueness check', description: 'Checking a duplicate reference in the isolated test database.', category: 'other', reportedBy };
    const created = await Incident.create(incident);
    testIncidentIds.add(created.id);
    await assert.rejects(Incident.create(incident), (error) => error.code === 11000);
  });

  test('login, authenticated session retrieval, and logout work with cookie persistence', async () => {
    const agent = request.agent(app);
    const { account, response: registered } = await registerAccount(agent);
    const loginToken = registered.body.data.csrfToken;
    const login = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', loginToken).send({ email: account.email, password: account.password }).expect(200);
    assert.notEqual(login.body.data.csrfToken, loginToken);
    assert.equal(login.body.data.user.email, account.email);
    assert.equal('token' in login.body.data, false);
    const session = await agent.get('/api/v1/auth/me').expect(200);
    assert.equal(session.body.data.user.id, login.body.data.user.id);
    assert.equal('passwordHash' in session.body.data.user, false);
    await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', login.body.data.csrfToken).send({}).expect(200);
    await agent.get('/api/v1/auth/me').expect(401);
  });

  test('self profile and password routes use current identity and atomically invalidate all old sessions', async () => {
    const first = request.agent(app);
    const { account, response: registered } = await registerAccount(first);
    const id = registered.body.data.user.id;
    await first.patch('/api/v1/auth/profile').set('X-CSRF-Token', registered.body.data.csrfToken).send({ name: '  Updated Self  ' }).expect(200).expect(({ body }) => {
      assert.equal(body.data.user.id, id);
      assert.equal(body.data.user.name, 'Updated Self');
      assert.equal(body.data.user.email, account.email);
      assert.equal(body.data.user.role, 'reporter');
      assert.equal('passwordHash' in body.data.user, false);
      assert.equal('authVersion' in body.data.user, false);
    });
    await first.patch('/api/v1/auth/profile').set('X-CSRF-Token', registered.body.data.csrfToken).send({ name: 'New Name', email: 'someone-else@example.test' }).expect(400);
    await first.patch('/api/v1/auth/password').set('X-CSRF-Token', registered.body.data.csrfToken).send({ currentPassword: account.password, newPassword: 'short' }).expect(400);

    const second = request.agent(app);
    const secondCsrf = await csrf(second);
    const secondLogin = await second.post('/api/v1/auth/login').set('X-CSRF-Token', secondCsrf).send({ email: account.email, password: account.password }).expect(200);
    await second.get('/api/v1/auth/me').expect(200);
    const nextPassword = 'A-new-integration-password-49';
    const concurrent = await Promise.all([
      first.patch('/api/v1/auth/password').set('X-CSRF-Token', registered.body.data.csrfToken).send({ currentPassword: account.password, newPassword: nextPassword }),
      second.patch('/api/v1/auth/password').set('X-CSRF-Token', secondLogin.body.data.csrfToken).send({ currentPassword: account.password, newPassword: 'Another-integration-password-58' }),
    ]);
    assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 409]);
    await first.get('/api/v1/auth/me').expect(401);
    await second.get('/api/v1/auth/me').expect(401);
    const chosenPassword = concurrent[0].status === 200 ? nextPassword : 'Another-integration-password-58';
    const oldPasswordCsrf = await csrf(second);
    await second.post('/api/v1/auth/login').set('X-CSRF-Token', oldPasswordCsrf).send({ email: account.email, password: account.password }).expect(401);
    const newPasswordCsrf = await csrf(second);
    const login = await second.post('/api/v1/auth/login').set('X-CSRF-Token', newPasswordCsrf).send({ email: account.email, password: chosenPassword }).expect(200);
    assert.equal(login.body.data.user.id, id);
  });

  test('invalid credentials and inactive accounts receive generic credential errors', async () => {
    const agent = request.agent(app);
    const account = freshAccount();
    const token = await csrf(agent);
    const invalid = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', token).send({ email: account.email, password: account.password }).expect(401);
    assert.equal(invalid.body.message, 'Email or password is incorrect');
    const inactiveEmail = `inactive-${randomUUID()}@example.test`;
    testEmails.add(inactiveEmail);
    const passwordHash = await bcrypt.hash(account.password, config.BCRYPT_ROUNDS);
    await User.create({ name: account.name, email: inactiveEmail, passwordHash, role: 'reporter', isActive: false });
    const inactive = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', token).send({ email: inactiveEmail, password: account.password }).expect(401);
    assert.equal(inactive.body.message, invalid.body.message);
  });

  test('anonymous session retrieval returns 401', async () => {
    await request(app).get('/api/v1/auth/me').expect(401);
  });

  test('credentials and password hashes never appear in auth responses', async () => {
    const agent = request.agent(app);
    const { account, response } = await registerAccount(agent);
    const login = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', response.body.data.csrfToken).send({ email: account.email, password: account.password }).expect(200);
    const body = JSON.stringify(login.body);
    assert.equal(body.includes(account.password), false);
    assert.equal(body.includes('passwordHash'), false);
    assert.equal(body.includes(config.JWT_SECRET), false);
  });
});

test('CSRF signed tokens bind anonymous/authenticated sessions, expire, and reject malformed or modified values', () => {
  const secret = 'test-only-csrf-secret'.repeat(3);
  const sessionToken = 'test-session-jwt';
  const now = Date.now();
  const anonymousToken = createCsrfToken({ secret, now });
  const sessionTokenOne = createCsrfToken({ secret, sessionToken, now });
  const sessionTokenTwo = createCsrfToken({ secret, sessionToken: 'different-session-jwt', now });
  assert.equal(verifyCsrfToken(anonymousToken, { secret, now }), true);
  assert.equal(verifyCsrfToken(sessionTokenOne, { secret, sessionToken, now }), true);
  assert.equal(verifyCsrfToken(anonymousToken, { secret, sessionToken, now }), false);
  assert.equal(verifyCsrfToken(sessionTokenOne, { secret, sessionToken: 'different-session-jwt', now }), false);
  assert.equal(verifyCsrfToken(sessionTokenTwo, { secret, sessionToken, now }), false);
  assert.equal(verifyCsrfToken(sessionTokenOne, { secret: `${secret}wrong`, sessionToken, now }), false);
  assert.equal(verifyCsrfToken(`${sessionTokenOne}x`, { secret, sessionToken, now }), false);
  assert.equal(verifyCsrfToken('malformed', { secret, sessionToken, now }), false);
  const expiredToken = createCsrfToken({ secret, sessionToken, now: now - (15 * 60 * 1000) - 1 });
  assert.equal(verifyCsrfToken(expiredToken, { secret, sessionToken, now }), false);
  assert.equal(sameToken(sessionTokenOne, sessionTokenOne), true);
  assert.equal(sameToken(sessionTokenOne, `${sessionTokenOne}x`), false);
});

test('injected authentication path registers, hashes, logs in, restores, rejects duplicates, and logs out', async () => {
  const users = new Map();
  let findByIdCount = 0;
  const userRepository = {
    async findByEmail(email) { return [...users.values()].find((user) => user.email === email) ?? null; },
    async findById(id) { findByIdCount += 1; return users.get(String(id)) ?? null; },
    async create(values) {
      const user = { ...values, id: randomUUID(), isActive: true, lastLoginAt: null, createdAt: new Date(), async save() { users.set(this.id, this); return this; } };
      users.set(user.id, user);
      return user;
    },
    async updateLastLogin(user) { user.lastLoginAt = new Date(); return user.save(); },
  };
  const authService = createAuthService({ userRepository, config });
  const app = createApp({ authService, userRepository });
  const agent = request.agent(app);
  const account = freshAccount();
  const csrfResponse = await agent.get('/api/v1/auth/csrf').expect(200);
  const registered = await agent.post('/api/v1/auth/register').set('X-CSRF-Token', csrfResponse.body.data.token).send(account).expect(201);
  assert.equal(registered.body.data.user.role, 'reporter');
  assert.equal('passwordHash' in registered.body.data.user, false);
  const saved = users.get(registered.body.data.user.id);
  assert.equal(saved.passwordPolicyVersion, 2);
  assert.notEqual(saved.passwordHash, account.password);
  assert.equal(await bcrypt.compare(account.password, saved.passwordHash), true);
  const duplicate = await agent.post('/api/v1/auth/register').set('X-CSRF-Token', registered.body.data.csrfToken).send(account).expect(409);
  assert.equal(duplicate.body.error.code, 'EMAIL_EXISTS');
  const badLogin = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', registered.body.data.csrfToken).send({ email: account.email, password: 'incorrect-password' }).expect(401);
  assert.equal(badLogin.body.message, 'Email or password is incorrect');
  const loggedIn = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', registered.body.data.csrfToken).send({ email: account.email, password: account.password }).expect(200);
  assert.notEqual(loggedIn.body.data.csrfToken, registered.body.data.csrfToken);
  assert.equal(loggedIn.body.data.user.email, account.email);
  assert.equal('token' in loggedIn.body.data, false);
  findByIdCount = 0;
  assert.equal((await agent.get('/api/v1/auth/me').expect(200)).body.data.user.id, loggedIn.body.data.user.id);
  assert.equal(findByIdCount, 1, 'session restoration performs one repository lookup');
  saved.isActive = false;
  const inactive = await agent.get('/api/v1/auth/me').expect(403);
  assert.equal(inactive.body.error.code, 'ACCOUNT_INACTIVE');
  const loggedOut = await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', loggedIn.body.data.csrfToken).send({}).expect(200);
  assert.ok(loggedOut.headers['set-cookie'].some((cookie) => cookie.startsWith('incidentdesk_session=') && /Expires=Thu, 01 Jan 1970/i.test(cookie)));
  assert.ok(loggedOut.headers['set-cookie'].some((cookie) => cookie.startsWith('incidentdesk_csrf=') && /Expires=Thu, 01 Jan 1970/i.test(cookie)));
  await agent.get('/api/v1/auth/me').expect(401);
});

test('self profile update is CSRF protected and password changes invalidate every prior session', async () => {
  const users = new Map();
  const userRepository = {
    async findByEmail(email) { return [...users.values()].find((user) => user.email === email) ?? null; },
    async findById(id) { return users.get(String(id)) ?? null; },
    async findByIdWithPassword(id) { return users.get(String(id)) ?? null; },
    async create(values) {
      const user = { ...values, id: randomUUID(), authVersion: 0, isActive: true, lastLoginAt: null, createdAt: new Date(), async save() { users.set(this.id, this); return this; } };
      users.set(user.id, user);
      return user;
    },
    async updateLastLogin(user) { user.lastLoginAt = new Date(); return user.save(); },
    async updateProfileName(id, name) { const user = users.get(String(id)); if (user) user.name = name; return user ?? null; },
    async changePassword({ id, currentHash, currentAuthVersion, passwordHash }) {
      const user = users.get(String(id));
      if (!user || user.passwordHash !== currentHash || user.authVersion !== currentAuthVersion) return null;
      user.passwordHash = passwordHash; user.passwordPolicyVersion = 2; user.authVersion += 1;
      return user;
    },
  };
  const testConfig = { ...config, BCRYPT_ROUNDS: 4 };
  const app = createApp({ authService: createAuthService({ userRepository, config: testConfig }), userRepository });
  const account = freshAccount();
  const registrationAgent = request.agent(app);
  const registrationCsrf = await csrf(registrationAgent);
  const registered = await registrationAgent.post('/api/v1/auth/register').set('X-CSRF-Token', registrationCsrf).send(account).expect(201);
  const userId = registered.body.data.user.id;

  const anonymousAgent = request.agent(app);
  const anonymousCsrf = await csrf(anonymousAgent);
  await anonymousAgent.patch('/api/v1/auth/profile').set('X-CSRF-Token', anonymousCsrf).send({ name: 'Attempted Update' }).expect(401);
  await registrationAgent.patch('/api/v1/auth/profile').send({ name: 'Updated Name' }).expect(403);
  const profileCsrf = registered.body.data.csrfToken;
  const unknownFields = await registrationAgent.patch('/api/v1/auth/profile').set('X-CSRF-Token', profileCsrf).send({ name: 'Updated Name', role: 'admin', email: 'changed@example.test', isActive: false, userId: randomUUID() }).expect(400);
  assert.equal(unknownFields.body.error.code, 'VALIDATION_ERROR');
  await registrationAgent.patch('/api/v1/auth/profile').set('X-CSRF-Token', profileCsrf).send({ name: ' x ' }).expect(400);
  const profile = await registrationAgent.patch('/api/v1/auth/profile').set('X-CSRF-Token', profileCsrf).send({ name: '  Updated Reporter  ' }).expect(200);
  assert.equal(profile.body.data.user.id, userId);
  assert.equal(profile.body.data.user.name, 'Updated Reporter');
  assert.equal(profile.body.data.user.email, account.email);
  assert.equal(profile.body.data.user.role, 'reporter');
  assert.equal('authVersion' in profile.body.data.user, false);

  async function signedInAgent() {
    const agent = request.agent(app);
    const token = await csrf(agent);
    const response = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', token).send({ email: account.email, password: account.password }).expect(200);
    return { agent, csrfToken: response.body.data.csrfToken };
  }
  const first = await signedInAgent();
  const second = await signedInAgent();
  await first.agent.get('/api/v1/auth/me').expect(200);
  await second.agent.get('/api/v1/auth/me').expect(200);
  await first.agent.patch('/api/v1/auth/password').send({ currentPassword: account.password, newPassword: 'Another-secure-password-38' }).expect(403);
  await first.agent.patch('/api/v1/auth/password').set('X-CSRF-Token', first.csrfToken).send({ currentPassword: account.password, newPassword: 'too-short' }).expect(400);
  const passwordA = 'Another-secure-password-38';
  const passwordB = 'Different-secure-password-47';
  const results = await Promise.all([
    first.agent.patch('/api/v1/auth/password').set('X-CSRF-Token', first.csrfToken).send({ currentPassword: account.password, newPassword: passwordA }),
    second.agent.patch('/api/v1/auth/password').set('X-CSRF-Token', second.csrfToken).send({ currentPassword: account.password, newPassword: passwordB }),
  ]);
  assert.deepEqual(results.map((response) => response.status).sort(), [200, 409]);
  const successfulResponse = results.find((response) => response.status === 200);
  const currentPassword = results[0].status === 200 ? passwordA : passwordB;
  assert.equal(successfulResponse.body.data.changed, true);
  assert.equal(JSON.stringify(successfulResponse.body).includes('passwordHash'), false);
  assert.ok(successfulResponse.headers['set-cookie'].some((cookie) => cookie.startsWith('incidentdesk_session=') && /Expires=Thu, 01 Jan 1970/i.test(cookie)));
  await first.agent.get('/api/v1/auth/me').expect(401);
  await second.agent.get('/api/v1/auth/me').expect(401);

  const oldLoginAgent = request.agent(app);
  const oldLoginCsrf = await csrf(oldLoginAgent);
  const oldLogin = await oldLoginAgent.post('/api/v1/auth/login').set('X-CSRF-Token', oldLoginCsrf).send({ email: account.email, password: account.password }).expect(401);
  assert.equal(oldLogin.body.message, 'Email or password is incorrect');
  const newLoginAgent = request.agent(app);
  const newLoginCsrf = await csrf(newLoginAgent);
  const newLogin = await newLoginAgent.post('/api/v1/auth/login').set('X-CSRF-Token', newLoginCsrf).send({ email: account.email, password: currentPassword }).expect(200);
  assert.equal(newLogin.body.data.user.id, userId);
  const currentToken = newLogin.body.data.csrfToken;
  const reused = await newLoginAgent.patch('/api/v1/auth/password').set('X-CSRF-Token', currentToken).send({ currentPassword, newPassword: currentPassword }).expect(400);
  assert.equal(reused.body.error.code, 'PASSWORD_REUSED');
  const wrongCurrent = await newLoginAgent.patch('/api/v1/auth/password').set('X-CSRF-Token', currentToken).send({ currentPassword: account.password, newPassword: 'Third-secure-password-59' }).expect(400);
  assert.equal(wrongCurrent.body.error.code, 'CURRENT_PASSWORD_INVALID');
});

test('password change endpoint has its own rate limit', async () => {
  const password = 'A-secure-test-password-28';
  const user = { id: randomUUID(), name: 'Rate Limited Reporter', email: 'password-limit@example.test', role: 'reporter', isActive: true, authVersion: 0, passwordPolicyVersion: 2, passwordHash: await bcrypt.hash(password, 4) };
  const userRepository = {
    async findByEmail(email) { return email === user.email ? user : null; },
    async findById(id) { return String(id) === user.id ? user : null; },
    async findByIdWithPassword(id) { return String(id) === user.id ? user : null; },
    async updateLastLogin() {},
    async changePassword() { return null; },
  };
  const testConfig = { ...config, BCRYPT_ROUNDS: 4 };
  const app = createApp({ authService: createAuthService({ userRepository, config: testConfig }), userRepository, authRateLimitOptions: { windowMs: 60_000, limit: 1 } });
  const agent = request.agent(app);
  const initialCsrf = await csrf(agent);
  const signedIn = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', initialCsrf).send({ email: user.email, password }).expect(200);
  const token = signedIn.body.data.csrfToken;
  await agent.patch('/api/v1/auth/password').set('X-CSRF-Token', token).send({ currentPassword: 'incorrect-password', newPassword: 'A-different-password-39' }).expect(400);
  const limited = await agent.patch('/api/v1/auth/password').set('X-CSRF-Token', token).send({ currentPassword: 'incorrect-password', newPassword: 'A-third-password-48' }).expect(429);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
});

test('auth state changes reject missing and invalid CSRF tokens before database access', async () => {
  const app = createApp();
  const missing = await request(app).post('/api/v1/auth/login').send({ email: 'person@example.test', password: 'x' }).expect(403);
  assert.equal(missing.body.error.code, 'CSRF_INVALID');
  const invalid = await request(app).post('/api/v1/auth/login').set('Cookie', 'incidentdesk_csrf=forged').set('X-CSRF-Token', 'forged').send({ email: 'person@example.test', password: 'x' }).expect(403);
  assert.equal(invalid.body.error.code, 'CSRF_INVALID');
});

test('legacy user records and signed session tokens without authVersion remain valid at version zero', async () => {
  const user = { id: randomUUID(), name: 'Legacy Reporter', email: 'legacy@example.test', role: 'reporter', isActive: true, createdAt: new Date() };
  const userRepository = { async findById(id) { return String(id) === user.id ? user : null; } };
  const app = createApp({ userRepository, authService: {} });
  const token = jwt.sign({}, config.JWT_SECRET, { subject: user.id, expiresIn: '15m', issuer: 'incidentdesk', audience: 'incidentdesk-client' });
  const response = await request(app).get('/api/v1/auth/me').set('Cookie', `${AUTH_COOKIE_NAME}=${token}`).expect(200);
  assert.equal(response.body.data.user.id, user.id);
  assert.equal(response.body.data.user.role, 'reporter');
  assert.equal('authVersion' in response.body.data.user, false);
});

test('password repository update uses an atomic current-hash and authentication-version compare-and-swap', async () => {
  let captured;
  const result = { id: 'current-user' };
  const query = { select(selection) { captured.selection = selection; return Promise.resolve(result); } };
  const model = { findOneAndUpdate(filter, update, options) { captured = { filter, update, options }; return query; } };
  const repository = createUserRepository(model);
  assert.equal(await repository.changePassword({ id: 'current-user', currentHash: 'old-hash', currentAuthVersion: 3, passwordHash: 'new-hash' }), result);
  assert.deepEqual(captured.filter, { _id: 'current-user', passwordHash: 'old-hash', $or: [{ authVersion: 3 }] });
  assert.deepEqual(captured.update, { $set: { passwordHash: 'new-hash', passwordPolicyVersion: 2 }, $inc: { authVersion: 1 } });
  assert.equal(captured.options.runValidators, true);
  assert.equal(captured.options.returnDocument, 'after');
  assert.equal(captured.selection, '+passwordHash +passwordPolicyVersion +authVersion');
  await repository.changePassword({ id: 'legacy-user', currentHash: 'legacy-hash', currentAuthVersion: 0, passwordHash: 'upgraded-hash' });
  assert.deepEqual(captured.filter.$or, [{ authVersion: 0 }, { authVersion: { $exists: false } }]);
});

test('activity log validation rejects nested credential fields', async () => {
  const entry = new ActivityLog({
    incidentId: new mongoose.Types.ObjectId(),
    actorId: new mongoose.Types.ObjectId(),
    action: 'incident_updated',
    metadata: { details: { passwordHash: 'not-logged' } },
  });
  await assert.rejects(entry.validate(), /Sensitive credentials cannot be stored/);
});

test('user and incident schemas enforce safe defaults and enumerated values without a database', async () => {
  assert.equal(User.schema.path('passwordHash').options.select, false);
  const user = new User({ name: 'Test Reporter', email: 'REPORTER@EXAMPLE.TEST', passwordHash: 'bcrypt-hash' });
  await user.validate();
  assert.equal(user.email, 'reporter@example.test');
  assert.equal(user.role, 'reporter');
  assert.equal(user.isActive, true);
  assert.equal(user.authVersion, 0);
  const uniqueEmailIndexes = User.schema.indexes().filter(([fields, options]) => fields.email === 1 && options.unique);
  const uniqueReferenceIndexes = Incident.schema.indexes().filter(([fields, options]) => fields.referenceNumber === 1 && options.unique);
  assert.equal(uniqueEmailIndexes.length, 1);
  assert.equal(uniqueReferenceIndexes.length, 1);
  const incident = new Incident({ referenceNumber: 'INC-TEST-1', title: 'Test issue', description: 'A sufficiently long test issue description.', category: 'access', priority: 'urgent', reportedBy: new mongoose.Types.ObjectId() });
  await assert.rejects(incident.validate(), /`urgent` is not a valid enum value/);
});

test('new-password validation enforces bcrypt UTF-8 byte limits for registration and admin provisioning', () => {
  const exactLimit = `A${'a'.repeat(68)}1xx`;
  const overLimit = `${exactLimit}x`;
  const unicodeOverLimit = `A${'a'.repeat(68)}1éé`;
  assert.equal(Buffer.byteLength(exactLimit, 'utf8'), 72);
  assert.equal(newPasswordSchema.safeParse(exactLimit).success, true);
  assert.equal(newPasswordSchema.safeParse(overLimit).success, false);
  assert.equal(Buffer.byteLength(unicodeOverLimit, 'utf8'), 74);
  assert.equal(newPasswordSchema.safeParse(unicodeOverLimit).success, false);
  assert.equal(isWithinBcryptByteLimit(overLimit), false);
});

test('new accounts reject ignored bcrypt suffixes while legacy accounts retain login compatibility', async () => {
  const password = `A${'a'.repeat(68)}1xx`;
  const appended = `${password}ignored`;
  const passwordHash = await bcrypt.hash(password, config.BCRYPT_ROUNDS);
  const legacyUser = { id: 'legacy-user', email: 'legacy@example.test', name: 'Legacy User', role: 'reporter', isActive: true, passwordPolicyVersion: 1, passwordHash };
  const repository = { findByEmail: async () => legacyUser, updateLastLogin: async () => legacyUser };
  const service = createAuthService({ userRepository: repository, config });
  assert.equal((await service.login({ email: legacyUser.email, password: appended })).user.id, legacyUser.id);
  legacyUser.passwordPolicyVersion = 2;
  await assert.rejects(service.login({ email: legacyUser.email, password: appended }), (error) => error.code === 'INVALID_CREDENTIALS');
  let created = false;
  const creationService = createAuthService({ userRepository: { findByEmail: async () => null, create: async () => { created = true; } }, config });
  await assert.rejects(creationService.register({ name: 'Test User', email: 'test@example.test', password: appended }), /72 UTF-8 bytes/);
  assert.equal(created, false);
});

test('expired and invalid JWT cookies return 401 without loading a user', async () => {
  let lookups = 0;
  const app = createApp({ userRepository: { findById: async () => { lookups += 1; return null; } }, authService: {} });
  const tokenOptions = { subject: 'user-1', issuer: 'incidentdesk', audience: 'incidentdesk-client' };
  const expired = jwt.sign({}, config.JWT_SECRET, { ...tokenOptions, expiresIn: -1 });
  const wrongAlgorithm = jwt.sign({}, config.JWT_SECRET, { ...tokenOptions, expiresIn: '15m', algorithm: 'HS384' });
  const badSignature = jwt.sign({}, `${config.JWT_SECRET}wrong`, { ...tokenOptions, expiresIn: '15m' });
  for (const token of [expired, wrongAlgorithm, badSignature]) await request(app).get('/api/v1/auth/me').set('Cookie', `incidentdesk_session=${token}`).expect(401);
  assert.equal(lookups, 0);
});

test('expired or malformed session cookies can initialize CSRF and log in again', async () => {
  const user = { id: 'recovered-user', name: 'Recovered User', email: 'recovered@example.test', role: 'reporter', isActive: true, lastLoginAt: new Date(), createdAt: new Date() };
  const renewedToken = jwt.sign({}, config.JWT_SECRET, { subject: user.id, issuer: 'incidentdesk', audience: 'incidentdesk-client', expiresIn: '15m' });
  const app = createApp({ userRepository: { findById: async () => user }, authService: { login: async () => ({ user, token: renewedToken }) } });
  const expiredSession = jwt.sign({}, config.JWT_SECRET, { subject: 'old-user', issuer: 'incidentdesk', audience: 'incidentdesk-client', expiresIn: -1 });
  for (const staleSession of [expiredSession, 'malformed-session-cookie']) {
    const initialized = await request(app).get('/api/v1/auth/csrf').set('Cookie', `incidentdesk_session=${staleSession}`).expect(200);
    const csrfCookie = initialized.headers['set-cookie'].find((cookie) => cookie.startsWith('incidentdesk_csrf=')).split(';')[0];
    const login = await request(app).post('/api/v1/auth/login').set('Cookie', `incidentdesk_session=${staleSession}; ${csrfCookie}`).set('X-CSRF-Token', initialized.body.data.token).send({ email: user.email, password: 'legacy-password' }).expect(200);
    assert.equal(login.body.data.user.id, user.id);
    assert.notEqual(login.body.data.csrfToken, initialized.body.data.token);
    const newSession = login.headers['set-cookie'].find((cookie) => cookie.startsWith('incidentdesk_session=')).split(';')[0];
    await request(app).get('/api/v1/auth/me').set('Cookie', newSession).expect(200);
  }
});

test('role middleware returns 401 and 403, then permits the required role', async () => {
  const authentication = createAuthMiddleware({ userRepository: { findById: async () => null } });
  const app = express();
  app.get('/admin', (req, _res, next) => { req.user = { role: 'reporter', isActive: true }; next(); }, authentication.requireRole('admin'), (_req, res) => res.json({ success: true }));
  app.get('/anonymous', authentication.requireRole('admin'), (_req, res) => res.json({ success: true }));
  const forbidden = await request(app).get('/admin').expect(403);
  assert.equal(forbidden.body.error.code, 'FORBIDDEN');
  const anonymous = await request(app).get('/anonymous').expect(401);
  assert.equal(anonymous.body.error.code, 'UNAUTHENTICATED');
});

test('a valid session token uses the current stored role after a live role change', async () => {
  const userId = randomUUID();
  const storedUser = { id: userId, role: 'admin', isActive: true };
  const authentication = createAuthMiddleware({ userRepository: { findById: async (id) => String(id) === userId ? storedUser : null }, config });
  const app = express();
  app.use(cookieParser());
  app.get('/session-role', authentication.authenticate, authentication.requireActiveAccount, (req, res) => res.json({ role: req.user.role }));
  app.get('/admin-only', authentication.authenticate, authentication.requireRole('admin'), (_req, res) => res.json({ success: true }));
  const token = jwt.sign({}, config.JWT_SECRET, { subject: userId, expiresIn: '15m', issuer: 'incidentdesk', audience: 'incidentdesk-client', algorithm: 'HS256' });
  const cookie = `${AUTH_COOKIE_NAME}=${token}`;

  assert.equal((await request(app).get('/session-role').set('Cookie', cookie).expect(200)).body.role, 'admin');
  await request(app).get('/admin-only').set('Cookie', cookie).expect(200);
  storedUser.role = 'reporter';
  assert.equal((await request(app).get('/session-role').set('Cookie', cookie).expect(200)).body.role, 'reporter');
  const denied = await request(app).get('/admin-only').set('Cookie', cookie).expect(403);
  assert.equal(denied.body.error.code, 'FORBIDDEN');
});
