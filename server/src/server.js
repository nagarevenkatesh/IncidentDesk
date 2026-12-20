import { createServer } from 'node:http';
import { parseEnvironment } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { createApp } from './app.js';
import { createSlaMonitor } from './services/slaMonitor.js';
import { Notification } from './models/Notification.js';
import { runServerStartup } from './services/startupLifecycle.js';

let httpServer;
let shuttingDown = false;
let slaMonitor;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info(`${signal} received; shutting down gracefully`);
  slaMonitor?.stop();
  const timeout = setTimeout(() => {
    console.error('Graceful shutdown timed out');
    process.exit(1);
  }, 10000);
  timeout.unref();
  try {
    if (httpServer) await new Promise((resolve, reject) => httpServer.close((error) => error ? reject(error) : resolve()));
    await disconnectDatabase();
    clearTimeout(timeout);
    process.exitCode = 0;
  } catch (error) {
    console.error('Shutdown error:', error.message);
    process.exitCode = 1;
  }
}

async function start() {
  let config;
  try {
    config = parseEnvironment();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }
  const app = createApp({ clientOrigin: config.CLIENT_ORIGIN });
  httpServer = createServer(app);
  httpServer.on('error', (error) => {
    const code = /^[A-Z0-9_]{1,32}$/.test(error?.code ?? '') ? error.code : 'HTTP_SERVER_ERROR';
    console.error(`HTTP server error (${code})`);
    process.exitCode = 1;
  });
  const started = await runServerStartup({
    server: httpServer,
    port: config.PORT,
    connectDatabase: () => connectDatabase(config.MONGODB_URI),
    cleanupDatabase: disconnectDatabase,
    initializeSlaMonitor: config.NODE_ENV === 'test' ? undefined : async () => {
        await Notification.init();
        const monitor = createSlaMonitor();
        monitor.start();
        return monitor;
      },
  });
  if (!started) {
    httpServer = undefined;
    return;
  }
  httpServer = started.server;
  slaMonitor = started.slaMonitor;
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
await start();
