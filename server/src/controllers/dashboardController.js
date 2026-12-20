import { errorResponse, successResponse } from '../utils/apiResponse.js';
import { dashboardQuerySchema } from '../validation/dashboardSchemas.js';

export function createDashboardController({ dashboardService }) {
  return {
    async overview(req, res, next) {
      const parsed = dashboardQuerySchema.safeParse(req.query);
      if (!parsed.success) return errorResponse(res, 'Choose a supported dashboard range', 400, 'VALIDATION_ERROR');
      try { return successResponse(res, await dashboardService.overview(parsed.data.range, req.user), 'Dashboard loaded'); }
      catch (error) { return next(error); }
    },
  };
}
