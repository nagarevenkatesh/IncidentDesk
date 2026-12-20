async function closeIfListening(server) {
  if (!server.listening) return;
  await new Promise((resolve) => server.close(() => resolve()));
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      server.off('listening', onListening);
      server.off('error', onError);
    };
    const onListening = () => { cleanup(); resolve(); };
    const onError = (error) => { cleanup(); reject(error); };
    server.once('listening', onListening);
    server.once('error', onError);
    try {
      if (host) server.listen(port, host);
      else server.listen(port);
    } catch (error) { onError(error); }
  });
}

export async function startHttpService({ server, port, host, connectDatabase, initializeSlaMonitor, logger = console }) {
  try {
    await listen(server, port, host);
  } catch (error) {
    await closeIfListening(server);
    throw error;
  }

  logger.info(`IncidentDesk API listening on port ${port}`);
  let databaseConnected = false;
  try {
    await connectDatabase();
    databaseConnected = true;
    logger.info('MongoDB connected');
  } catch {
    logger.warn('MongoDB is unavailable; API remains live and readiness reports not ready');
  }

  let slaMonitor;
  if (databaseConnected && initializeSlaMonitor) {
    try { slaMonitor = await initializeSlaMonitor(); }
    catch { logger.error('SLA monitor did not start because notification indexes could not be initialized'); }
  }
  return { server, databaseConnected, slaMonitor };
}

export async function runServerStartup({ server, port, host, connectDatabase, initializeSlaMonitor, cleanupDatabase = async () => {}, logger = console, setExitCode = (code) => { process.exitCode = code; } }) {
  try {
    return await startHttpService({ server, port, host, connectDatabase, initializeSlaMonitor, logger });
  } catch (error) {
    const code = /^[A-Z0-9_]{1,32}$/.test(error?.code ?? '') ? error.code : 'HTTP_LISTEN_FAILED';
    logger.error(`Startup failed: HTTP listener could not bind on configured port ${port} (${code})`);
    try { await cleanupDatabase(); }
    catch { logger.error('Startup cleanup failed while closing the database connection'); }
    setExitCode(1);
    return null;
  }
}
