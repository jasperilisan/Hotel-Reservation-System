require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./db');

const saltRounds = parseInt(process.env.BCRYPT_SALT_ROUNDS || '12', 10);

function seed() {
  const adminEmail = 'admin@hotel.local';
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);

  if (!existing) {
    const hash = bcrypt.hashSync('ChangeMe123!', saltRounds);
    db.prepare(
      `INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)`
    ).run('admin', adminEmail, hash, 'admin');
    console.log('Created default admin user:');
    console.log('  email: admin@hotel.local');
    console.log('  password: ChangeMe123!');
    console.log('  IMPORTANT: log in and change this password immediately.');
  } else {
    console.log('Admin user already exists, skipping.');
  }

  const roomCount = db.prepare('SELECT COUNT(*) AS count FROM rooms').get().count;
  if (roomCount === 0) {
    const insertRoom = db.prepare(
      `INSERT INTO rooms (room_number, room_type, price_per_night, capacity, description, status)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const sampleRooms = [
      ['101', 'single', 79.0, 1, 'Cozy single room with city view', 'available'],
      ['102', 'double', 119.0, 2, 'Double room with queen bed', 'available'],
      ['201', 'suite', 229.0, 4, 'Spacious suite with living area', 'available'],
      ['301', 'deluxe', 349.0, 2, 'Deluxe room with private balcony', 'available'],
    ];
    const insertMany = db.transaction((rooms) => {
      for (const room of rooms) insertRoom.run(...room);
    });
    insertMany(sampleRooms);
    console.log(`Seeded ${sampleRooms.length} sample rooms.`);
  } else {
    console.log('Rooms already exist, skipping.');
  }
}

seed();
