import { errorResponse } from '../utils/apiResponse.js';
import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME, verifyCsrfToken, sameToken } from '../services/csrfService.js';
import { AUTH_COOKIE_NAME } from '../utils/authCookies.js';

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

export function csrfProtection(req, res, next) {
  if (safeMethods.has(req.method)) return next();
  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.get(CSRF_HEADER_NAME);
  if (!cookieToken || !headerToken || !sameToken(cookieToken, headerToken) || !verifyCsrfToken(cookieToken, { sessionToken: req.cookies?.[AUTH_COOKIE_NAME] })) {
    return errorResponse(res, 'A valid CSRF token is required', 403, 'CSRF_INVALID');
  }
  return next();
}
