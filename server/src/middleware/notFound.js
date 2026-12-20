import { errorResponse } from '../utils/apiResponse.js';

export function notFound(req, res) {
  return errorResponse(res, `Route ${req.method} ${req.originalUrl} was not found`, 404, 'NOT_FOUND');
}
