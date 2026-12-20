import { Router } from 'express';
import { createUserController } from '../controllers/userController.js';
import { createUserManagementService } from '../services/userManagementService.js';

export function createUserRouter({ authentication, userManagementService = createUserManagementService() }) {
  const router = Router();
  const controller = createUserController({ userManagementService });
  router.use(authentication.authenticate, authentication.requireActiveAccount, authentication.requireRole('admin'));
  router.get('/technicians', controller.technicians);
  router.get('/', controller.list);
  router.patch('/:id/role', controller.role);
  router.patch('/:id/status', controller.status);
  return router;
}
