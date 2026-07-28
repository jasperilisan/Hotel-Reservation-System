# The Ledger — Hotel Reservation Records System

A full-stack hotel reservation system with user authentication, role-based
CRUD for rooms and bookings, and a hardened security layer. Built with
Node.js, Express, and SQLite (better-sqlite3) on the backend, and a
vanilla JS/HTML/CSS frontend (no build step required).

## Features

- **Authentication**: register/login with JWT access tokens + httpOnly
  refresh-token cookie, logout, password change.
- **CRUD**:
  - Rooms — create, read, update, delete (admin/staff manage inventory).
  - Reservations — create, read, update, cancel/delete, scoped to the
    logged-in user (staff/admin can see and manage everyone's).
- **Roles**: `customer`, `staff`, `admin` with route-level enforcement.
- **Booking integrity**: prevents double-booking a room for overlapping
  dates, enforces room capacity, auto-calculates total price.

## Security measures implemented

| Area | Measure |
|---|---|
| Passwords | Hashed with bcrypt (cost factor 12, configurable) — never stored or logged in plaintext |
| Sessions | Short-lived JWT access tokens (15 min) + httpOnly, `SameSite=Strict` refresh cookie (7 days). Access token is kept only in JS memory on the frontend, never in `localStorage`, to reduce XSS token-theft risk |
| Token revocation | A `token_version` column lets a password change instantly invalidate every existing token, everywhere |
| Brute force | Per-route rate limiting (strict on `/auth/*`) plus account lockout after repeated failed logins (5 attempts → 15 min lock, both configurable) |
| User enumeration | Login and registration return generic error messages; login also runs a dummy bcrypt comparison on unknown emails so response timing doesn't leak whether an account exists |
| SQL injection | 100% parameterized queries via `better-sqlite3` prepared statements — no string concatenation into SQL anywhere |
| Input validation | Every route validates and sanitizes input with `express-validator` (types, lengths, enums, formats) before it reaches a controller |
| Authorization | Role checks (`requireRole`) and resource-ownership checks (a customer can only read/modify their own reservations) enforced server-side, not just hidden in the UI |
| HTTP hardening | `helmet` sets CSP, `X-Frame-Options`, `X-Content-Type-Options`, etc. |
| CORS | Explicit allow-list of origins via `CORS_ORIGIN`, credentials scoped correctly |
| Payload limits | JSON body capped at 20kb to blunt payload-based DoS |
| Error handling | Centralized error handler never leaks stack traces or internal messages to the client; all errors are logged server-side instead |
| Audit trail | `audit_log` table records registrations, logins (success/fail), and password changes with IP address |
| Config hygiene | Secrets loaded from `.env` (never committed — see `.gitignore`); server refuses to start if JWT secrets are missing or too short |
| Data integrity | SQLite `CHECK` constraints and foreign keys enforce valid roles, statuses, positive prices/capacities, and `check_out > check_in` at the database level too, not just in application code |

No security setup is perfect — see **Going further** below for what a
production deployment should add on top of this.

## Project structure

```
hotel-reservation-system/
├── server.js                  # App entry point, security middleware stack
├── config/
│   ├── db.js                  # SQLite connection + schema (tables, constraints, indexes)
│   └── seed.js                # Creates a default admin user + sample rooms
├── middleware/
│   ├── auth.js                 # requireAuth (JWT check) + requireRole (RBAC)
│   ├── validate.js            # express-validator error formatting
│   └── errorHandler.js        # Centralized error handler
├── controllers/
│   ├── auth.controller.js     # register, login, refresh, logout, change-password
│   ├── rooms.controller.js    # Room CRUD
│   └── reservations.controller.js  # Reservation CRUD + overlap/capacity checks
├── routes/
│   ├── auth.routes.js
│   ├── rooms.routes.js
│   └── reservations.routes.js
├── public/                    # Frontend (static, served by Express)
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── .env.example                # Copy to .env and fill in real secrets
└── package.json
```

## Setup

1. **Install dependencies** (Node.js 18+ recommended):
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```
   Then edit `.env` and set real values for `JWT_ACCESS_SECRET` and
   `JWT_REFRESH_SECRET` — generate strong random strings, e.g.:
   ```bash
   openssl rand -hex 32
   ```
   The server will refuse to start if these are missing or too short.

3. **Seed the database** (creates the SQLite file, a default admin
   account, and a few sample rooms):
   ```bash
   npm run seed
   ```
   This prints a default admin login:
   - email: `admin@hotel.local`
   - password: `ChangeMe123!`

   **Change this password immediately** after your first login (via
   `POST /api/auth/change-password`) in any real deployment.

4. **Start the server**:
   ```bash
   npm start
   ```
   Then open `http://localhost:3000` in a browser.

## API overview

All request/response bodies are JSON. Protected routes require
`Authorization: Bearer <accessToken>`.

### Auth — `/api/auth`
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/register` | — | Create a customer account |
| POST | `/login` | — | Log in, returns access token + sets refresh cookie |
| POST | `/refresh` | refresh cookie | Issue a new access token |
| POST | `/logout` | — | Clears the refresh cookie |
| GET | `/me` | required | Current user info |
| POST | `/change-password` | required | Change password, revokes all sessions |

### Rooms — `/api/rooms`
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/` | — | List rooms (filter by `status`, `room_type`) |
| GET | `/:id` | — | Get one room |
| POST | `/` | admin/staff | Create a room |
| PUT | `/:id` | admin/staff | Update a room |
| DELETE | `/:id` | admin | Delete a room (blocked if it has active bookings) |

### Reservations — `/api/reservations` (all require auth)
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/` | any | List reservations (customers see only their own; staff/admin see all) |
| GET | `/:id` | owner or staff/admin | Get one reservation |
| POST | `/` | any | Create a reservation (validates availability, capacity, overlap) |
| PUT | `/:id` | owner or staff/admin | Update dates/guests/notes; only staff/admin may set arbitrary status |
| DELETE | `/:id` | owner or admin | Cancels the reservation (admin can pass `?hard=true` to permanently delete) |

## Roles

- **customer** (default on registration): manage only their own reservations.
- **staff**: everything a customer can do, plus manage room inventory and
  view/manage all reservations.
- **admin**: everything staff can do, plus delete rooms and hard-delete
  reservations. Promote a user to `staff`/`admin` directly in the database
  for now — there's no self-service role escalation endpoint, by design.

## Going further (production hardening ideas)

This project covers the core security fundamentals, but a production
deployment fronting real guest data should also consider:
- Serving over HTTPS only (and setting the `secure` cookie flag, which is
  already wired up to turn on automatically when `NODE_ENV=production`).
- A managed database (Postgres/MySQL) with connection pooling instead of
  file-based SQLite if you expect concurrent write load at scale.
- Email verification on registration and a proper password-reset flow.
- Multi-factor authentication for staff/admin accounts.
- A Web Application Firewall / managed DDoS protection in front of the app.
- Structured, shipped logging (e.g. to a SIEM) instead of `console.log`.
- Automated dependency vulnerability scanning (`npm audit`, Dependabot).
