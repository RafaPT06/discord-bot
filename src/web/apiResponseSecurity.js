function secureApiHeaders(_req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return next();
}

function apiErrorHandler(err, _req, res, next) {
  if (res.headersSent) return next(err);
  const status = err?.type === 'entity.too.large' ? 413 : err?.type === 'entity.parse.failed' ? 400 : 500;
  const error = status === 413 ? 'Request body is too large.' : status === 400 ? 'Invalid JSON request body.' : 'Request could not be completed.';
  return res.status(status).json({ ok: false, error });
}

function sendApiError(res, err, fallback) {
  const status = Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode <= 599 ? err.statusCode : 500;
  return res.status(status).json({ ok: false, error: status < 500 && typeof err.message === 'string' ? err.message : fallback });
}

module.exports = { secureApiHeaders, apiErrorHandler, sendApiError };
