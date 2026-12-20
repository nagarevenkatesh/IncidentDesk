import test, { after, afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnvironment } from '../src/config/env.js';
import { IncidentComment } from '../src/models/IncidentComment.js';
import { ActivityLog } from '../src/models/ActivityLog.js';
import { Notification } from '../src/models/Notification.js';
import { Incident } from '../src/models/Incident.js';
import { User } from '../src/models/User.js';
import { setupIsolatedTestEnvironment } from './testDatabaseSetup.js';

const config = parseEnvironment();
const userIds = new Set();
const emails = new Set();
const incidentIds = new Set();
const database = await setupIsolatedTestEnvironment({
  applicationUri: config.MONGODB_URI,
  testUri: config.MONGODB_TEST_URI,
  suiteName: 'comments',
  connect: (uri) => connectDatabase(uri, { serverSelectionTimeoutMS: 1500 }),
  createApplication: () => createApp({ clientOrigin: config.CLIENT_ORIGIN, authRateLimitOptions: { windowMs: 15 * 60 * 1000, limit: 100 } }),
});
const app = database.available ? database.app : undefined;
if (!database.available) process.stdout.write(`Comment integration tests skipped: ${database.skipReason}.\n`);

async function cleanup() {
  const ids = [...incidentIds];
  if (ids.length) await IncidentComment.deleteMany({ incident: { $in: ids } });
  if (ids.length) await ActivityLog.deleteMany({ incidentId: { $in: ids } });
  if (ids.length) await Notification.deleteMany({ incident: { $in: ids } });
  if (ids.length) await Incident.deleteMany({ _id: { $in: ids } });
  if (userIds.size) await User.deleteMany({ _id: { $in: [...userIds] } });
  if (emails.size) await User.deleteMany({ email: { $in: [...emails] } });
  incidentIds.clear(); userIds.clear(); emails.clear();
}

async function account(role) {
  const email = `${role}-${randomUUID()}@example.test`;
  const values = { name: `${role} Comment Tester`, email, password: 'Comment-test-password-42', role };
  emails.add(email);
  const user = await User.create({ name: values.name, email, passwordHash: await bcrypt.hash(values.password, 10), role, isActive: true });
  userIds.add(user.id);
  return { ...values, user };
}

async function session(user) {
  const agent = request.agent(app);
  const anonymousToken = (await agent.get('/api/v1/auth/csrf').expect(200)).body.data.token;
  await agent.post('/api/v1/auth/login').set('X-CSRF-Token', anonymousToken).send({ email: user.email, password: user.password }).expect(200);
  const csrf = (await agent.get('/api/v1/auth/csrf').expect(200)).body.data.token;
  return { agent, csrf };
}

async function createIncident(reporterSession) {
  const response = await reporterSession.agent.post('/api/v1/incidents').set('X-CSRF-Token', reporterSession.csrf).send({
    title: `Comment test incident ${randomUUID().slice(0, 5)}`,
    description: 'A test incident with enough detail to exercise discussion access.',
    category: 'software', priority: 'medium',
  }).expect(201);
  incidentIds.add(response.body.data.incident.id);
  return response.body.data.incident;
}

describe('incident comments integration (suite-isolated MongoDB test database)', { skip: database.available ? false : 'MongoDB test database is unavailable; comment integration tests were not run' }, () => {
  after(async () => { if (database.available) { await cleanup(); await disconnectDatabase(); } });
  afterEach(async () => { if (database.available) await cleanup(); });

  test('public and internal permissions, ownership isolation, reassignment, pagination counts, and safe authors', async () => {
    const reporter = await account('reporter');
    const otherReporter = await account('reporter');
    const admin = await account('admin');
    const firstTech = await account('technician');
    const nextTech = await account('technician');
    const reporterSession = await session(reporter);
    const otherSession = await session(otherReporter);
    const adminSession = await session(admin);
    const firstTechSession = await session(firstTech);
    const nextTechSession = await session(nextTech);
    const incident = await createIncident(reporterSession);
    await createIncident(otherSession);
    const path = `/api/v1/incidents/${incident.id}/comments`;
    const beforeComment = await Incident.findById(incident.id).lean();
    const activityCount = await ActivityLog.countDocuments({ incidentId: incident.id });
    const notificationCount = await Notification.countDocuments({ incident: incident.id });
    await reporterSession.agent.post(path).set('X-CSRF-Token', reporterSession.csrf).send({ body: 'Public progress update.' }).expect(201);
    const afterComment = await Incident.findById(incident.id).lean();
    for (const field of ['status', 'slaDueAt', 'slaTargetMinutes', 'assignedAt', 'startedAt', 'resolvedAt', 'closedAt', 'updatedAt', '__v']) assert.deepEqual(afterComment[field], beforeComment[field], `comment should not change incident ${field}`);
    assert.equal(await ActivityLog.countDocuments({ incidentId: incident.id }), activityCount);
    assert.equal(await Notification.countDocuments({ incident: incident.id }), notificationCount);
    await adminSession.agent.post(path).set('X-CSRF-Token', adminSession.csrf).send({ body: 'Internal diagnostic note.', visibility: 'internal' }).expect(201);
    await adminSession.agent.post(path).set('X-CSRF-Token', adminSession.csrf).send({ body: 'Second internal note.', visibility: 'internal' }).expect(201);
    const afterInternalNotes = await Incident.findById(incident.id).lean();
    for (const field of ['status', 'slaDueAt', 'slaTargetMinutes', 'assignedAt', 'startedAt', 'resolvedAt', 'closedAt', 'updatedAt', '__v']) assert.deepEqual(afterInternalNotes[field], beforeComment[field], `internal comments should not change incident ${field}`);
    assert.equal(await ActivityLog.countDocuments({ incidentId: incident.id }), activityCount);
    assert.equal(await Notification.countDocuments({ incident: incident.id }), notificationCount);
    const persistedComments = await IncidentComment.find({ incident: incident.id }).sort({ createdAt: 1, _id: 1 }).lean();
    assert.equal(persistedComments.length, 3);
    assert.deepEqual(persistedComments.map((item) => item.visibility), ['public', 'internal', 'internal']);
    assert.deepEqual(persistedComments.map((item) => item.body), ['Public progress update.', 'Internal diagnostic note.', 'Second internal note.']);
    const adminList = await adminSession.agent.get(path).query({ page: '1', pageSize: '20' }).expect(200);
    assert.equal(adminList.body.data.pagination.total, 3);
    assert.equal(adminList.body.data.comments.some((item) => item.body === 'Internal diagnostic note.'), true);

    const reporterList = await reporterSession.agent.get(path).query({ page: '1', pageSize: '1' }).expect(200);
    assert.equal(reporterList.body.data.pagination.total, 1);
    assert.equal(reporterList.body.data.pagination.totalPages, 1);
    assert.equal(reporterList.body.data.comments[0].visibility, 'public');
    assert.equal(reporterList.body.data.comments[0].author.name, reporter.name);
    assert.equal('email' in reporterList.body.data.comments[0].author, false);
    assert.equal(JSON.stringify(reporterList.body.data).includes('Internal diagnostic note'), false);
    await otherSession.agent.get(path).expect(404);
    await otherSession.agent.post(path).set('X-CSRF-Token', otherSession.csrf).send({ body: 'Unauthorized.' }).expect(404);
    await reporterSession.agent.post(path).set('X-CSRF-Token', reporterSession.csrf).send({ body: 'Not staff.', visibility: 'internal' }).expect(403);

    await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/assign`).set('X-CSRF-Token', adminSession.csrf).send({ assigneeId: String(firstTech.user._id), version: incident.version }).expect(200);
    const staffList = await firstTechSession.agent.get(path).query({ page: '1', pageSize: '1' }).expect(200);
    assert.equal(staffList.body.data.pagination.total, 3);
    assert.equal(staffList.body.data.pagination.totalPages, 3);
    const nextPage = await firstTechSession.agent.get(path).query({ page: '2', pageSize: '1' }).expect(200);
    assert.ok(new Date(staffList.body.data.comments[0].createdAt) <= new Date(nextPage.body.data.comments[0].createdAt));
    await firstTechSession.agent.post(path).set('X-CSRF-Token', firstTechSession.csrf).send({ body: 'Current assignee staff note.', visibility: 'internal' }).expect(201);
    await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/assign`).set('X-CSRF-Token', adminSession.csrf).send({ assigneeId: String(nextTech.user._id), version: 1 }).expect(200);
    await firstTechSession.agent.get(`/api/v1/incidents/${incident.id}`).expect(404);
    await firstTechSession.agent.get(path).expect(404);
    await firstTechSession.agent.post(path).set('X-CSRF-Token', firstTechSession.csrf).send({ body: 'Former assignee note.', visibility: 'internal' }).expect(404);
    const newList = await nextTechSession.agent.get(path).expect(200);
    assert.equal(newList.body.data.pagination.total, 4);
  });

  test('former assignee who owns the incident retains public-only access and cannot create internal notes', async () => {
    const ownerTechnician = await account('technician');
    const nextTechnician = await account('technician');
    const admin = await account('admin');
    const ownerSession = await session(ownerTechnician);
    const nextSession = await session(nextTechnician);
    const adminSession = await session(admin);
    const incident = await createIncident(ownerSession);
    const path = `/api/v1/incidents/${incident.id}/comments`;
    await ownerSession.agent.post(path).set('X-CSRF-Token', ownerSession.csrf).send({ body: 'Owner public comment.' }).expect(201);
    await adminSession.agent.post(path).set('X-CSRF-Token', adminSession.csrf).send({ body: 'Admin internal note.', visibility: 'internal' }).expect(201);
    const assignment = await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/assign`).set('X-CSRF-Token', adminSession.csrf).send({ assigneeId: String(ownerTechnician.user._id), version: incident.version }).expect(200);
    await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/assign`).set('X-CSRF-Token', adminSession.csrf).send({ assigneeId: String(nextTechnician.user._id), version: assignment.body.data.incident.version }).expect(200);

    await ownerSession.agent.get(`/api/v1/incidents/${incident.id}`).expect(200);
    const formerOwnerComments = await ownerSession.agent.get(path).expect(200);
    assert.equal(formerOwnerComments.body.data.pagination.total, 1);
    assert.equal(formerOwnerComments.body.data.pagination.totalPages, 1);
    assert.equal(formerOwnerComments.body.data.comments[0].body, 'Owner public comment.');
    assert.equal(JSON.stringify(formerOwnerComments.body.data).includes('Admin internal note.'), false);
    await ownerSession.agent.post(path).set('X-CSRF-Token', ownerSession.csrf).send({ body: 'Owner cannot add internal now.', visibility: 'internal' }).expect(403);
    assert.equal((await nextSession.agent.get(path).expect(200)).body.data.pagination.total, 2);
  });

  test('technician viewing own unassigned report gets reporter-level comment access', async () => {
    const technician = await account('technician');
    const ownSession = await session(technician);
    const incident = await createIncident(ownSession);
    const path = `/api/v1/incidents/${incident.id}/comments`;
    await ownSession.agent.post(path).set('X-CSRF-Token', ownSession.csrf).send({ body: 'Public note from reporting technician.' }).expect(201);
    await ownSession.agent.post(path).set('X-CSRF-Token', ownSession.csrf).send({ body: 'No staff access without assignment.', visibility: 'internal' }).expect(403);
    assert.equal((await ownSession.agent.get(path).expect(200)).body.data.pagination.total, 1);
  });

  test('comment routes require authentication and CSRF, validate identifiers and text, and closed incidents are read-only', async () => {
    const reporter = await account('reporter');
    const admin = await account('admin');
    const reporterSession = await session(reporter);
    const adminSession = await session(admin);
    const incident = await createIncident(reporterSession);
    const path = `/api/v1/incidents/${incident.id}/comments`;
    await request(app).get(path).expect(401);
    await reporterSession.agent.get('/api/v1/incidents/not-an-id/comments').expect(400);
    await reporterSession.agent.get(path).query({ $where: 'true' }).expect(400);
    for (const body of ['', '  ', 'x'.repeat(2001)]) await reporterSession.agent.post(path).set('X-CSRF-Token', reporterSession.csrf).send({ body }).expect(400);
    await reporterSession.agent.post(path).set('X-CSRF-Token', reporterSession.csrf).send({ body: 'Injected identity', author: String(admin.user._id) }).expect(400);
    await reporterSession.agent.post(path).send({ body: 'Missing CSRF token.' }).expect(403);
    await reporterSession.agent.post(path).set('X-CSRF-Token', 'invalid').send({ body: 'Invalid CSRF token.' }).expect(403);
    await reporterSession.agent.post(path).set('X-CSRF-Token', reporterSession.csrf).send({ body: 'Existing public comment.' }).expect(201);
    await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/assign`).set('X-CSRF-Token', adminSession.csrf).send({ assigneeId: String(admin.user._id), version: incident.version }).expect(400);
    // Close through the supported workflow; the comment API must continue reading but reject writes.
    const assignedTech = await account('technician');
    const techSession = await session(assignedTech);
    const assigned = await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/assign`).set('X-CSRF-Token', adminSession.csrf).send({ assigneeId: String(assignedTech.user._id), version: incident.version }).expect(200);
    const started = await techSession.agent.patch(`/api/v1/incidents/${incident.id}/status`).set('X-CSRF-Token', techSession.csrf).send({ status: 'in_progress', version: assigned.body.data.incident.version }).expect(200);
    const resolved = await techSession.agent.patch(`/api/v1/incidents/${incident.id}/status`).set('X-CSRF-Token', techSession.csrf).send({ status: 'resolved', resolutionNotes: 'Resolved for closed comment test.', version: started.body.data.incident.version }).expect(200);
    await adminSession.agent.patch(`/api/v1/incidents/${incident.id}/status`).set('X-CSRF-Token', adminSession.csrf).send({ status: 'closed', version: resolved.body.data.incident.version }).expect(200);
    assert.equal((await reporterSession.agent.get(path).expect(200)).body.data.pagination.total, 1);
    await reporterSession.agent.post(path).set('X-CSRF-Token', reporterSession.csrf).send({ body: 'Must not be writable.' }).expect(409);
  });
});
