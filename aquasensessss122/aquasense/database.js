const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const db = new Database('./aquasense.db');

// Enable WAL mode for better performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initDB() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('resident','driver','admin')),
      society TEXT,
      address TEXT,
      ward TEXT,
      phone TEXT,
      vehicle_number TEXT,
      vehicle_capacity_kl REAL DEFAULT 10,
      is_approved INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      resident_id TEXT NOT NULL,
      driver_id TEXT,
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending','assigned','en_route','delivered','cancelled')),
      quantity_kl REAL DEFAULT 10,
      ward TEXT,
      society TEXT,
      address TEXT,
      scheduled_at DATETIME,
      delivered_at DATETIME,
      otp TEXT,
      payment_method TEXT DEFAULT 'esewa' CHECK(payment_method IN ('esewa','khalti','cash')),
      amount REAL DEFAULT 500,
      invoice_no TEXT,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(resident_id) REFERENCES users(id),
      FOREIGN KEY(driver_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS grievances (
      id TEXT PRIMARY KEY,
      resident_id TEXT NOT NULL,
      booking_id TEXT,
      type TEXT NOT NULL CHECK(type IN ('delayed_delivery','poor_quality','overcharging','driver_behaviour','other')),
      description TEXT NOT NULL,
      status TEXT DEFAULT 'open' CHECK(status IN ('open','in_progress','resolved','closed')),
      admin_notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(resident_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Safe migration: add GPS columns if they don't exist
  try { db.exec('ALTER TABLE bookings ADD COLUMN driver_lat REAL'); } catch (_) { }
  try { db.exec('ALTER TABLE bookings ADD COLUMN driver_lng REAL'); } catch (_) { }

  // Seed crisis_mode config
  const existingConfig = db.prepare("SELECT key FROM system_config WHERE key='crisis_mode'").get();
  if (!existingConfig) {
    db.prepare("INSERT INTO system_config(key,value) VALUES('crisis_mode','false')").run();
    db.prepare("INSERT INTO system_config(key,value) VALUES('weekly_quota','5')").run();
  }

  // Seed admin user
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@aquasense.com.np';
  const existingAdmin = db.prepare("SELECT id FROM users WHERE email=? AND role='admin'").get(adminEmail);
  if (!existingAdmin) {
    const { v4: uuidv4 } = require('uuid');
    const hash = bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'Admin@Nepal2026', 10);
    db.prepare(`
      INSERT INTO users(id,name,email,password_hash,role,is_approved,created_at)
      VALUES(?,?,?,?,'admin',1,CURRENT_TIMESTAMP)
    `).run(uuidv4(), 'AquaSense Admin', adminEmail, hash);
    console.log(`Admin seeded: ${adminEmail}`);
  }

  console.log('Database initialised');
}

module.exports = { db, initDB };
