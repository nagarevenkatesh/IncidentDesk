import { successResponse } from '../utils/apiResponse.js';
import { getReadiness } from '../services/healthService.js';

export function getHealth(_req, res) {
  return successResponse(res, { status: 'ok' }, 'IncidentDesk API is running');
}

export function getReady(isDatabaseReady) {
  return (_req, res) => {
    const readiness = getReadiness(isDatabaseReady());
    return res.status(readiness.status === 'ready' ? 200 : 503).json({
      success: readiness.status === 'ready',
      message: readiness.status === 'ready' ? 'Application is ready' : 'Application dependencies are not ready',
      data: readiness,
    });
  };
}
