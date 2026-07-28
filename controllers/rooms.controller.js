const db = require('../config/db');

// GET /api/rooms  (public: anyone can browse rooms)
function listRooms(req, res) {
  const { status, room_type } = req.query;
  let query = 'SELECT * FROM rooms WHERE 1=1';
  const params = [];

  if (status) {
    query += ' AND status = ?';
    params.push(status);
  }
  if (room_type) {
    query += ' AND room_type = ?';
    params.push(room_type);
  }
  query += ' ORDER BY room_number';

  const rooms = db.prepare(query).all(...params);
  res.json({ rooms });
}

// GET /api/rooms/:id
function getRoom(req, res) {
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(req.params.id);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  res.json({ room });
}

// POST /api/rooms  (admin/staff only)
function createRoom(req, res) {
  const { room_number, room_type, price_per_night, capacity, description, status } = req.body;

  const existing = db.prepare('SELECT id FROM rooms WHERE room_number = ?').get(room_number);
  if (existing) {
    return res.status(409).json({ error: 'A room with this number already exists.' });
  }

  const result = db
    .prepare(
      `INSERT INTO rooms (room_number, room_type, price_per_night, capacity, description, status)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(room_number, room_type, price_per_night, capacity, description || null, status || 'available');

  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ room });
}

// PUT /api/rooms/:id  (admin/staff only)
function updateRoom(req, res) {
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(req.params.id);
  if (!room) return res.status(404).json({ error: 'Room not found.' });

  const fields = ['room_number', 'room_type', 'price_per_night', 'capacity', 'description', 'status'];
  const updates = [];
  const params = [];

  for (const field of fields) {
    if (req.body[field] !== undefined) {
      updates.push(`${field} = ?`);
      params.push(req.body[field]);
    }
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No valid fields provided to update.' });
  }

  updates.push("updated_at = datetime('now')");
  params.push(req.params.id);

  db.prepare(`UPDATE rooms SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  const updated = db.prepare('SELECT * FROM rooms WHERE id = ?').get(req.params.id);
  res.json({ room: updated });
}

// DELETE /api/rooms/:id  (admin only)
function deleteRoom(req, res) {
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(req.params.id);
  if (!room) return res.status(404).json({ error: 'Room not found.' });

  const activeReservations = db
    .prepare(
      `SELECT COUNT(*) AS count FROM reservations
       WHERE room_id = ? AND status IN ('confirmed', 'checked_in')`
    )
    .get(req.params.id).count;

  if (activeReservations > 0) {
    return res.status(409).json({
      error: 'Cannot delete a room with active or upcoming reservations. Cancel them first.',
    });
  }

  db.prepare('DELETE FROM rooms WHERE id = ?').run(req.params.id);
  res.json({ message: 'Room deleted successfully.' });
}

module.exports = { listRooms, getRoom, createRoom, updateRoom, deleteRoom };
