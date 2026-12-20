import test, { after, afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnvironment } from '../src/config/env.js';
import { Incident } from '../src/models/Incident.js';
import { Notification } from '../src/models/Notification.js';
import { User } from '../src/models/User.js';
import { createNotificationService } from '../src/services/notificationService.js';
import { createSlaMonitor } from '../src/services/slaMonitor.js';
import { setupIsolatedTestEnvironment } from './testDatabaseSetup.js';

const config = parseEnvironment();
const userIds = new Set();
const incidentIds = new Set();
const notificationIds = new Set();
const emails = new Set();
const database = await setupIsolatedTestEnvironment({
  applicationUri: config.MONGODB_URI,
  testUri: config.MONGODB_TEST_URI,
  suiteName: 'notifications',
  connect: (uri) => connectDatabase(uri, { serverSelectionTimeoutMS: 1500 }),
  createApplication: () => createApp({ clientOrigin: config.CLIENT_ORIGIN, authRateLimitOptions: { windowMs: 60_000, limit: 100 } }),
});
if (!database.available) process.stdout.write(`Notification integration tests skipped: ${database.skipReason}.\n`);

async function cleanup() {
  if (notificationIds.size) await Notification.deleteMany({ _id: { $in: [...notificationIds] } });
  if (incidentIds.size) { await Notification.deleteMany({ incident: { $in: [...incidentIds] } }); await Incident.deleteMany({ _id: { $in: [...incidentIds] } }); }
  if (userIds.size) await User.deleteMany({ _id: { $in: [...userIds] } });
  if (emails.size) await User.deleteMany({ email: { $in: [...emails] } });
  userIds.clear(); incidentIds.clear(); notificationIds.clear(); emails.clear();
}

async function account(role) {
  const email = `${role}-${randomUUID()}@notice.test`;
  const password = 'Notification-test-password-42';
  emails.add(email);
  const user = await User.create({ name: `${role} notification`, email, passwordHash: await bcrypt.hash(password, 10), role, isActive: true });
  userIds.add(user.id);
  const agent = request.agent(database.app);
  const csrf = (await agent.get('/api/v1/auth/csrf').expect(200)).body.data.token;
  await agent.post('/api/v1/auth/login').set('X-CSRF-Token', csrf).send({ email, password }).expect(200);
  const sessionCsrf = (await agent.get('/api/v1/auth/csrf').expect(200)).body.data.token;
  return { user, agent, csrf: sessionCsrf };
}

async function incident(reporter, assignedTo = null) {
  const row = await Incident.create({ referenceNumber: `INC-${randomUUID().replaceAll('-', '').slice(0, 24)}`, title: 'Notification scope fixture', description: 'Generated test incident for notification access checks.', category: 'software', priority: 'high', status: assignedTo ? 'assigned' : 'reported', reportedBy: reporter._id, assignedTo });
  incidentIds.add(row.id);
  return row;
}

describe('notifications integration (suite-isolated MongoDB test database)', { skip: database.available ? false : 'MongoDB test database is unavailable; notification integration was not run' }, () => {
  after(async () => { if (database.available) { await cleanup(); await disconnectDatabase(); } });
  afterEach(async () => { if (database.available) await cleanup(); });

  test('recipient isolation, unread counts and idempotent read operations', async () => {
    const recipient = await account('reporter');
    const other = await account('reporter');
    const row = await incident(recipient.user);
    const owned = await Notification.create({ recipient: recipient.user._id, incident: row._id, type: 'incident_resolved', message: `Incident ${row.referenceNumber} was resolved.` });
    const privateRow = await Notification.create({ recipient: other.user._id, incident: row._id, type: 'incident_assigned', message: 'Private notification.' });
    notificationIds.add(owned.id); notificationIds.add(privateRow.id);
    const list = await recipient.agent.get('/api/v1/notifications').expect(200);
    assert.equal(list.body.data.notifications.length, 1);
    assert.equal(list.body.data.notifications[0].incident.id, String(row._id));
    assert.equal(JSON.stringify(list.body).includes('passwordHash'), false);
    assert.equal((await recipient.agent.get('/api/v1/notifications/unread-count').expect(200)).body.data.count, 1);
    await recipient.agent.patch('/api/v1/notifications/read-all').expect(403);
    await recipient.agent.patch(`/api/v1/notifications/${privateRow.id}/read`).set('X-CSRF-Token', recipient.csrf).expect(404);
    await recipient.agent.patch(`/api/v1/notifications/${owned.id}/read`).set('X-CSRF-Token', recipient.csrf).expect(200);
    await recipient.agent.patch(`/api/v1/notifications/${owned.id}/read`).set('X-CSRF-Token', recipient.csrf).expect(200);
    assert.equal((await recipient.agent.get('/api/v1/notifications/unread-count').expect(200)).body.data.count, 0);
    await recipient.agent.patch('/api/v1/notifications/read-all').set('X-CSRF-Token', recipient.csrf).expect(200);
    await recipient.agent.patch(`/api/v1/notifications/not-an-id/read`).set('X-CSRF-Token', recipient.csrf).expect(404);
  });

  test('reassignment notification hides incident details after access is lost and SLA notification deduplicates', async () => {
    const previousTech = await account('technician');
    const nextTech = await account('technician');
    const reporter = await account('reporter');
    const row = await incident(reporter.user, previousTech.user._id);
    const reassigned = await Notification.create({ recipient: previousTech.user._id, incident: row._id, type: 'incident_reassigned', message: 'An incident assignment changed and is no longer assigned to you.' });
    notificationIds.add(reassigned.id);
    await Incident.updateOne({ _id: row._id }, { $set: { assignedTo: nextTech.user._id } });
    const visibleNotification = (await previousTech.agent.get('/api/v1/notifications').expect(200)).body.data.notifications[0];
    assert.equal(visibleNotification.incident, null);
    assert.equal(visibleNotification.message, 'An incident assignment changed and is no longer assigned to you.');

    const service = createNotificationService();
    const event = { recipientIds: [String(nextTech.user._id)], incidentId: row._id, type: 'sla_breached', message: 'Incident SLA breached.', deduplicationKey: `test:${row.id}` };
    assert.equal(await service.send(event), true);
    assert.equal(await service.send(event), true);
    assert.equal(await Notification.countDocuments({ recipient: nextTech.user._id, deduplicationKey: { $regex: '^test:' } }), 1);
  });

  test('SLA monitor deduplicates at-risk and breached notifications across deterministic progression', async () => {
    const administrator = await account('admin');
    const inactiveAdministrator = await account('admin');
    const technician = await account('technician');
    const unrelatedTechnician = await account('technician');
    const reporter = await account('reporter');
    await User.updateOne({ _id: inactiveAdministrator.user._id }, { $set: { isActive: false } });
    const createdAt = new Date('2026-08-01T00:00:00.000Z');
    const deadline = new Date(createdAt.getTime() + 4 * 60 * 60_000);
    const row = await Incident.create({ referenceNumber: `INC-${randomUUID().replaceAll('-', '').slice(0, 24)}`, title: 'Overdue SLA monitor fixture', description: 'Generated incident used to check the due notification scheduler.', category: 'software', priority: 'critical', status: 'in_progress', reportedBy: reporter.user._id, assignedTo: technician.user._id, createdAt, updatedAt: createdAt, slaDueAt: deadline, slaTargetMinutes: 240, slaPolicyVersion: '1' });
    incidentIds.add(row.id);
    let currentTime = new Date(createdAt.getTime() + 3 * 60 * 60_000);
    const monitor = createSlaMonitor({ now: () => currentTime, batchSize: 20 });
    const atRiskFirst = await monitor.runOnce();
    const atRiskRepeat = await monitor.runOnce();
    assert.equal(atRiskFirst.inspected, 1);
    assert.equal(atRiskRepeat.inspected, 1);
    assert.equal(await Notification.countDocuments({ incident: row._id, type: 'sla_at_risk' }), 2);

    currentTime = new Date(deadline.getTime() + 1);
    const breachedFirst = await monitor.runOnce();
    const breachedRepeat = await monitor.runOnce();
    assert.equal(breachedFirst.inspected, 1);
    assert.equal(breachedRepeat.inspected, 1);
    assert.equal(await Notification.countDocuments({ incident: row._id, type: 'sla_breached' }), 2);
    assert.equal(await Notification.countDocuments({ incident: row._id }), 4);

    const notifications = await Notification.find({ incident: row._id }).select('recipient type deduplicationKey').lean();
    const expectedRecipients = [String(administrator.user._id), String(technician.user._id)].sort();
    for (const type of ['sla_at_risk', 'sla_breached']) {
      const ofType = notifications.filter((notification) => notification.type === type);
      assert.deepEqual(ofType.map((notification) => String(notification.recipient)).sort(), expectedRecipients);
      const eventKey = `${row._id}:${type}:${deadline.toISOString()}`;
      assert.deepEqual(new Set(ofType.map((notification) => notification.deduplicationKey)), new Set(expectedRecipients.map((recipientId) => `${eventKey}:${recipientId}`)));
    }
    const allRecipients = notifications.map((notification) => String(notification.recipient));
    assert.equal(allRecipients.includes(String(inactiveAdministrator.user._id)), false);
    assert.equal(allRecipients.includes(String(unrelatedTechnician.user._id)), false);
  });
});
