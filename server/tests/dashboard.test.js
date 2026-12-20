import test, { after, afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnvironment } from '../src/config/env.js';
import { ActivityLog } from '../src/models/ActivityLog.js';
import { Incident } from '../src/models/Incident.js';
import { User } from '../src/models/User.js';
import { makeUtcRange, normalizeDistribution } from '../src/services/dashboardService.js';
import { setupIsolatedTestEnvironment } from './testDatabaseSetup.js';

const config = parseEnvironment();
const userIds = new Set();
const incidentIds = new Set();
const emails = new Set();
const database = await setupIsolatedTestEnvironment({
  applicationUri: config.MONGODB_URI,
  testUri: config.MONGODB_TEST_URI,
  suiteName: 'dashboard',
  connect: (uri) => connectDatabase(uri, { serverSelectionTimeoutMS: 1500 }),
  createApplication: () => createApp({ clientOrigin: config.CLIENT_ORIGIN, authRateLimitOptions: { windowMs: 60_000, limit: 100 } }),
});
if (!database.available) process.stdout.write(`Dashboard integration tests skipped: ${database.skipReason}.\n`);

async function cleanup() {
  if (incidentIds.size) await ActivityLog.deleteMany({ incidentId: { $in: [...incidentIds] } });
  if (incidentIds.size) await Incident.deleteMany({ _id: { $in: [...incidentIds] } });
  if (userIds.size) await User.deleteMany({ _id: { $in: [...userIds] } });
  if (emails.size) await User.deleteMany({ email: { $in: [...emails] } });
  incidentIds.clear(); userIds.clear(); emails.clear();
}

async function account(role) {
  const email = `${role}-${randomUUID()}@dashboard.test`;
  const password = 'Dashboard-test-password-42';
  emails.add(email);
  const user = await User.create({ name: `${role} dashboard`, email, passwordHash: await bcrypt.hash(password, 10), role, isActive: true });
  userIds.add(user.id);
  const agent = request.agent(database.app);
  const csrf = (await agent.get('/api/v1/auth/csrf').expect(200)).body.data.token;
  await agent.post('/api/v1/auth/login').set('X-CSRF-Token', csrf).send({ email, password }).expect(200);
  const sessionCsrf = (await agent.get('/api/v1/auth/csrf').expect(200)).body.data.token;
  return { user, agent, csrf: sessionCsrf };
}

async function incident(reporter, { assignedTo = null, status = 'reported', priority = 'medium', createdAt = new Date() } = {}) {
  const row = await Incident.create({ referenceNumber: `INC-${randomUUID().replaceAll('-', '').slice(0, 24)}`, title: `Dashboard fixture ${randomUUID().slice(0, 6)}`, description: 'A generated fixture for role scoped dashboard integration.', category: 'software', priority, status, reportedBy: reporter._id, assignedTo, createdAt, updatedAt: createdAt, resolvedAt: ['resolved', 'closed'].includes(status) ? createdAt : null });
  incidentIds.add(row.id);
  await ActivityLog.create({ incidentId: row._id, actorId: reporter._id, action: 'incident_created', metadata: { source: 'generated test fixture' }, createdAt });
  return row;
}

test('UTC date ranges include complete calendar days and zero-filled bucket dates', () => {
  const result = makeUtcRange('7d', new Date('2026-02-04T23:59:59.000Z'));
  assert.equal(result.start.toISOString(), '2026-01-29T00:00:00.000Z');
  assert.equal(result.endExclusive.toISOString(), '2026-02-05T00:00:00.000Z');
  assert.equal(result.dates.length, 7);
  assert.deepEqual(result.dates.slice(-2), ['2026-02-03', '2026-02-04']);
});

test('priority distributions return labelled counts in stable enum order and fill missing priorities', () => {
  const distribution = normalizeDistribution([
    { _id: 'critical', count: 4 },
    { _id: 'high', count: 1 },
    { _id: 'low', count: 2 },
    { _id: 'medium', count: 3 },
  ], ['low', 'medium', 'high', 'critical']);
  assert.deepEqual(distribution, [
    { key: 'low', count: 2 },
    { key: 'medium', count: 3 },
    { key: 'high', count: 1 },
    { key: 'critical', count: 4 },
  ]);
  assert.deepEqual(normalizeDistribution([{ _id: 'critical', count: 1 }], ['low', 'medium', 'high', 'critical']), [
    { key: 'low', count: 0 },
    { key: 'medium', count: 0 },
    { key: 'high', count: 0 },
    { key: 'critical', count: 1 },
  ]);
});

describe('dashboard role-scoped MongoDB integration (suite-isolated MongoDB test database)', { skip: database.available ? false : 'MongoDB test database is unavailable; dashboard integration was not run' }, () => {
  after(async () => { if (database.available) { await cleanup(); await disconnectDatabase(); } });
  afterEach(async () => { if (database.available) await cleanup(); });

  test('reporter metrics, incidents, activity, and distributions exclude another reporter', async () => {
    const reporter = await account('reporter');
    const other = await account('reporter');
    const own = await incident(reporter.user, { priority: 'critical' });
    const privateIncident = await incident(other.user, { priority: 'high' });
    const response = await reporter.agent.get('/api/v1/dashboard').query({ range: '7d' }).expect(200);
    const data = response.body.data;
    assert.equal(data.summary.reported.total, 1);
    assert.equal(data.summary.reported.active, 1);
    assert.equal(data.technicianWorkload, null);
    assert.deepEqual(data.distribution.priorities, [
      { key: 'low', count: 0 },
      { key: 'medium', count: 0 },
      { key: 'high', count: 0 },
      { key: 'critical', count: 1 },
    ]);
    assert.ok(data.recentIncidents.some((row) => row.id === String(own._id)));
    assert.ok(data.recentIncidents.every((row) => row.id !== String(privateIncident._id)));
    assert.ok(data.recentActivity.some((row) => row.incident.id === String(own._id)));
    assert.ok(data.recentActivity.every((row) => row.incident.id !== String(privateIncident._id)));
    assert.equal(data.trends.created.length, 7);
  });

  test('empty reporter dashboard zero-fills all priority values and returns no incidents or activity', async () => {
    const reporter = await account('reporter');
    const data = (await reporter.agent.get('/api/v1/dashboard').expect(200)).body.data;
    assert.equal(data.summary.reported.total, 0);
    assert.deepEqual(data.distribution.priorities, [
      { key: 'low', count: 0 },
      { key: 'medium', count: 0 },
      { key: 'high', count: 0 },
      { key: 'critical', count: 0 },
    ]);
    assert.deepEqual(data.recentIncidents, []);
    assert.deepEqual(data.recentActivity, []);
    assert.ok(data.trends.created.every((bucket) => bucket.count === 0));
    assert.ok(data.trends.resolved.every((bucket) => bucket.count === 0));
  });

  test('priority counts match each generated incident and exclude another reporter', async () => {
    const reporter = await account('reporter');
    const other = await account('reporter');
    for (const priority of ['low', 'medium', 'high', 'critical']) await incident(reporter.user, { priority });
    await incident(other.user, { priority: 'critical' });
    const data = (await reporter.agent.get('/api/v1/dashboard').expect(200)).body.data;
    assert.deepEqual(data.distribution.priorities, [
      { key: 'low', count: 1 },
      { key: 'medium', count: 1 },
      { key: 'high', count: 1 },
      { key: 'critical', count: 1 },
    ]);
    assert.equal(data.summary.reported.total, 4);
    assert.equal(data.recentIncidents.length, 4);
    assert.ok(data.recentIncidents.every((item) => String(item.reportedBy.id) === String(reporter.user.id)));
    assert.ok(data.recentActivity.every((activity) => data.recentIncidents.some((item) => item.id === activity.incident.id)));
  });

  test('resolved incidents on either side of UTC midnight occupy distinct visible trend buckets', async () => {
    const reporter = await account('reporter');
    const otherReporter = await account('reporter');
    const now = new Date();
    const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const beforeMidnight = await incident(reporter.user, { status: 'resolved', priority: 'high', createdAt: new Date(midnight.getTime() - 1) });
    const afterMidnight = await incident(reporter.user, { status: 'resolved', priority: 'high', createdAt: midnight });
    const hidden = await incident(otherReporter.user, { status: 'resolved', priority: 'critical', createdAt: midnight });

    const data = (await reporter.agent.get('/api/v1/dashboard').query({ range: '7d' }).expect(200)).body.data;
    const createdBuckets = new Map(data.trends.created.map((bucket) => [bucket.date, bucket.count]));
    const resolvedBuckets = new Map(data.trends.resolved.map((bucket) => [bucket.date, bucket.count]));
    const priorDate = new Date(midnight.getTime() - 1).toISOString().slice(0, 10);
    const currentDate = midnight.toISOString().slice(0, 10);
    assert.equal(createdBuckets.get(priorDate), 1);
    assert.equal(createdBuckets.get(currentDate), 1);
    assert.equal(resolvedBuckets.get(priorDate), 1);
    assert.equal(resolvedBuckets.get(currentDate), 1);
    assert.equal(data.trends.created.reduce((sum, bucket) => sum + bucket.count, 0), 2);
    assert.equal(data.trends.resolved.reduce((sum, bucket) => sum + bucket.count, 0), 2);
    assert.equal(data.summary.reported.total, 2);
    assert.equal(data.summary.reported.resolved, 2);
    assert.equal(Object.hasOwn(data.summary, 'resolutionCohortCreated'), false);
    assert.equal(Object.hasOwn(data.summary, 'resolutionRate'), false);
    assert.equal(data.range.timezone, 'UTC');
    assert.ok(data.recentIncidents.some((item) => item.id === String(beforeMidnight._id)));
    assert.ok(data.recentIncidents.some((item) => item.id === String(afterMidnight._id)));
    assert.ok(data.recentIncidents.every((item) => item.id !== String(hidden._id)));
  });

  test('technician assignment and report metrics are distinct and workload is admin only', async () => {
    const admin = await account('admin');
    const technician = await account('technician');
    const reporter = await account('reporter');
    await incident(reporter.user, { assignedTo: technician.user._id, status: 'assigned' });
    await incident(technician.user, { status: 'reported' });
    const techData = (await technician.agent.get('/api/v1/dashboard').expect(200)).body.data;
    assert.equal(techData.summary.assigned.total, 1);
    assert.equal(techData.summary.reported.total, 1);
    assert.equal(techData.technicianWorkload, null);
    const adminData = (await admin.agent.get('/api/v1/dashboard').expect(200)).body.data;
    assert.equal(adminData.summary.role, 'admin');
    assert.ok(Array.isArray(adminData.technicianWorkload));
    assert.ok(adminData.technicianWorkload.some((row) => row.id === String(technician.user._id) && row.active === 1));
  });
});
