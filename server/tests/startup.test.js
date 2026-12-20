import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { startHttpService } from '../src/services/startupLifecycle.js';

function waitForChild(child, timeoutMs = 3_000) {
  return new Promise((resolveChild, reject) => {
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error(`startup child did not exit within ${timeoutMs}ms`));
    }, timeoutMs);
    child.once('error', (error) => { clearTimeout(timeout); reject(error); });
    child.once('close', (code, signal) => { clearTimeout(timeout); resolveChild({ code, signal }); });
  });
}

test('HTTP bind failure exits nonzero before database or SLA initialization and closes test resources', async () => {
  const occupiedServer = createServer();
  await new Promise((resolveListen, reject) => {
    occupiedServer.once('error', reject);
    occupiedServer.listen(0, '127.0.0.1', resolveListen);
  });
  const port = occupiedServer.address().port;
  const lifecycleUrl = pathToFileURL(resolve('server/src/services/startupLifecycle.js')).href;
  const childSource = `
    import { createServer } from 'node:http';
    import { runServerStartup } from ${JSON.stringify(lifecycleUrl)};
    const server = createServer();
    await runServerStartup({
      server,
      port: Number(process.env.INCIDENTDESK_STARTUP_TEST_PORT),
      host: '127.0.0.1',
      connectDatabase: async () => { console.log('DATABASE_INITIALIZED'); },
      initializeSlaMonitor: async () => { console.log('SLA_MONITOR_INITIALIZED'); },
      cleanupDatabase: async () => { console.log('DATABASE_CLEANED'); },
    });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', childSource], {
    env: { ...process.env, INCIDENTDESK_STARTUP_TEST_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });

  try {
    const result = await waitForChild(child);
    assert.equal(result.code, 1);
    assert.equal(result.signal, null);
    assert.match(stderr, /Startup failed: HTTP listener could not bind on configured port \d+ \(EADDRINUSE\)/);
    assert.equal(`${stdout}${stderr}`.includes('DATABASE_INITIALIZED'), false);
    assert.equal(`${stdout}${stderr}`.includes('SLA_MONITOR_INITIALIZED'), false);
    assert.equal(stdout.includes('DATABASE_CLEANED'), true);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await new Promise((resolveClose) => occupiedServer.close(() => resolveClose()));
  }
  assert.equal(occupiedServer.listening, false);
});

test('HTTP stays live when MongoDB is unavailable and does not initialize the SLA monitor', async () => {
  const server = createServer((_request, response) => { response.end('live'); });
  let monitorInitializations = 0;
  const result = await startHttpService({
    server,
    port: 0,
    host: '127.0.0.1',
    connectDatabase: async () => { throw new Error('database unavailable'); },
    initializeSlaMonitor: async () => { monitorInitializations += 1; },
    logger: { info() {}, warn() {}, error() {} },
  });
  try {
    assert.equal(result.databaseConnected, false);
    assert.equal(monitorInitializations, 0);
    assert.equal(server.listening, true);
  } finally { await new Promise((resolveClose) => server.close(() => resolveClose())); }
  assert.equal(server.listening, false);
});

test('successful HTTP listen precedes database and SLA monitor initialization', async () => {
  const server = createServer();
  const events = [];
  const monitor = { start() { events.push('monitor-start'); } };
  const result = await startHttpService({
    server,
    port: 0,
    host: '127.0.0.1',
    connectDatabase: async () => { assert.equal(server.listening, true); events.push('database-connect'); },
    initializeSlaMonitor: async () => { assert.equal(server.listening, true); events.push('monitor-init'); monitor.start(); return monitor; },
    logger: { info() {}, warn() {}, error() {} },
  });
  try {
    assert.equal(result.databaseConnected, true);
    assert.equal(result.slaMonitor, monitor);
    assert.deepEqual(events, ['database-connect', 'monitor-init', 'monitor-start']);
  } finally { await new Promise((resolveClose) => server.close(() => resolveClose())); }
});
