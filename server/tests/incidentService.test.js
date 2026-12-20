import test from 'node:test';
import assert from 'node:assert/strict';
import { createIncidentService } from '../src/services/incidentService.js';

test('incident creation succeeds when activity persistence fails without exposing storage details', async () => {
  const user = { id: 'reporter-1', role: 'reporter' };
  const createdIncidents = [];
  const service = createIncidentService({
    CounterModel: { findOneAndUpdate: async () => ({ sequence: 42 }) },
    IncidentModel: {
      async create(values) {
        const incident = {
          ...values,
          _id: 'incident-42',
          __v: 0,
          async populate() { return this; },
          toObject() { return { ...this, populate: undefined, toObject: undefined }; },
        };
        createdIncidents.push(incident);
        return incident;
      },
    },
    ActivityModel: { create: async () => { throw new Error('private-activity-storage-sentinel'); } },
    UserModel: { find: () => ({ select: () => ({ lean: async () => [] }) }) },
    now: () => new Date('2026-08-10T12:00:00.000Z'),
  });

  const result = await service.create({ title: 'A valid test incident', description: 'A detailed incident description for the unit test.', category: 'software', priority: 'high' }, user);

  assert.equal(createdIncidents.length, 1);
  assert.equal(createdIncidents[0].title, result.incident.title);
  assert.equal(result.incident.referenceNumber, 'INC-2026-000042');
  assert.equal(result.activityRecorded, false);
  assert.equal(JSON.stringify(result).includes('private-activity-storage-sentinel'), false);
});

function savedIncident(values, index) {
  return {
    ...values,
    _id: `incident-${index}`,
    __v: 0,
    async populate() { return this; },
    toObject() { return { ...this, populate: undefined, toObject: undefined }; },
  };
}

function validIncident(title = 'A valid counter regression incident') {
  return { title, description: 'A detailed incident description for counter regression coverage.', category: 'software', priority: 'high' };
}

test('incident creation atomically reconciles a stale yearly counter after a reference collision', async () => {
  const year = new Date().getUTCFullYear();
  let counterSequence = 3;
  let counterMaxWrites = 0;
  const existingReferences = new Set([`INC-${year}-000004`, `INC-${year}-000007`]);
  const created = [];
  const service = createIncidentService({
    CounterModel: {
      async findOneAndUpdate() { counterSequence += 1; return { sequence: counterSequence }; },
      async updateOne(_filter, update) { counterMaxWrites += 1; counterSequence = Math.max(counterSequence, update.$max.sequence); return { acknowledged: true }; },
    },
    IncidentModel: {
      async create(values) {
        if (existingReferences.has(values.referenceNumber)) {
          const error = new Error('duplicate key');
          error.code = 11000;
          error.keyPattern = { referenceNumber: 1 };
          error.keyValue = { referenceNumber: values.referenceNumber };
          throw error;
        }
        existingReferences.add(values.referenceNumber);
        const incident = savedIncident(values, created.length + 1);
        created.push(incident);
        return incident;
      },
      async aggregate() { return [{ _id: null, maxSequence: 7 }]; },
    },
    ActivityModel: { create: async () => ({}) },
    now: () => new Date('2026-08-10T12:00:00.000Z'),
  });

  const result = await service.create(validIncident(), { id: 'reporter-1', role: 'reporter' });

  assert.equal(counterMaxWrites, 1);
  assert.equal(result.incident.referenceNumber, `INC-${year}-000008`);
  assert.equal(created.length, 1);
  assert.deepEqual([...existingReferences].slice(0, 2), [`INC-${year}-000004`, `INC-${year}-000007`]);
  assert.equal(counterSequence, 8);
});

test('incidents with identical titles receive distinct references', async () => {
  let counterSequence = 0;
  const references = new Set();
  const service = createIncidentService({
    CounterModel: { async findOneAndUpdate() { counterSequence += 1; return { sequence: counterSequence }; } },
    IncidentModel: {
      async create(values) {
        assert.equal(references.has(values.referenceNumber), false);
        references.add(values.referenceNumber);
        return savedIncident(values, counterSequence);
      },
    },
    ActivityModel: { create: async () => ({}) },
  });

  const [first, second] = await Promise.all([
    service.create(validIncident('Repeated outage title'), { id: 'reporter-1', role: 'reporter' }),
    service.create(validIncident('Repeated outage title'), { id: 'reporter-1', role: 'reporter' }),
  ]);

  assert.equal(first.incident.title, second.incident.title);
  assert.notEqual(first.incident.referenceNumber, second.incident.referenceNumber);
  assert.equal(references.size, 2);
});

test('concurrent incident creation allocates distinct references without counter reconciliation', async () => {
  const year = new Date().getUTCFullYear();
  let counterSequence = 0;
  const references = new Set();
  const service = createIncidentService({
    CounterModel: { async findOneAndUpdate() { counterSequence += 1; return { sequence: counterSequence }; } },
    IncidentModel: {
      async create(values) {
        if (references.has(values.referenceNumber)) {
          const error = new Error('duplicate key');
          error.code = 11000;
          error.keyPattern = { referenceNumber: 1 };
          throw error;
        }
        references.add(values.referenceNumber);
        return savedIncident(values, counterSequence);
      },
    },
    ActivityModel: { create: async () => ({}) },
  });

  const results = await Promise.all(Array.from({ length: 12 }, (_, index) => service.create(validIncident(`Concurrent incident ${index}`), { id: 'reporter-1', role: 'reporter' })));
  const generated = results.map(({ incident }) => incident.referenceNumber);

  assert.equal(new Set(generated).size, 12);
  assert.equal(references.size, 12);
  assert.ok(generated.every((reference) => new RegExp(`^INC-${year}-\\d{6}$`).test(reference)));
});
