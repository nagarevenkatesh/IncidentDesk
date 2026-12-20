import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSla, evaluateSla, mongoSlaStateExpression, SLA_TARGET_MINUTES } from '../src/services/slaService.js';
import { createIncidentCsv, escapeCsvCell, CSV_EXPORT_LIMIT } from '../src/services/csvExportService.js';
import { incidentListQuerySchema } from '../src/validation/incidentSchemas.js';
import { createSlaMonitor } from '../src/services/slaMonitor.js';
import { createNotificationService } from '../src/services/notificationService.js';

test('SLA targets use elapsed UTC minutes for each priority', () => {
  const createdAt = new Date('2026-08-09T12:30:00.000Z');
  assert.deepEqual(SLA_TARGET_MINUTES, { critical: 240, high: 1440, medium: 2880, low: 4320 });
  for (const [priority, minutes] of Object.entries(SLA_TARGET_MINUTES)) {
    const result = calculateSla({ priority, createdAt });
    assert.equal(result.slaTargetMinutes, minutes);
    assert.equal(result.slaDueAt.toISOString(), new Date(createdAt.getTime() + minutes * 60_000).toISOString());
  }
});

test('active SLA risk threshold, exact deadline and overdue boundaries are deterministic', () => {
  const createdAt = new Date('2026-08-09T00:00:00.000Z');
  const sla = calculateSla({ priority: 'critical', createdAt });
  assert.equal(evaluateSla({ priority: 'critical', status: 'in_progress', createdAt, ...sla }, new Date('2026-08-09T02:59:59.999Z')).status, 'on_track');
  assert.equal(evaluateSla({ priority: 'critical', status: 'in_progress', createdAt, ...sla }, new Date('2026-08-09T03:00:00.000Z')).status, 'at_risk');
  assert.equal(evaluateSla({ priority: 'critical', status: 'in_progress', createdAt, ...sla }, sla.slaDueAt).status, 'at_risk');
  assert.equal(evaluateSla({ priority: 'critical', status: 'in_progress', createdAt, ...sla }, new Date(sla.slaDueAt.getTime() + 1)).status, 'breached');
});

test('resolution outcome is fixed by resolvedAt and closing preserves met or missed', () => {
  const createdAt = new Date('2026-08-09T00:00:00.000Z');
  const { slaDueAt, slaTargetMinutes } = calculateSla({ priority: 'high', createdAt });
  const metAt = new Date(slaDueAt.getTime());
  const missedAt = new Date(slaDueAt.getTime() + 1);
  for (const status of ['resolved', 'closed']) {
    assert.equal(evaluateSla({ status, priority: 'high', createdAt, resolvedAt: metAt, slaDueAt, slaTargetMinutes }).status, 'met');
    assert.equal(evaluateSla({ status, priority: 'high', createdAt, resolvedAt: missedAt, slaDueAt, slaTargetMinutes }).status, 'missed');
  }
});

test('legacy SLA records derive deadlines from original creation and invalid completed timestamps remain unavailable', () => {
  const createdAt = new Date('2026-08-01T00:00:00.000Z');
  const legacy = evaluateSla({ status: 'reported', priority: 'low', createdAt }, new Date('2026-08-02T00:00:00.000Z'));
  assert.equal(legacy.dueAt.toISOString(), '2026-08-04T00:00:00.000Z');
  assert.equal(legacy.status, 'on_track');
  assert.equal(evaluateSla({ status: 'resolved', priority: 'low', createdAt, resolvedAt: null }).status, null);
  assert.ok(mongoSlaStateExpression('at_risk', new Date()).$expr);
});

test('CSV quotes cells and neutralizes formula triggers after leading whitespace or controls', () => {
  assert.equal(escapeCsvCell('plain, "quoted"\nline'), '"plain, ""quoted""\nline"');
  for (const value of ['=1+1', ' +SUM(A1:A2)', '\t@cmd', '\r-1']) assert.ok(escapeCsvCell(value).startsWith('"\''));
  const csv = createIncidentCsv([{ referenceNumber: 'INC-1', title: '=HYPERLINK("x")', priority: 'low', status: 'reported', category: 'software', createdAt: new Date('2026-08-01T00:00:00Z'), updatedAt: new Date('2026-08-01T00:00:00Z') }], new Date('2026-08-01T00:00:00Z'));
  assert.match(csv, /"Reference","Title"/);
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
  assert.equal(CSV_EXPORT_LIMIT, 5000);
});

test('incident query accepts only documented SLA filter states', () => {
  assert.equal(incidentListQuerySchema.safeParse({ slaStatus: 'at_risk' }).success, true);
  assert.equal(incidentListQuerySchema.safeParse({ slaStatus: 'late' }).success, false);
  assert.equal(incidentListQuerySchema.safeParse({ slaStatus: 'breached', $where: 'true' }).success, false);
});

test('SLA monitor prevents overlapping runs in one process', async () => {
  let release;
  const query = { select() { return this; }, sort() { return this; }, limit() { return this; }, lean() { return new Promise((resolve) => { release = () => resolve([]); }); } };
  const monitor = createSlaMonitor({ IncidentModel: { find: () => query }, UserModel: {}, notificationService: {}, now: () => new Date('2026-08-01T00:00:00Z') });
  const first = monitor.runOnce();
  const overlapping = await monitor.runOnce();
  assert.deepEqual(overlapping, { skipped: true, inspected: 0 });
  release();
  assert.deepEqual(await first, { skipped: false, inspected: 0, notificationsRecorded: true });
});

test('SLA monitor releases its running state after a query failure and recovers on the next run', async () => {
  let attempts = 0;
  const monitor = createSlaMonitor({
    IncidentModel: { find: () => ({ select() { return this; }, sort() { return this; }, limit() { return this; }, async lean() { attempts += 1; if (attempts === 1) throw new Error('private-monitor-query-sentinel'); return []; } }) },
    UserModel: {}, notificationService: {}, now: () => new Date('2026-08-01T00:00:00.000Z'),
  });
  try {
    assert.deepEqual(await monitor.runOnce(), { skipped: false, failed: true, inspected: 0 });
    assert.deepEqual(await monitor.runOnce(), { skipped: false, inspected: 0, notificationsRecorded: true });
    assert.equal(attempts, 2);
  } finally { monitor.stop(); }
});

function fakeRiskIncidents() {
  const createdAt = new Date('2026-08-01T00:00:00.000Z');
  const slaDueAt = new Date(createdAt.getTime() + 4 * 60 * 60_000);
  return ['incident-1', 'incident-2'].map((_id) => ({ _id, referenceNumber: `INC-${_id}`, title: 'Retry fixture', priority: 'critical', status: 'in_progress', createdAt, resolvedAt: null, assignedTo: null, slaDueAt, slaTargetMinutes: 240, slaPolicyVersion: '1' }));
}

function fakeMonitorModels(rows, filters) {
  return {
    IncidentModel: {
      find(filter) {
        filters.push(filter);
        const afterId = filter._id?.$gt;
        const matching = rows.filter((row) => !afterId || String(row._id) > String(afterId));
        return { select() { return this; }, sort() { return this; }, limit(limit) { this.limitValue = limit; return this; }, lean: async function lean() { return matching.slice(0, this.limitValue); } };
      },
    },
    UserModel: { find: () => ({ select() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => [{ _id: 'active-admin' }] }) },
  };
}

test('SLA monitor promptly retries a transient notification batch failure before advancing its cursor', async () => {
  const rows = fakeRiskIncidents();
  const filters = [];
  const attempts = [];
  const models = fakeMonitorModels(rows, filters);
  let sendAttempt = 0;
  const monitor = createSlaMonitor({
    ...models,
    notificationService: { sendBatch: async (events) => { attempts.push(events[0].incidentId); sendAttempt += 1; return sendAttempt > 1; } },
    now: () => new Date('2026-08-01T03:00:00.000Z'),
    batchSize: 1,
  });
  try {
    const first = await monitor.runOnce();
    const second = await monitor.runOnce();
    assert.equal(first.notificationsRecorded, true);
    assert.equal(second.notificationsRecorded, true);
    assert.deepEqual(attempts, ['incident-1', 'incident-1', 'incident-2']);
    assert.equal(filters[1]._id.$gt, 'incident-1');
  } finally { monitor.stop(); }
});

test('persistent SLA notification failures advance bounded batches without starving later incidents', async () => {
  const rows = fakeRiskIncidents();
  const filters = [];
  const attemptedIncidentIds = [];
  const monitor = createSlaMonitor({
    ...fakeMonitorModels(rows, filters),
    notificationService: { sendBatch: async (events) => { attemptedIncidentIds.push(events[0].incidentId); return false; } },
    now: () => new Date('2026-08-01T03:00:00.000Z'),
    batchSize: 1,
  });
  try {
    const first = await monitor.runOnce();
    const second = await monitor.runOnce();
    assert.equal(first.notificationsRecorded, false);
    assert.equal(second.notificationsRecorded, false);
    assert.deepEqual(attemptedIncidentIds, ['incident-1', 'incident-1', 'incident-2', 'incident-2']);
    assert.equal(filters[1]._id.$gt, 'incident-1');
  } finally { monitor.stop(); }
});

test('notification persistence failure returns false without storage details and permits a later success', async () => {
  const recipientId = 'active-recipient';
  let writeAttempts = 0;
  const service = createNotificationService({
    UserModel: { find: () => ({ select() { return this; }, lean: async () => [{ _id: recipientId }] }) },
    NotificationModel: { bulkWrite: async () => { writeAttempts += 1; if (writeAttempts === 1) throw new Error('private-notification-storage-sentinel'); } },
  });
  const event = { recipientIds: [recipientId], incidentId: 'incident-1', type: 'sla_at_risk', message: 'SLA is approaching.', deduplicationKey: 'incident-1:sla_at_risk:deadline' };
  const first = await service.send(event);
  const second = await service.send(event);
  assert.equal(first, false);
  assert.equal(second, true);
  assert.equal(writeAttempts, 2);
  assert.equal(JSON.stringify([first, second]).includes('private-notification-storage-sentinel'), false);
});
