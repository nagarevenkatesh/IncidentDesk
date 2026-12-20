import { Router } from 'express';
import { createNotificationController } from '../controllers/notificationController.js';
import { createNotificationService } from '../services/notificationService.js';

export function createNotificationRouter({ authentication, notificationService = createNotificationService() }) {
  const router = Router();
  const controller = createNotificationController({ notificationService });
  router.use(authentication.authenticate, authentication.requireActiveAccount);
  router.get('/', controller.list);
  router.get('/unread-count', controller.unreadCount);
  router.patch('/read-all', controller.markAllRead);
  router.patch('/:id/read', controller.markRead);
  return router;
}
