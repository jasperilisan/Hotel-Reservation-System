const { validationResult } = require('express-validator');

/**
 * Runs after express-validator check() chains. Returns a clean 400
 * with field-level messages instead of leaking internals.
 */
function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      error: 'Validation failed.',
      details: errors.array().map((e) => ({ field: e.path, message: e.msg })),
    });
  }
  next();
}

module.exports = { handleValidation };
