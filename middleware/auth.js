const jwt = require('jsonwebtoken');
const db = require('../config/db');

/**
 * Verifies the access token sent as a Bearer header.
 * Also re-checks token_version against the DB so that revoked/rotated
 * credentials (e.g. after a password change) can't keep working.
 */
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET);

    const user = db
      .prepare('SELECT id, username, email, role, token_version FROM users WHERE id = ?')
      .get(payload.sub);

    if (!user) {
      return res.status(401).json({ error: 'Invalid session.' });
    }
    if (user.token_version !== payload.tv) {
      // Token was issued before a password change / logout-all event.
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }

    req.user = { id: user.id, username: user.username, email: user.email, role: user.role };
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

/**
 * Restricts a route to one or more roles. Use after requireAuth.
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
