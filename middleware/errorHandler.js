/**
 * Centralized error handler. Ensures stack traces and internal
 * details never leak to clients, while still logging server-side.
 */
function errorHandler(err, req, res, next) {
  console.error(`[${new Date().toISOString()}] Unhandled error:`, err);

  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large.' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON in request body.' });
  }

  const status = err.status || 500;
  const message =
    status === 500 ? 'An unexpected error occurred. Please try again later.' : err.message;

  res.status(status).json({ error: message });
}

module.exports = errorHandler;
