import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createAuthController } from '../controllers/authController.js';
import { errorResponse } from '../utils/apiResponse.js';

export function createAuthenticationLimiter({ windowMs = 15 * 60 * 1000, limit = 10 } = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => errorResponse(res, 'Too many authentication attempts. Try again later.', 429, 'RATE_LIMITED'),
  });
}

export function authRouter({ authService, authentication, authRateLimitOptions }) {
  const router = Router();
  const controller = createAuthController({ authService });
  const authenticationLimiter = createAuthenticationLimiter(authRateLimitOptions);
  const passwordChangeLimiter = createAuthenticationLimiter(authRateLimitOptions);
  router.get('/csrf', controller.csrf);
  router.post('/register', authenticationLimiter, controller.register);
  router.post('/login', authenticationLimiter, controller.login);
  router.post('/logout', controller.logout);
  router.get('/me', authentication.authenticate, authentication.requireActiveAccount, controller.me);
  router.patch('/profile', authentication.authenticate, authentication.requireActiveAccount, controller.profile);
  router.patch('/password', passwordChangeLimiter, authentication.authenticate, authentication.requireActiveAccount, controller.password);
  return router;
}
