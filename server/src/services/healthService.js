export function getReadiness(databaseReady) {
  return {
    status: databaseReady ? 'ready' : 'not_ready',
    checks: { database: databaseReady ? 'connected' : 'disconnected' },
  };
}
