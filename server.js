require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

const authRoutes = require('./routes/auth.routes');
const roomsRoutes = require('./routes/rooms.routes');
const reservationsRoutes = require('./routes/reservations.routes');
const errorHandler = require('./middleware/errorHandler');

// Fail fast if critical secrets are missing/weak — better than running insecurely.
['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'].forEach((key) => {
  if (!process.env[key] || process.env[key].length < 16) {
    console.error(`FATAL: ${key} is missing or too short. Set a strong value in .env`);
    process.exit(1);
  }
});

const app = express();

// Behind a reverse proxy (e.g. Nginx/Heroku)? Trust the first hop so
// req.ip and rate limiting see the real client IP.
app.set('trust proxy', 1);

// --- Security middleware ---
app.use(helmet()); // sets sane security headers (CSP, X-Frame-Options, etc.)
app.use(
  cors({
    origin: (process.env.CORS_ORIGIN || 'http://localhost:3000').split(','),
    credentials: true,
  })
);
app.use(express.json({ limit: '20kb' })); // small body limit mitigates payload DoS
app.use(cookieParser());

// Global rate limit as a coarse backstop; auth routes have their own tighter limit.
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

// --- Static frontend ---
app.use(express.static(path.join(__dirname, 'public')));

// --- API routes ---
app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomsRoutes);
app.use('/api/reservations', reservationsRoutes);

app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

// 404 for unmatched API routes
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found.' }));

// Centralized error handler (must be last)
app.use(errorHandler);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Hotel reservation system running on http://localhost:${PORT}`);
});
