const db = require('../config/db');

function nightsBetween(checkIn, checkOut) {
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((new Date(checkOut) - new Date(checkIn)) / msPerDay);
}

function roomHasOverlap(roomId, checkIn, checkOut, excludeReservationId = null) {
  let query = `
    SELECT COUNT(*) AS count FROM reservations
    WHERE room_id = ?
      AND status IN ('confirmed', 'checked_in')
      AND date(check_in) < date(?)
      AND date(check_out) > date(?)
  `;
  const params = [roomId, checkOut, checkIn];

  if (excludeReservationId) {
    query += ' AND id != ?';
    params.push(excludeReservationId);
  }

  return db.prepare(query).get(...params).count > 0;
}

// GET /api/reservations
// Customers see only their own; staff/admin see all (optionally filtered by user_id).
function listReservations(req, res) {
  const isPrivileged = ['admin', 'staff'].includes(req.user.role);
  const { status, user_id } = req.query;

  let query = `
    SELECT r.*, u.username, u.email, rm.room_number, rm.room_type
    FROM reservations r
    JOIN users u ON u.id = r.user_id
    JOIN rooms rm ON rm.id = r.room_id
    WHERE 1=1
  `;
  const params = [];

  if (!isPrivileged) {
    query += ' AND r.user_id = ?';
    params.push(req.user.id);
  } else if (user_id) {
    query += ' AND r.user_id = ?';
    params.push(user_id);
  }

  if (status) {
    query += ' AND r.status = ?';
    params.push(status);
  }

  query += ' ORDER BY r.check_in DESC';

  const reservations = db.prepare(query).all(...params);
  res.json({ reservations });
}

// GET /api/reservations/:id
function getReservation(req, res) {
  const reservation = db
    .prepare(
      `SELECT r.*, u.username, u.email, rm.room_number, rm.room_type
       FROM reservations r
       JOIN users u ON u.id = r.user_id
       JOIN rooms rm ON rm.id = r.room_id
       WHERE r.id = ?`
    )
    .get(req.params.id);

  if (!reservation) return res.status(404).json({ error: 'Reservation not found.' });

  const isOwner = reservation.user_id === req.user.id;
  const isPrivileged = ['admin', 'staff'].includes(req.user.role);
  if (!isOwner && !isPrivileged) {
    return res.status(403).json({ error: 'You do not have access to this reservation.' });
  }

  res.json({ reservation });
}

// POST /api/reservations
function createReservation(req, res) {
  const { room_id, check_in, check_out, guests, notes } = req.body;

  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(room_id);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  if (room.status !== 'available') {
    return res.status(409).json({ error: 'This room is not currently available for booking.' });
  }
  if (guests > room.capacity) {
    return res.status(400).json({ error: `This room can accommodate at most ${room.capacity} guest(s).` });
  }
  if (roomHasOverlap(room_id, check_in, check_out)) {
    return res.status(409).json({ error: 'This room is already booked for the selected dates.' });
  }

  const nights = nightsBetween(check_in, check_out);
  const totalPrice = Math.round(nights * room.price_per_night * 100) / 100;

  const result = db
    .prepare(
      `INSERT INTO reservations (user_id, room_id, check_in, check_out, guests, total_price, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(req.user.id, room_id, check_in, check_out, guests || 1, totalPrice, notes || null);

  const reservation = db.prepare('SELECT * FROM reservations WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ reservation });
}

// PUT /api/reservations/:id
function updateReservation(req, res) {
  const reservation = db.prepare('SELECT * FROM reservations WHERE id = ?').get(req.params.id);
  if (!reservation) return res.status(404).json({ error: 'Reservation not found.' });

  const isOwner = reservation.user_id === req.user.id;
  const isPrivileged = ['admin', 'staff'].includes(req.user.role);
  if (!isOwner && !isPrivileged) {
    return res.status(403).json({ error: 'You do not have access to this reservation.' });
  }
  if (reservation.status === 'cancelled' || reservation.status === 'checked_out') {
    return res.status(409).json({ error: `Cannot modify a reservation that is already ${reservation.status}.` });
  }

  const checkIn = req.body.check_in || reservation.check_in;
  const checkOut = req.body.check_out || reservation.check_out;
  const guests = req.body.guests !== undefined ? req.body.guests : reservation.guests;

  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(reservation.room_id);
  if (guests > room.capacity) {
    return res.status(400).json({ error: `This room can accommodate at most ${room.capacity} guest(s).` });
  }
  if (
    (req.body.check_in || req.body.check_out) &&
    roomHasOverlap(reservation.room_id, checkIn, checkOut, reservation.id)
  ) {
    return res.status(409).json({ error: 'This room is already booked for the selected dates.' });
  }

  // Only staff/admin may change status directly (e.g. check_in / check_out).
  let status = reservation.status;
  if (req.body.status !== undefined) {
    if (!isPrivileged && req.body.status !== 'cancelled') {
      return res.status(403).json({ error: 'Only staff can set this status.' });
    }
    status = req.body.status;
  }

  const nights = nightsBetween(checkIn, checkOut);
  const totalPrice = Math.round(nights * room.price_per_night * 100) / 100;

  db.prepare(
    `UPDATE reservations
     SET check_in = ?, check_out = ?, guests = ?, status = ?, total_price = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(checkIn, checkOut, guests, status, totalPrice, req.body.notes ?? reservation.notes, reservation.id);

  const updated = db.prepare('SELECT * FROM reservations WHERE id = ?').get(reservation.id);
  res.json({ reservation: updated });
}

// DELETE /api/reservations/:id  (soft delete via cancellation; hard delete for admin)
function deleteReservation(req, res) {
  const reservation = db.prepare('SELECT * FROM reservations WHERE id = ?').get(req.params.id);
  if (!reservation) return res.status(404).json({ error: 'Reservation not found.' });

  const isOwner = reservation.user_id === req.user.id;
  const isAdmin = req.user.role === 'admin';
  if (!isOwner && !isAdmin) {
    return res.status(403).json({ error: 'You do not have access to this reservation.' });
  }

  if (isAdmin && req.query.hard === 'true') {
    db.prepare('DELETE FROM reservations WHERE id = ?').run(reservation.id);
    return res.json({ message: 'Reservation permanently deleted.' });
  }

  db.prepare(
    "UPDATE reservations SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?"
  ).run(reservation.id);
  res.json({ message: 'Reservation cancelled.' });
}

module.exports = { listReservations, getReservation, createReservation, updateReservation, deleteReservation };
