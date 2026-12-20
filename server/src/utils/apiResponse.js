export function successResponse(res, data, message = 'Request successful', status = 200) {
  return res.status(status).json({ success: true, message, data });
}

export function errorResponse(res, message, status = 500, code = 'INTERNAL_ERROR') {
  return res.status(status).json({ success: false, message, error: { code } });
}
