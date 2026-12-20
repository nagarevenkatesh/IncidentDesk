import jwt from 'jsonwebtoken';
import { parseEnvironment } from '../config/env.js';
import { AUTH_COOKIE_NAME } from '../utils/authCookies.js';
import { errorResponse } from '../utils/apiResponse.js';

export function createAuthMiddleware({ userRepository, config = parseEnvironment() }) {
  async function authenticate(req, res, next) {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (!token) return errorResponse(res, 'Authentication required', 401, 'UNAUTHENTICATED');
    let claims;
    try {
      claims = jwt.verify(token, config.JWT_SECRET, { issuer: 'incidentdesk', audience: 'incidentdesk-client', algorithms: ['HS256'] });
    } catch {
      return errorResponse(res, 'Authentication required', 401, 'UNAUTHENTICATED');
    }
    try {
      const user = await userRepository.findById(claims.sub);
      if (!user) return errorResponse(res, 'Authentication required', 401, 'UNAUTHENTICATED');
      if ((claims.av ?? 0) !== (user.authVersion ?? 0)) return errorResponse(res, 'Authentication required', 401, 'UNAUTHENTICATED');
      req.user = user;
      return next();
    } catch (error) {
      return next(error);
    }
  }

  function requireActiveAccount(req, res, next) {
    if (!req.user?.isActive) return errorResponse(res, 'This account is inactive', 403, 'ACCOUNT_INACTIVE');
    return next();
  }

  function requireRole(...roles) {
    return (req, res, next) => {
      if (!req.user) return errorResponse(res, 'Authentication required', 401, 'UNAUTHENTICATED');
      if (!req.user.isActive) return errorResponse(res, 'This account is inactive', 403, 'ACCOUNT_INACTIVE');
      if (!roles.includes(req.user.role)) return errorResponse(res, 'You do not have permission to access this resource', 403, 'FORBIDDEN');
      return next();
    };
  }

  return { authenticate, requireActiveAccount, requireRole };
}
