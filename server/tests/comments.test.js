import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_COMMENT_OFFSET, MAX_COMMENT_PAGE, commentQuerySchema, createCommentSchema } from '../src/validation/commentSchemas.js';
import { createIncidentCommentService } from '../src/services/incidentCommentService.js';

const incidentId = '507f1f77bcf86cd799439011';
const reporterId = '507f191e810c19729de860ea';
const technicianId = '507f1f77bcf86cd799439012';

function query(value) { return { select: () => Promise.resolve(value) }; }

test('comment validation trims text, bounds length and rejects unknown fields or pagination', () => {
  assert.deepEqual(createCommentSchema.parse({ body: '  hello  ' }), { body: 'hello', visibility: 'public' });
  assert.equal(createCommentSchema.safeParse({ body: '   ' }).success, false);
  assert.equal(createCommentSchema.safeParse({ body: 'x'.repeat(2001) }).success, false);
  assert.equal(createCommentSchema.safeParse({ body: 'valid', author: reporterId }).success, false);
  assert.equal(commentQuerySchema.safeParse({ page: '1', pageSize: '100' }).success, true);
  assert.equal(commentQuerySchema.safeParse({ page: String(MAX_COMMENT_PAGE), pageSize: '100' }).success, true);
  assert.equal(commentQuerySchema.safeParse({ page: String(MAX_COMMENT_PAGE + 1) }).success, false);
  assert.equal(commentQuerySchema.safeParse({ page: String(Number.MAX_SAFE_INTEGER) }).success, false);
  assert.equal(commentQuerySchema.safeParse({ page: '1.25' }).success, false);
  assert.equal(commentQuerySchema.safeParse({ pageSize: '101' }).success, false);
  assert.equal(commentQuerySchema.safeParse({ $where: 'true' }).success, false);
  assert.equal(MAX_COMMENT_OFFSET, 99_900);
});

test('reporter and unassigned technician receive only public comments and safe author fields', async () => {
  const commentRows = [
    { _id: '1', body: 'Public update', visibility: 'public', createdAt: new Date(1), author: { _id: reporterId, name: 'Reporter', role: 'reporter', email: 'private@example.test' } },
    { _id: '2', body: 'Staff note', visibility: 'internal', createdAt: new Date(2), author: { _id: technicianId, name: 'Technician', role: 'technician' } },
  ];
  let lastFilter;
  const service = createIncidentCommentService({
    IncidentModel: { findOne: () => query({ status: 'reported', assignedTo: null }) },
    CommentModel: {
      find(filter) { lastFilter = filter; return { sort() { return this; }, skip() { return this; }, limit() { return this; }, populate() { return Promise.resolve(commentRows.filter((row) => !filter.visibility || row.visibility === filter.visibility)); } }; },
      countDocuments: async (filter) => commentRows.filter((row) => !filter.visibility || row.visibility === filter.visibility).length,
    },
  });
  const reporter = await service.list(incidentId, { page: 1, pageSize: 20 }, { id: reporterId, role: 'reporter' });
  assert.equal(lastFilter.visibility, 'public');
  assert.equal(reporter.pagination.total, 1);
  assert.equal(reporter.comments[0].body, 'Public update');
  assert.deepEqual(Object.keys(reporter.comments[0].author).sort(), ['id', 'name', 'role']);
  const technician = await service.list(incidentId, { page: 1, pageSize: 20 }, { id: technicianId, role: 'technician' });
  assert.equal(lastFilter.visibility, 'public');
  assert.equal(technician.pagination.total, 1);
});

test('only administrators and currently assigned technicians can create internal notes', async () => {
  let created;
  const service = createIncidentCommentService({
    IncidentModel: { findOne: () => query({ status: 'in_progress', assignedTo: technicianId }) },
    CommentModel: { create: async (value) => { created = value; return { ...value, _id: 'new', createdAt: new Date(10), author: { _id: technicianId, name: 'Assigned tech', role: 'technician' }, populate: async () => {} }; } },
  });
  const result = await service.create(incidentId, { body: 'Internal detail', visibility: 'internal' }, { id: technicianId, role: 'technician' });
  assert.equal(created.incident, incidentId);
  assert.equal(created.author, technicianId);
  assert.equal(result.comment.visibility, 'internal');
  await assert.rejects(service.create(incidentId, { body: 'No access', visibility: 'internal' }, { id: reporterId, role: 'reporter' }), (error) => error.status === 403);
});

test('closed incidents reject writes and invisible incidents return not found', async () => {
  let current = { status: 'closed', assignedTo: null };
  const service = createIncidentCommentService({
    IncidentModel: { findOne: () => query(current) },
    CommentModel: { create: async () => assert.fail('Closed incident must not create a comment') },
  });
  await assert.rejects(service.create(incidentId, { body: 'Too late', visibility: 'public' }, { id: reporterId, role: 'reporter' }), (error) => error.status === 409);
  current = null;
  await assert.rejects(service.list(incidentId, { page: 1, pageSize: 20 }, { id: reporterId, role: 'reporter' }), (error) => error.status === 404);
});

test('administrators retrieve public and internal notes with deterministic timestamp tie ordering', async () => {
  const createdAt = new Date('2026-08-10T12:00:00.000Z');
  const rows = [
    { _id: 'b', body: 'Second id', visibility: 'internal', createdAt, author: { _id: technicianId, name: 'Technician', role: 'technician' } },
    { _id: 'a', body: 'First id', visibility: 'public', createdAt, author: { _id: reporterId, name: 'Reporter', role: 'reporter' } },
  ];
  let sortRule;
  const service = createIncidentCommentService({
    IncidentModel: { findOne: () => query({ status: 'assigned', assignedTo: technicianId }) },
    CommentModel: {
      find(filter) { assert.equal('visibility' in filter, false); return { sort(rule) { sortRule = rule; return this; }, skip() { return this; }, limit() { return this; }, populate() { return Promise.resolve([...rows].sort((a, b) => a.createdAt - b.createdAt || a._id.localeCompare(b._id))); } }; },
      countDocuments: async () => rows.length,
    },
  });
  const result = await service.list(incidentId, { page: 1, pageSize: 20 }, { id: 'admin-1', role: 'admin' });
  assert.deepEqual(sortRule, { createdAt: 1, _id: 1 });
  assert.deepEqual(result.comments.map((item) => item.id), ['a', 'b']);
  assert.equal(result.pagination.total, 2);
  assert.deepEqual(result.comments.map((item) => item.visibility), ['public', 'internal']);
});

test('an in-flight authorized internal note may finish after reassignment, while later requests observe the new assignee', async () => {
  let assignedTo = technicianId;
  let startWrite;
  let finishWrite;
  const enteredWrite = new Promise((resolve) => { startWrite = resolve; });
  const writeGate = new Promise((resolve) => { finishWrite = resolve; });
  const service = createIncidentCommentService({
    IncidentModel: { findOne: (filter) => query(filter.$or?.some((branch) => String(branch.assignedTo ?? branch.reportedBy) === String(assignedTo)) ? { status: 'in_progress', assignedTo } : null) },
    CommentModel: { create: async (value) => { startWrite(); await writeGate; return { ...value, _id: 'race-note', createdAt: new Date(), author: { _id: technicianId, name: 'Technician', role: 'technician' }, populate: async () => {} }; } },
  });
  const request = service.create(incidentId, { body: 'Authorized before reassignment.', visibility: 'internal' }, { id: technicianId, role: 'technician' });
  await enteredWrite;
  assignedTo = '507f1f77bcf86cd799439099';
  finishWrite();
  assert.equal((await request).comment.body, 'Authorized before reassignment.');
  await assert.rejects(service.create(incidentId, { body: 'Request after reassignment.', visibility: 'internal' }, { id: technicianId, role: 'technician' }), (error) => error.status === 404);
});

test('an in-flight authorized comment may finish after closure, while later writes are rejected', async () => {
  let status = 'in_progress';
  let startWrite;
  let finishWrite;
  const enteredWrite = new Promise((resolve) => { startWrite = resolve; });
  const writeGate = new Promise((resolve) => { finishWrite = resolve; });
  const service = createIncidentCommentService({
    IncidentModel: { findOne: () => query({ status, assignedTo: technicianId }) },
    CommentModel: { create: async (value) => { startWrite(); await writeGate; return { ...value, _id: 'close-race-note', createdAt: new Date(), author: { _id: technicianId, name: 'Technician', role: 'technician' }, populate: async () => {} }; } },
  });
  const request = service.create(incidentId, { body: 'Authorized before closure.', visibility: 'public' }, { id: technicianId, role: 'technician' });
  await enteredWrite;
  status = 'closed';
  finishWrite();
  assert.equal((await request).comment.body, 'Authorized before closure.');
  await assert.rejects(service.create(incidentId, { body: 'Request after closure.', visibility: 'public' }, { id: technicianId, role: 'technician' }), (error) => error.status === 409);
});
