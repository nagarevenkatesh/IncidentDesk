import { Router } from 'express';
import { createIncidentController } from '../controllers/incidentController.js';
import { createIncidentService } from '../services/incidentService.js';
import { createIncidentCommentService } from '../services/incidentCommentService.js';
import { createIncidentCommentController } from '../controllers/incidentCommentController.js';

export function createIncidentRouter({ authentication, incidentService = createIncidentService(), commentService = createIncidentCommentService() }) {
  const router = Router();
  const controller = createIncidentController({ incidentService });
  const commentController = createIncidentCommentController({ commentService });
  router.use(authentication.authenticate, authentication.requireActiveAccount);
  router.get('/', controller.list);
  router.get('/export', controller.export);
  router.post('/', controller.create);
  router.get('/:id/comments', commentController.list);
  router.post('/:id/comments', commentController.create);
  router.get('/:id/activity', controller.activity);
  router.get('/:id', controller.get);
  router.patch('/:id/assign', authentication.requireRole('admin'), controller.assign);
  router.patch('/:id/status', controller.status);
  router.patch('/:id', controller.update);
  return router;
}
