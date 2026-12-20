import { z } from 'zod';
import { errorResponse, successResponse } from '../utils/apiResponse.js';
import { AUTH_COOKIE_NAME, CSRF_COOKIE_NAME, authCookieOptions, csrfCookieOptions, clearCookieOptions } from '../utils/authCookies.js';
import { createCsrfToken } from '../services/csrfService.js';
import { serializePublicUser } from '../services/authService.js';
import { newPasswordSchema, loginPasswordSchema } from '../validation/password.js';

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(254),
  password: newPasswordSchema,
}).strict();

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: loginPasswordSchema,
}).strict();
const profileSchema = z.object({ name: z.string().trim().min(2).max(80) }).strict();
const passwordChangeSchema = z.object({ currentPassword: loginPasswordSchema, newPassword: newPasswordSchema }).strict();

function parseBody(schema, body, res) {
  const result = schema.safeParse(body);
  if (!result.success) {
    errorResponse(res, 'Please check the submitted information', 400, 'VALIDATION_ERROR');
    return null;
  }
  return result.data;
}

function issueSession(res, token, user) {
  res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions());
  const csrfToken = createCsrfToken({ sessionToken: token });
  res.cookie(CSRF_COOKIE_NAME, csrfToken, csrfCookieOptions());
  return { user, csrfToken };
}

export function createAuthController({ authService }) {
  return {
    csrf(req, res) {
      const csrfToken = createCsrfToken({ sessionToken: req.cookies?.[AUTH_COOKIE_NAME] });
      res.cookie(CSRF_COOKIE_NAME, csrfToken, csrfCookieOptions());
      return successResponse(res, { token: csrfToken }, 'CSRF token initialized');
    },
    async register(req, res, next) {
      const body = parseBody(registerSchema, req.body, res);
      if (!body) return undefined;
      try {
        const { user, token } = await authService.register(body);
        return successResponse(res, issueSession(res, token, user), 'Account created', 201);
      } catch (error) { return next(error); }
    },
    async login(req, res, next) {
      const body = parseBody(loginSchema, req.body, res);
      if (!body) return undefined;
      try {
        const { user, token } = await authService.login(body);
        return successResponse(res, issueSession(res, token, user), 'Signed in');
      } catch (error) { return next(error); }
    },
    async me(req, res, next) {
      try {
        return successResponse(res, { user: serializePublicUser(req.user) }, 'Session restored');
      } catch (error) { return next(error); }
    },
    async profile(req, res, next) {
      const body = parseBody(profileSchema, req.body, res);
      if (!body) return undefined;
      try {
        const user = await authService.updateProfile(req.user._id ?? req.user.id, body);
        return successResponse(res, { user }, 'Profile updated');
      } catch (error) { return next(error); }
    },
    async password(req, res, next) {
      const body = parseBody(passwordChangeSchema, req.body, res);
      if (!body) return undefined;
      try {
        const result = await authService.changePassword(req.user._id ?? req.user.id, body);
        const options = clearCookieOptions();
        res.clearCookie(AUTH_COOKIE_NAME, options);
        res.clearCookie(CSRF_COOKIE_NAME, { ...options, httpOnly: false });
        return successResponse(res, result, 'Password updated. Sign in again to continue.');
      } catch (error) { return next(error); }
    },
    logout(_req, res) {
      const options = clearCookieOptions();
      res.clearCookie(AUTH_COOKIE_NAME, options);
      res.clearCookie(CSRF_COOKIE_NAME, { ...options, httpOnly: false });
      return successResponse(res, { authenticated: false }, 'Signed out');
    },
  };
}
