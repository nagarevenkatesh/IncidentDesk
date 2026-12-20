import test, { after, afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnvironment } from '../src/config/env.js';
import { ActivityLog } from '../src/models/ActivityLog.js';
import { Counter } from '../src/models/Counter.js';
import { Notification } from '../src/models/Notification.js';
import { Incident } from '../src/models/Incident.js';
import { User } from '../src/models/User.js';
import { setupIsolatedTestEnvironment } from './testDatabaseSetup.js';
import { createIncidentSchema, incidentListQuerySchema } from '../src/validation/incidentSchemas.js';
import { createUserManagementService } from '../src/services/userManagementService.js';
import { withStaffGuard } from '../src/services/staffGuard.js';
import { planLegacyReferenceIndexMigration, removeLegacyReferenceIndex } from '../scripts/migrateLegacyIncidentReferenceIndex.js';

const config = parseEnvironment();
const testUserIds = new Set();
const testIncidentIds = new Set();
const testEmails = new Set();
const database = await setupIsolatedTestEnvironment({
  applicationUri: config.MONGODB_URI,
  testUri: config.MONGODB_TEST_URI,
  suiteName: 'incidents',
  connect: (uri) => connectDatabase(uri, { serverSelectionTimeoutMS: 1500 }),
  createApplication: () => createApp({ clientOrigin: config.CLIENT_ORIGIN, authRateLimitOptions: { windowMs: 15 * 60 * 1000, limit: 100 } }),
});
const app = database.available ? database.app : undefined;
if (!database.available) process.stdout.write(`Incident integration tests skipped: ${database.skipReason}.\n`);

async function cleanupFixtures() {
  const ids = [...testIncidentIds];
  if (ids.length) await ActivityLog.deleteMany({ incidentId: { $in: ids } });
  if (ids.length) await Notification.deleteMany({ incident: { $in: ids } });
  if (ids.length) await Incident.deleteMany({ _id: { $in: ids } });
  if (testUserIds.size) await User.deleteMany({ _id: { $in: [...testUserIds] } });
  if (testEmails.size) await User.deleteMany({ email: { $in: [...testEmails] } });
  testIncidentIds.clear(); testUserIds.clear(); testEmails.clear();
}

function accountValues(role) {
  const email = `${role}-${randomUUID()}@example.test`;
  testEmails.add(email);
  return { name: `${role} test account`, email, password: 'A-secure-test-password-42', role };
}

async function createAccount(role) {
  const values = accountValues(role);
  const passwordHash = await bcrypt.hash(values.password, 10);
  const user = await User.create({ name: values.name, email: values.email, passwordHash, role: values.role, isActive: true });
  testUserIds.add(user.id);
  return { user, ...values };
}

async function authenticatedAgent(account) {
  const agent = request.agent(app);
  const csrf = (await agent.get('/api/v1/auth/csrf').expect(200)).body.data.token;
  await agent.post('/api/v1/auth/login').set('X-CSRF-Token', csrf).send({ email: account.email, password: account.password }).expect(200);
  const sessionCsrf = (await agent.get('/api/v1/auth/csrf').expect(200)).body.data.token;
  return { agent, csrf: sessionCsrf };
}

async function report(agent, csrf, extra = {}) {
  const response = await agent.post('/api/v1/incidents').set('X-CSRF-Token', csrf).send({
    title: `Workstation access issue ${randomUUID().slice(0, 5)}`,
    description: 'The employee cannot access the assigned workstation after a system restart.',
    category: 'access', priority: 'high', ...extra,
  }).expect(201);
  testIncidentIds.add(response.body.data.incident.id);
  return response.body.data.incident;
}

describe('incident management integration (suite-isolated MongoDB test database)', { skip: database.available ? false : 'MongoDB test database is unavailable; incident integration tests were not run' }, () => {
  after(async () => {
    if (!database.available) return;
    await cleanupFixtures();
    await disconnectDatabase();
  });
  afterEach(async () => { if (database.available) await cleanupFixtures(); });

  test('reporters create incidents with server-owned identity and receive atomic references', async () => {
    const reporter = await createAccount('reporter');
    const { agent, csrf } = await authenticatedAgent(reporter);
    const incident = await report(agent, csrf);
    assert.match(incident.referenceNumber, /^INC-\d{4}-\d{6}$/);
    assert.equal(incident.status, 'reported');
    assert.equal(incident.reportedBy.id, reporter.user.id);
    assert.equal(incident.priority, 'high');
    assert.equal(incident.slaTargetMinutes, 1440);
    assert.equal(new Date(incident.slaDueAt).getTime() - new Date(incident.createdAt).getTime(), 1440 * 60_000);
    assert.equal(typeof incident.version, 'number');
    const concurrent = await Promise.all(Array.from({ length: 5 }, () => report(agent, csrf)));
    const created = [incident, ...concurrent];
    const references = created.map((item) => item.referenceNumber);
    assert.equal(new Set(references).size, created.length);
    assert.ok(references.every((reference) => /^INC-\d{4}-\d{6}$/.test(reference)));
    const sequences = references.map((reference) => Number(reference.slice(-6)));
    assert.equal(new Set(sequences).size, created.length);
    const persisted = await Incident.find({ _id: { $in: created.map((item) => item.id) } }).select('referenceNumber title reportedBy').lean();
    assert.equal(persisted.length, created.length);
    assert.deepEqual(new Set(persisted.map((item) => item.referenceNumber)), new Set(references));
    assert.ok(persisted.every((item) => String(item.reportedBy) === reporter.user.id));
    await agent.post('/api/v1/incidents').set('X-CSRF-Token', csrf).send({ title: 'Invalid assignment attempt', description: 'This request must not provide a reporter identity.', category: 'access', reportedBy: String(reporter.user._id) }).expect(400);
    const createdLog = await ActivityLog.findOne({ incidentId: incident.id, action: 'incident_created' });
    assert.ok(createdLog);
    assert.equal(JSON.stringify(createdLog).toLowerCase().includes('passwordhash'), false);
  });

  test('stale yearly counters reconcile past existing references without changing records', async () => {
    const reporter = await createAccount('reporter');
    const { agent, csrf } = await authenticatedAgent(reporter);
    const year = new Date().getUTCFullYear();
    const existing = await Incident.create({
      referenceNumber: `INC-${year}-000004`, title: 'Existing counter reconciliation record',
      description: 'This test-owned record is retained while the counter is repaired.', category: 'software',
      priority: 'medium', reportedBy: reporter.user._id,
    });
    testIncidentIds.add(existing.id);
    await Counter.updateOne({ _id: `incident:${year}` }, { $set: { sequence: 3 } }, { upsert: true });

    const created = await report(agent, csrf, { title: 'Counter reconciliation new record' });

    assert.equal(created.referenceNumber, `INC-${year}-000005`);
    const preserved = await Incident.findById(existing.id).select('referenceNumber title').lean();
    assert.equal(preserved.referenceNumber, `INC-${year}-000004`);
    assert.equal(preserved.title, 'Existing counter reconciliation record');
    assert.equal((await Counter.findById(`incident:${year}`).lean()).sequence, 5);
  });

  test('incidents with identical titles persist with different unique reference numbers', async () => {
    const reporter = await createAccount('reporter');
    const { agent, csrf } = await authenticatedAgent(reporter);
    const title = `Repeated incident title ${randomUUID().slice(0, 8)}`;
    const first = await report(agent, csrf, { title });
    const second = await report(agent, csrf, { title });

    assert.equal(first.title, second.title);
    assert.notEqual(first.referenceNumber, second.referenceNumber);
    assert.equal(await Incident.countDocuments({ title, referenceNumber: { $in: [first.referenceNumber, second.referenceNumber] } }), 2);
  });

  test('approved legacy reference-index migration preserves current uniqueness and allows repeated and concurrent creation', async () => {
    const reporter = await createAccount('reporter');
    const { agent, csrf } = await authenticatedAgent(reporter);
    const legacyIndexName = 'legacy_reference_1';
    await Incident.collection.createIndex({ reference: 1 }, { name: legacyIndexName, unique: true });
    try {
      const indexes = await Incident.collection.indexes();
      const duplicateGroups = await Incident.aggregate([
        { $group: { _id: '$referenceNumber', count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
        { $count: 'groups' },
      ]);
      const plan = planLegacyReferenceIndexMigration({
        indexes,
        schemaIndexes: Incident.schema.indexes(),
        legacyReferenceValueCount: await Incident.countDocuments({ reference: { $exists: true, $nin: [null, ''] } }),
        missingReferenceNumberCount: await Incident.countDocuments({ $or: [{ referenceNumber: { $exists: false } }, { referenceNumber: null }, { referenceNumber: '' }] }),
        duplicateReferenceNumberGroups: duplicateGroups[0]?.groups ?? 0,
      });
      assert.equal(plan.canRemove, true);
      assert.equal(plan.legacyIndex.name, legacyIndexName);
      assert.equal(plan.legacyIndex.unique, true);
      const migration = await removeLegacyReferenceIndex({ collection: Incident.collection, expectedIndexName: legacyIndexName, confirmedIndexName: legacyIndexName });
      assert.equal(migration.removed, true);
      const remainingIndexes = await Incident.collection.indexes();
      assert.equal(remainingIndexes.some((index) => index.name === legacyIndexName), false);
      assert.equal(remainingIndexes.filter((index) => index.key.referenceNumber === 1 && index.unique).length, 1);

      const title = `Repeated post-migration title ${randomUUID().slice(0, 6)}`;
      const created = await Promise.all([
        report(agent, csrf, { title }),
        report(agent, csrf, { title }),
        ...Array.from({ length: 5 }, (_, index) => report(agent, csrf, { title: `Concurrent post-migration ${index} ${randomUUID().slice(0, 4)}` })),
      ]);
      const references = created.map((item) => item.referenceNumber);
      assert.equal(new Set(references).size, created.length);
      assert.equal(created[0].title, created[1].title);
      assert.ok(references.every((reference) => /^INC-\d{4}-\d{6}$/.test(reference)));
    } finally {
      const after = await Incident.collection.indexes();
      if (after.some((index) => index.name === legacyIndexName)) await Incident.collection.dropIndex(legacyIndexName);
    }
  });

  test('incident listing is scoped, paginated, filterable and search-safe', async () => {
    const reporter = await createAccount('reporter');
    const otherReporter = await createAccount('reporter');
    const { agent, csrf } = await authenticatedAgent(reporter);
    const incident = await report(agent, csrf, { title: 'Network access search fixture', category: 'network', priority: 'critical' });
    const other = await authenticatedAgent(otherReporter);
    const otherIncident = await report(other.agent, other.csrf, { title: 'Other reporter record' });
    const list = await agent.get('/api/v1/incidents').query({ page: '1', pageSize: '1', search: 'Network.*access', category: 'network', sort: 'createdAt', direction: 'desc' }).expect(200);
    assert.equal(list.body.data.pagination.total, 0);
    const exact = await agent.get('/api/v1/incidents').query({ search: incident.referenceNumber, pageSize: '10' }).expect(200);
    assert.equal(exact.body.data.pagination.total, 1);
    assert.equal(exact.body.data.incidents[0].id, incident.id);
    await agent.get(`/api/v1/incidents/${otherIncident.id}`).expect(404);
    await agent.get(`/api/v1/incidents/${otherIncident.id}/activity`).expect(404);
    await agent.get('/api/v1/incidents').query({ $where: 'true' }).expect(400);
    await agent.get('/api/v1/incidents').query({ pageSize: 1000 }).expect(400);
    await agent.get('/api/v1/incidents').query({ assigneeId: String(reporter.user._id) }).expect(403);
  });

  test('CSV export applies role scope and filters and neutralizes formula titles', async () => {
    const reporter = await createAccount('reporter');
    const otherReporter = await createAccount('reporter');
    const admin = await createAccount('admin');
    const reporterSession = await authenticatedAgent(reporter);
    const otherSession = await authenticatedAgent(otherReporter);
    const own = await report(reporterSession.agent, reporterSession.csrf, { title: '=SUM(1,2)', priority: 'high' });
    const privateIncident = await report(otherSession.agent, otherSession.csrf, { title: 'Private exported fixture', priority: 'high' });
    const ownExport = await reporterSession.agent.get('/api/v1/incidents/export').query({ priority: 'high', search: own.referenceNumber }).expect(200);
    assert.match(ownExport.headers['content-type'], /text\/csv; charset=utf-8/);
    assert.match(ownExport.headers['content-disposition'], /^attachment; filename="incidentdesk-incidents-/);
    assert.equal(ownExport.headers['cache-control'], 'no-store, private');
    assert.match(ownExport.text, /'=SUM\(1,2\)/);
    assert.ok(!ownExport.text.includes(privateIncident.referenceNumber));
    const adminSession = await authenticatedAgent(admin);
    const adminExport = await adminSession.agent.get('/api/v1/incidents/export').query({ priority: 'high' }).expect(200);
    assert.ok(adminExport.text.includes(own.referenceNumber));
    assert.ok(adminExport.text.includes(privateIncident.referenceNumber));
  });

  test('admins assign active technicians and role-scoped lifecycle transitions reject stale versions', async () => {
    const reporter = await createAccount('reporter');
    const technician = await createAccount('technician');
    const replacementTechnician = await createAccount('technician');
    const admin = await createAccount('admin');
    const reporterSession = await authenticatedAgent(reporter);
    const incident = await report(reporterSession.agent, reporterSession.csrf);
    const adminSession = await authenticatedAgent(admin);
    const techSession = await authenticatedAgent(technician);
    const replacementSession = await authenticatedAgent(replacementTechnician);
    await techSession.agent.get(`/api/v1/incidents/${incident.id}`).expect(404);
    await techSession.agent.patch(`/api/v1/incidents/${incident.id}/assign`).set('X-CSRF-Token', techSession.csrf).send({ assigneeId: String(technician.user._id), version: incident.version }).expect(403);
    await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/assign`).set('X-CSRF-Token', adminSession.csrf).send({ assigneeId: String(reporter.user._id), version: incident.version }).expect(400);
    const assignment = await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/assign`).set('X-CSRF-Token', adminSession.csrf).send({ assigneeId: String(technician.user._id), version: incident.version }).expect(200);
    assert.equal(assignment.body.data.incident.status, 'assigned');
    assert.equal(assignment.body.data.incident.assignedTo.id, technician.user.id);
    assert.equal(assignment.body.data.incident.slaDueAt, incident.slaDueAt);
    assert.equal(await Notification.countDocuments({ incident: incident.id, recipient: technician.user._id, type: 'incident_assigned' }), 1);
    const reassigned = await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/assign`).set('X-CSRF-Token', adminSession.csrf).send({ assigneeId: String(replacementTechnician.user._id), version: assignment.body.data.incident.version }).expect(200);
    assert.equal(reassigned.body.data.incident.slaDueAt, incident.slaDueAt);
    await techSession.agent.get(`/api/v1/incidents/${incident.id}`).expect(404);
    const oldAssignmentNotice = (await techSession.agent.get('/api/v1/notifications').expect(200)).body.data.notifications.find((item) => item.type === 'incident_reassigned');
    assert.equal(oldAssignmentNotice.incident, null);
    assert.equal(oldAssignmentNotice.message, 'An incident assignment changed and is no longer assigned to you.');
    const replacementNotice = (await replacementSession.agent.get('/api/v1/notifications').expect(200)).body.data.notifications.find((item) => item.type === 'incident_reassigned');
    assert.equal(replacementNotice.incident.id, incident.id);
    await replacementSession.agent.patch(`/api/v1/incidents/${incident.id}/status`).set('X-CSRF-Token', replacementSession.csrf).send({ status: 'in_progress', version: incident.version }).expect(409);
    const inProgress = await replacementSession.agent.patch(`/api/v1/incidents/${incident.id}/status`).set('X-CSRF-Token', replacementSession.csrf).send({ status: 'in_progress', version: reassigned.body.data.incident.version }).expect(200);
    await replacementSession.agent.patch(`/api/v1/incidents/${incident.id}/status`).set('X-CSRF-Token', replacementSession.csrf).send({ status: 'resolved', version: inProgress.body.data.incident.version }).expect(400);
    const resolved = await replacementSession.agent.patch(`/api/v1/incidents/${incident.id}/status`).set('X-CSRF-Token', replacementSession.csrf).send({ status: 'resolved', resolutionNotes: 'Reapplied the approved workstation access policy.', version: inProgress.body.data.incident.version }).expect(200);
    assert.equal(resolved.body.data.incident.slaStatus, resolved.body.data.incident.resolvedAt <= resolved.body.data.incident.slaDueAt ? 'met' : 'missed');
    assert.equal(await Notification.countDocuments({ incident: incident.id, recipient: reporter.user._id, type: 'incident_resolved' }), 1);
    await replacementSession.agent.patch(`/api/v1/incidents/${incident.id}/status`).set('X-CSRF-Token', replacementSession.csrf).send({ status: 'closed', version: resolved.body.data.incident.version }).expect(403);
    const resolvedPriorityUpdate = await adminSession.agent.patch(`/api/v1/incidents/${incident.id}`).set('X-CSRF-Token', adminSession.csrf).send({ priority: 'critical', version: resolved.body.data.incident.version }).expect(200);
    assert.equal(resolvedPriorityUpdate.body.data.incident.slaDueAt, resolved.body.data.incident.slaDueAt);
    assert.equal(resolvedPriorityUpdate.body.data.incident.slaOutcome, resolved.body.data.incident.slaOutcome);
    const closed = await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/status`).set('X-CSRF-Token', adminSession.csrf).send({ status: 'closed', version: resolvedPriorityUpdate.body.data.incident.version }).expect(200);
    assert.ok(closed.body.data.incident.closedAt);
    assert.equal(closed.body.data.incident.slaOutcome, resolved.body.data.incident.slaOutcome);
    assert.equal((await reporterSession.agent.get('/api/v1/incidents').query({ slaStatus: closed.body.data.incident.slaOutcome }).expect(200)).body.data.pagination.total, 1);
    await adminSession.agent.patch(`/api/v1/incidents/${incident.id}`).set('X-CSRF-Token', adminSession.csrf).send({ title: 'Cannot edit closed issue', version: closed.body.data.incident.version }).expect(409);
    const timeline = await adminSession.agent.get(`/api/v1/incidents/${incident.id}/activity`).query({ page: '1', pageSize: '2' }).expect(200);
    assert.equal(timeline.body.data.activities.length, 2);
    assert.ok(timeline.body.data.activities[0].createdAt <= timeline.body.data.activities[1].createdAt);
    const allActivity = await adminSession.agent.get(`/api/v1/incidents/${incident.id}/activity`).query({ page: '1', pageSize: '20' }).expect(200);
    assert.deepEqual(allActivity.body.data.activities.map((item) => item.action), ['incident_created', 'technician_assigned', 'technician_reassigned', 'status_changed', 'incident_resolved', 'incident_updated', 'incident_closed']);
    assert.equal(JSON.stringify(allActivity.body.data).toLowerCase().includes('passwordhash'), false);
  });

  test('priority changes recalculate the deadline from original creation without accepting SLA fields', async () => {
    const reporter = await createAccount('reporter');
    const { agent, csrf } = await authenticatedAgent(reporter);
    const incident = await report(agent, csrf, { priority: 'low' });
    const creationTime = new Date(incident.createdAt).getTime();
    assert.equal(incident.slaTargetMinutes, 4320);
    const update = await agent.patch(`/api/v1/incidents/${incident.id}`).set('X-CSRF-Token', csrf).send({ priority: 'critical', version: incident.version, slaDueAt: '2099-01-01T00:00:00.000Z' }).expect(400);
    assert.equal(update.body.error.code, 'VALIDATION_ERROR');
    const changed = await agent.patch(`/api/v1/incidents/${incident.id}`).set('X-CSRF-Token', csrf).send({ priority: 'critical', version: incident.version }).expect(200);
    assert.equal(changed.body.data.incident.slaTargetMinutes, 240);
    assert.equal(new Date(changed.body.data.incident.createdAt).getTime(), creationTime);
    assert.equal(new Date(changed.body.data.incident.slaDueAt).getTime(), creationTime + 240 * 60_000);
    const filtered = await agent.get('/api/v1/incidents').query({ slaStatus: 'on_track', priority: 'critical', search: incident.referenceNumber, pageSize: '1' }).expect(200);
    assert.equal(filtered.body.data.pagination.total, 1);
    assert.equal(filtered.body.data.incidents[0].slaStatus, 'on_track');
  });

  test('concurrent updates with the same incident version commit exactly once', async () => {
    const reporter = await createAccount('reporter');
    const admin = await createAccount('admin');
    const reporterSession = await authenticatedAgent(reporter);
    const adminSession = await authenticatedAgent(admin);
    const incident = await report(reporterSession.agent, reporterSession.csrf, { title: 'Original concurrency title' });
    const outcomes = await Promise.all([
      adminSession.agent.patch(`/api/v1/incidents/${incident.id}`).set('X-CSRF-Token', adminSession.csrf).send({ title: 'Concurrent update alpha', version: incident.version }),
      adminSession.agent.patch(`/api/v1/incidents/${incident.id}`).set('X-CSRF-Token', adminSession.csrf).send({ title: 'Concurrent update bravo', version: incident.version }),
    ]);
    assert.deepEqual(outcomes.map((response) => response.status).sort(), [200, 409]);
    const successful = outcomes.find((response) => response.status === 200);
    const conflict = outcomes.find((response) => response.status === 409);
    assert.equal(conflict.body.error.code, 'VERSION_CONFLICT');
    const stored = await Incident.findById(incident.id).lean();
    assert.equal(stored.__v, incident.version + 1);
    assert.equal(stored.title, successful.body.data.incident.title);
    assert.ok(['Concurrent update alpha', 'Concurrent update bravo'].includes(stored.title));
  });

  test('admins can list users safely and cannot alter technicians with unresolved assignments', async () => {
    const admin = await createAccount('admin');
    const technician = await createAccount('technician');
    const reporter = await createAccount('reporter');
    const adminSession = await authenticatedAgent(admin);
    const reporterSession = await authenticatedAgent(reporter);
    const incident = await report(reporterSession.agent, reporterSession.csrf);
    await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/assign`).set('X-CSRF-Token', adminSession.csrf).send({ assigneeId: String(technician.user._id), version: incident.version }).expect(200);
    await adminSession.agent.patch(`/api/v1/users/${technician.user.id}/status`).set('X-CSRF-Token', adminSession.csrf).send({ isActive: false }).expect(409);
    const list = await adminSession.agent.get('/api/v1/users').query({ page: '1', pageSize: '50', search: 'test account' }).expect(200);
    assert.equal(list.body.data.users.some((item) => 'passwordHash' in item), false);
    await reporterSession.agent.get('/api/v1/users').expect(403);
    await adminSession.agent.get('/api/v1/users/technicians').expect(200);
  });

  test('staff guard serializes concurrent administrative and assignment operations', async () => {
    let active = 0;
    let maximumConcurrent = 0;
    const guardedOperation = () => withStaffGuard(async () => {
      active += 1;
      maximumConcurrent = Math.max(maximumConcurrent, active);
      await new Promise((resolve) => setTimeout(resolve, 40));
      active -= 1;
    });
    const results = await Promise.allSettled([guardedOperation(), guardedOperation()]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter((result) => result.status === 'rejected' && result.reason.code === 'STAFF_CHANGE_IN_PROGRESS').length, 1);
    assert.equal(maximumConcurrent, 1);
  });
});

test('incident schemas reject unknown fields and unsafe pagination without MongoDB', () => {
  assert.equal(createIncidentSchema.safeParse({ title: 'A valid issue title', description: 'A detailed enough description.', category: 'software', reporterId: 'somebody' }).success, false);
  assert.equal(incidentListQuerySchema.safeParse({ page: '1', pageSize: '1000' }).success, false);
  assert.equal(incidentListQuerySchema.safeParse({ $where: 'true' }).success, false);
});

function makeMemoryUsers(roles) {
  const users = roles.map(({ role, isActive = true }) => {
    const id = randomUUID();
    return { _id: id, id, name: `${role} fixture`, email: `${id}@example.test`, role, isActive, save: async function save() { return this; } };
  });
  const UserModel = {
    findById: async (id) => users.find((user) => user.id === id) ?? null,
    countDocuments: async (filter) => users.filter((user) => Object.entries(filter).every(([key, value]) => user[key] === value)).length,
  };
  const IncidentModel = { exists: async (filter) => roles.some((item) => item.assignedTo === filter.assignedTo && filter.status.$in.includes(item.status)) };
  const service = createUserManagementService({ UserModel, IncidentModel, staffGuard: async (operation) => operation() });
  return { users, service };
}

test('only active administrator cannot be deactivated or demoted', async () => {
  for (const operation of ['deactivate', 'demote']) {
    const { users, service } = makeMemoryUsers([{ role: 'admin' }]);
    const admin = users[0];
    await assert.rejects(operation === 'deactivate' ? service.updateStatus(admin.id, false) : service.updateRole(admin.id, 'technician'), (error) => error.status === 409 && error.code === 'LAST_ACTIVE_ADMIN');
    assert.equal(admin.role, 'admin');
    assert.equal(admin.isActive, true);
  }
});

test('staff changes are permitted when another active administrator remains', async () => {
  const { users, service } = makeMemoryUsers([{ role: 'admin' }, { role: 'admin' }, { role: 'admin' }]);
  await service.updateStatus(users[0].id, false);
  await service.updateRole(users[1].id, 'technician');
  assert.equal(users.filter((user) => user.role === 'admin' && user.isActive).length, 1);
});

test('inactive administrators do not count toward the active administrator invariant', async () => {
  const { users, service } = makeMemoryUsers([{ role: 'admin' }, { role: 'admin', isActive: false }]);
  await assert.rejects(service.updateStatus(users[0].id, false), (error) => error.status === 409 && error.code === 'LAST_ACTIVE_ADMIN');
  await assert.rejects(service.updateRole(users[0].id, 'reporter'), (error) => error.status === 409 && error.code === 'LAST_ACTIVE_ADMIN');
});

test('technicians with unresolved assignments cannot be deactivated or demoted', async () => {
  const id = randomUUID();
  const technician = { _id: id, id, name: 'Technician fixture', email: `${id}@example.test`, role: 'technician', isActive: true, save: async function save() { return this; } };
  const assignedModel = { findById: async () => technician, countDocuments: async () => 0 };
  const assignedIncidentModel = { exists: async () => true };
  const guardedService = createUserManagementService({ UserModel: assignedModel, IncidentModel: assignedIncidentModel, staffGuard: async (operation) => operation() });
  await assert.rejects(guardedService.updateStatus(technician.id, false), (error) => error.status === 409 && error.code === 'TECHNICIAN_HAS_OPEN_INCIDENTS');
  await assert.rejects(guardedService.updateRole(technician.id, 'reporter'), (error) => error.status === 409 && error.code === 'TECHNICIAN_HAS_OPEN_INCIDENTS');
  assert.equal(technician.role, 'technician');
  assert.equal(technician.isActive, true);
});

test('technician role and status changes are allowed after unresolved work is gone', async () => {
  const id = randomUUID();
  const technician = { _id: id, id, name: 'Technician fixture', email: `${id}@example.test`, role: 'technician', isActive: true, save: async function save() { return this; } };
  const UserModel = { findById: async () => technician, countDocuments: async () => 0 };
  const IncidentModel = { exists: async () => false };
  const service = createUserManagementService({ UserModel, IncidentModel, staffGuard: async (operation) => operation() });
  await service.updateStatus(technician.id, false);
  assert.equal(technician.isActive, false);
  technician.isActive = true;
  await service.updateRole(technician.id, 'reporter');
  assert.equal(technician.role, 'reporter');
});
