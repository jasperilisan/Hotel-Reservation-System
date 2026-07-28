const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');

const SALT_ROUNDS = parseInt(process.env.BCRYPT_SALT_ROUNDS || '12', 10);
const MAX_ATTEMPTS = parseInt(process.env.MAX_LOGIN_ATTEMPTS || '5', 10);
const LOCKOUT_MINUTES = parseInt(process.env.LOCKOUT_DURATION_MINUTES || '15', 10);

function logAudit(userId, action, details, req) {
  db.prepare(
    `INSERT INTO audit_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)`
  ).run(userId, action, details || null, req.ip);
}

function signAccessToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, tv: user.token_version },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m' }
  );
}

function signRefreshToken(user) {
  return jwt.sign(
    { sub: user.id, tv: user.token_version },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d' }
  );
}

function setRefreshCookie(res, token) {
  res.cookie('refreshToken', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
}

// POST /api/auth/register
function register(req, res) {
  const { username, email, password } = req.body;

  const existing = db
    .prepare('SELECT id FROM users WHERE email = ? OR username = ?')
    .get(email, username);
  if (existing) {
    // Deliberately generic message — do not reveal which field collided.
    return res.status(409).json({ error: 'An account with these details already exists.' });
  }

  const passwordHash = bcrypt.hashSync(password, SALT_ROUNDS);
  const result = db
    .prepare(
      `INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, 'customer')`
    )
    .run(username, email, passwordHash);

  logAudit(result.lastInsertRowid, 'register', null, req);

  return res.status(201).json({
    message: 'Account created successfully. You can now log in.',
    user: { id: result.lastInsertRowid, username, email, role: 'customer' },
  });
}

// POST /api/auth/login
function login(req, res) {
  const { email, password } = req.body;

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);

  // Constant-shape response whether or not the user exists, to avoid
  // leaking which emails are registered (user enumeration).
  const genericError = () => res.status(401).json({ error: 'Invalid email or password.' });

  if (!user) {
    // Still run a hash comparison against a dummy value so response
    // timing doesn't reveal whether the email exists.
    bcrypt.compareSync(password || '', '$2a$12$invalidsaltinvalidsaltinvalidsO');
    return genericError();
  }

  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    const minutesLeft = Math.ceil((new Date(user.locked_until) - new Date()) / 60000);
    return res.status(423).json({
      error: `Account temporarily locked due to repeated failed attempts. Try again in ${minutesLeft} minute(s).`,
    });
  }

  const passwordMatches = bcrypt.compareSync(password, user.password_hash);

  if (!passwordMatches) {
    const attempts = user.failed_login_attempts + 1;
    let lockedUntil = null;
    if (attempts >= MAX_ATTEMPTS) {
      lockedUntil = new Date(Date.now() + LOCKOUT_MINUTES * 60000).toISOString();
    }
    db.prepare(
      'UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?'
    ).run(attempts, lockedUntil, user.id);

    logAudit(user.id, 'login_failed', `attempt ${attempts}`, req);
    return genericError();
  }

  // Success: reset lockout counters
  db.prepare(
    'UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?'
  ).run(user.id);

  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  setRefreshCookie(res, refreshToken);

  logAudit(user.id, 'login_success', null, req);

  return res.json({
    accessToken,
    user: { id: user.id, username: user.username, email: user.email, role: user.role },
  });
}

// POST /api/auth/refresh
function refresh(req, res) {
  const token = req.cookies?.refreshToken;
  if (!token) return res.status(401).json({ error: 'No refresh token provided.' });

  try {
    const payload = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);

    if (!user || user.token_version !== payload.tv) {
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }

    const accessToken = signAccessToken(user);
    return res.json({ accessToken });
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired refresh token.' });
  }
}

// POST /api/auth/logout
function logout(req, res) {
  res.clearCookie('refreshToken', { path: '/api/auth' });
  return res.json({ message: 'Logged out successfully.' });
}

// POST /api/auth/change-password
function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);

  if (!bcrypt.compareSync(currentPassword, user.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  const newHash = bcrypt.hashSync(newPassword, SALT_ROUNDS);
  // Bumping token_version invalidates all existing access/refresh tokens
  // (log the user out of every device) after a password change.
  db.prepare(
    'UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = datetime(\'now\') WHERE id = ?'
  ).run(newHash, user.id);

  logAudit(user.id, 'password_changed', null, req);
  res.clearCookie('refreshToken', { path: '/api/auth' });

  return res.json({ message: 'Password updated. Please log in again.' });
}

// GET /api/auth/me
function me(req, res) {
  return res.json({ user: req.user });
}

module.exports = { register, login, refresh, logout, changePassword, me };
