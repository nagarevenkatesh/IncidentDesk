import test from 'node:test';
import assert from 'node:assert/strict';
import { connectIsolatedTestDatabase, createSuiteTestDatabaseUri, setupIsolatedTestEnvironment, validateIsolatedDatabaseTargets } from './testDatabaseSetup.js';

const applicationUri = 'mongodb://127.0.0.1:27017/incidentdesk';
const testUri = 'mongodb://127.0.0.1:27017/incidentdesk_test';

test('test database validation accepts distinct application and test targets', () => {
  const targets = validateIsolatedDatabaseTargets(applicationUri, testUri);
  assert.equal(targets.application.name, 'incidentdesk');
  assert.equal(targets.test.name, 'incidentdesk_test');
});

test('each integration suite receives a unique validated database namespace', () => {
  const first = createSuiteTestDatabaseUri(testUri, 'notifications', { processId: 42, nonce: 'abcdef123456' });
  const second = createSuiteTestDatabaseUri(testUri, 'comments', { processId: 42, nonce: 'abcdef123456' });
  const repeatedRun = createSuiteTestDatabaseUri(testUri, 'notifications', { processId: 42, nonce: '123456abcdef' });
  const firstTarget = validateIsolatedDatabaseTargets(applicationUri, first).test;
  const secondTarget = validateIsolatedDatabaseTargets(applicationUri, second).test;
  assert.match(firstTarget.name, /^incidentdesk_notifications_42_abcdef123456_test$/);
  assert.notEqual(firstTarget.name, secondTarget.name);
  assert.notEqual(firstTarget.name, validateIsolatedDatabaseTargets(applicationUri, repeatedRun).test.name);
});

test('test database validation fails before connection for malformed or unsafe targets', async () => {
  let attempts = 0;
  await assert.rejects(connectIsolatedTestDatabase({ applicationUri: 'not a mongo uri', testUri, connect: async () => { attempts += 1; } }), /Application MongoDB URI is invalid/);
  await assert.rejects(connectIsolatedTestDatabase({ applicationUri, testUri: applicationUri, connect: async () => { attempts += 1; } }), /must differ/);
  await assert.rejects(connectIsolatedTestDatabase({ applicationUri, testUri: 'mongodb://127.0.0.1:27017/incidentdesk_backup', connect: async () => { attempts += 1; } }), /must end with _test/);
  assert.equal(attempts, 0);
});

test('recognized MongoDB unavailability returns a sanitized environmental skip', async () => {
  const result = await connectIsolatedTestDatabase({ applicationUri, testUri, connect: async () => { throw Object.assign(new Error('contains a private URI'), { name: 'MongooseServerSelectionError' }); } });
  assert.deepEqual(result, { available: false, skipReason: 'MongoDB is unreachable or server selection timed out' });
});

test('unexpected database and authentication failures are rethrown', async () => {
  const unexpected = new Error('unexpected setup failure');
  await assert.rejects(connectIsolatedTestDatabase({ applicationUri, testUri, connect: async () => { throw unexpected; } }), (error) => error === unexpected);
  const authentication = Object.assign(new Error('authentication failed'), { name: 'MongoServerSelectionError', code: 18, codeName: 'AuthenticationFailed' });
  await assert.rejects(connectIsolatedTestDatabase({ applicationUri, testUri, connect: async () => { throw authentication; } }), (error) => error === authentication);
});

test('unexpected application construction failures are rethrown after database connection', async () => {
  const failure = new Error('application construction failed');
  await assert.rejects(setupIsolatedTestEnvironment({
    applicationUri,
    testUri,
    connect: async () => {},
    createApplication: () => { throw failure; },
  }), (error) => error === failure);
});
