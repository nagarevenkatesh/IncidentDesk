import { randomUUID } from 'node:crypto';

const unavailableNames = new Set(['MongooseServerSelectionError', 'MongoServerSelectionError', 'MongoNetworkError']);
const unavailableCodes = new Set(['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH', 'ECONNRESET']);

function containsAuthenticationFailure(error, visited = new Set(), depth = 0) {
  if (!error || typeof error !== 'object' || visited.has(error) || depth > 4) return false;
  visited.add(error);
  if (error.codeName === 'AuthenticationFailed' || error.code === 18) return true;
  for (const key of ['cause', 'reason', 'error', 'originalError']) {
    if (containsAuthenticationFailure(error[key], visited, depth + 1)) return true;
  }
  if (error.servers instanceof Map) {
    for (const server of error.servers.values()) if (containsAuthenticationFailure(server, visited, depth + 1)) return true;
  }
  return false;
}

function databaseTarget(uri, label) {
  let parsed;
  try { parsed = new URL(uri); } catch { throw new Error(`${label} MongoDB URI is invalid`); }
  if (!['mongodb:', 'mongodb+srv:'].includes(parsed.protocol) || !parsed.hostname) throw new Error(`${label} MongoDB URI is invalid`);
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, '')).toLowerCase();
  if (!name) throw new Error(`${label} MongoDB URI must name a database`);
  return { name, host: parsed.hostname.toLowerCase(), port: parsed.port || (parsed.protocol === 'mongodb+srv:' ? 'srv' : '27017') };
}

export function validateIsolatedDatabaseTargets(applicationUri, testUri) {
  const application = databaseTarget(applicationUri, 'Application');
  const test = databaseTarget(testUri, 'Test');
  if (application.name === test.name && application.host === test.host && application.port === test.port) {
    throw new Error('Test MongoDB target must differ from the application database');
  }
  if (!test.name.endsWith('_test')) throw new Error('Test MongoDB database name must end with _test');
  return { application, test };
}

export function createSuiteTestDatabaseUri(testUri, suiteName, { processId = process.pid, nonce = randomUUID().replaceAll('-', '').slice(0, 12) } = {}) {
  const target = databaseTarget(testUri, 'Test');
  if (!target.name.endsWith('_test')) throw new Error('Test MongoDB database name must end with _test');
  if (!/^[a-z][a-z0-9]{0,15}$/.test(suiteName)) throw new Error('Test suite namespace is invalid');
  if (!Number.isSafeInteger(processId) || processId < 1) throw new Error('Test process identifier is invalid');
  if (!/^[a-f\d]{12,32}$/i.test(nonce)) throw new Error('Test database nonce is invalid');
  const prefix = target.name.slice(0, -'_test'.length).slice(0, 16) || 'incidentdesk';
  const databaseName = `${prefix}_${suiteName}_${processId}_${nonce}_test`;
  const isolated = new URL(testUri);
  isolated.pathname = `/${databaseName}`;
  return isolated.toString();
}

export function isRecognizedMongoUnavailable(error) {
  if (!error || typeof error !== 'object') return false;
  if (containsAuthenticationFailure(error)) return false;
  if (unavailableNames.has(error.name)) return true;
  if (unavailableCodes.has(error.code)) return true;
  return error.cause ? isRecognizedMongoUnavailable(error.cause) : false;
}

export async function connectIsolatedTestDatabase({ applicationUri, testUri, connect }) {
  validateIsolatedDatabaseTargets(applicationUri, testUri);
  try {
    await connect(testUri);
    return { available: true };
  } catch (error) {
    if (!isRecognizedMongoUnavailable(error)) throw error;
    return { available: false, skipReason: 'MongoDB is unreachable or server selection timed out' };
  }
}

export async function setupIsolatedTestEnvironment({ applicationUri, testUri, suiteName, connect, createApplication }) {
  const isolatedTestUri = suiteName ? createSuiteTestDatabaseUri(testUri, suiteName) : testUri;
  const database = await connectIsolatedTestDatabase({ applicationUri, testUri: isolatedTestUri, connect });
  if (!database.available) return database;
  return { available: true, databaseName: databaseTarget(isolatedTestUri, 'Test').name, app: createApplication() };
}
