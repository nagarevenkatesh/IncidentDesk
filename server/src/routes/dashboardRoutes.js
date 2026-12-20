import { Router } from 'express';
import { createDashboardController } from '../controllers/dashboardController.js';
import { createDashboardService } from '../services/dashboardService.js';

export function createDashboardRouter({ authentication, dashboardService = createDashboardService() }) {
  const router = Router();
  const controller = createDashboardController({ dashboardService });
  router.use(authentication.authenticate, authentication.requireActiveAccount);
  router.get('/', controller.overview);
  return router;
}
