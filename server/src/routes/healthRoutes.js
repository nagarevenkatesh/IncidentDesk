import { Router } from 'express';
import { getHealth, getReady } from '../controllers/healthController.js';

export function createHealthRouter(isDatabaseReady) {
  const router = Router();
  router.get('/health', getHealth);
  router.get('/ready', getReady(isDatabaseReady));
  return router;
}
