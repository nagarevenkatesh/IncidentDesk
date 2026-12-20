import { errorResponse } from '../utils/apiResponse.js';

function duplicateKeyDiagnostic(error) {
  const message = typeof error?.message === 'string' ? error.message : '';
  const namespace = error?.ns ?? error?.namespace ?? message.match(/collection:\s+([^\s]+)/)?.[1];
  const collection = typeof namespace === 'string' ? namespace.split('.').at(-1) : undefined;
  const indexName = (typeof error?.indexName === 'string' ? error.indexName : undefined)
    ?? (typeof error?.index === 'string' ? error.index : undefined)
    ?? message.match(/index:\s+(.+?)\s+dup key:/)?.[1];
  const keyPattern = error?.keyPattern && typeof error.keyPattern === 'object'
    ? Object.fromEntries(Object.entries(error.keyPattern).filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value)))
    : undefined;
  // Do not log keyValue or the raw MongoDB message; both can contain stored values.
  console.error('MongoDB duplicate-key diagnostic', JSON.stringify({ code: error?.code, collection, indexName, keyPattern }));
}

export function errorHandler(error, _req, res, _next) {
  if (error?.code === 11000) {
    duplicateKeyDiagnostic(error);
    if (error.keyPattern?.email || error.keyValue?.email) return errorResponse(res, 'An account with this email already exists', 409, 'EMAIL_EXISTS');
    return errorResponse(res, 'A record with these unique values already exists', 409, 'DUPLICATE_RESOURCE');
  }
  if (error?.name === 'ValidationError' || error?.name === 'CastError') return errorResponse(res, 'The submitted information is invalid', 400, 'VALIDATION_ERROR');
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
  if (status >= 500) console.error(error);
  const message = status >= 500 ? 'An unexpected server error occurred' : error.message;
  const code = status >= 500 ? 'INTERNAL_ERROR' : /^[A-Z][A-Z0-9_]{1,49}$/.test(error.code ?? '') ? error.code : 'REQUEST_ERROR';
  return errorResponse(res, message, status, code);
}
