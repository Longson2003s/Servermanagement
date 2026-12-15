const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./auth');

function initDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_code TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT 'Kỹ thuật viên hệ thống',
      role TEXT NOT NULL CHECK (role IN ('admin', 'inspector')) DEFAULT 'inspector',
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inspections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_name TEXT NOT NULL,
      temperature REAL NOT NULL,
      humidity REAL NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('normal', 'warning')),
      shift TEXT NOT NULL DEFAULT 'Sáng',
      checked_at TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      inspector_id INTEGER NOT NULL,
      inspector_code TEXT NOT NULL,
      inspector_name TEXT NOT NULL,
      confirmed INTEGER NOT NULL DEFAULT 1,
      confirmed_at TEXT NOT NULL,
      signature_data TEXT NOT NULL DEFAULT '',
      integrity_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (inspector_id) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_inspections_checked_at ON inspections(checked_at DESC);
    CREATE INDEX IF NOT EXISTS idx_inspections_inspector_id ON inspections(inspector_id);
    CREATE INDEX IF NOT EXISTS idx_inspections_status ON inspections(status);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  `);

  seedDefaults(db);
  return db;
}

function seedDefaults(db) {
  const defaultSettings = {
    room_name: 'Phòng Server Chính (DC-01)',
    room_location: 'Tầng 2 - Khu kỹ thuật',
    temp_min: '18',
    temp_max: '27',
    humidity_min: '40',
    humidity_max: '60'
  };

  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
  );
  for (const [key, value] of Object.entries(defaultSettings)) {
    insertSetting.run(key, value);
  }

  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (employee_code, username, full_name, title, role, password_hash, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `);
    insertUser.run('NV001', 'admin', 'Nguyễn Văn An', 'Quản trị hệ thống', 'admin', hashPassword('admin123'));
    insertUser.run('NV002', 'kythuat1', 'Trần Minh Tuấn', 'Kỹ thuật viên trực ca', 'inspector', hashPassword('123456'));
    insertUser.run('NV003', 'kythuat2', 'Lê Thị Hương', 'Kỹ thuật viên hạ tầng', 'inspector', hashPassword('123456'));
  }
}

function getSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const row of rows) {
    map[row.key] = row.value;
  }
  return {
    room_name: map.room_name || 'Phòng Server Chính',
    room_location: map.room_location || '',
    temp_min: Number(map.temp_min ?? 18),
    temp_max: Number(map.temp_max ?? 27),
    humidity_min: Number(map.humidity_min ?? 40),
    humidity_max: Number(map.humidity_max ?? 60)
  };
}

function updateSettings(db, updates) {
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  for (const [key, value] of Object.entries(updates)) {
    upsert.run(key, String(value));
  }
  return getSettings(db);
}

module.exports = {
  initDatabase,
  getSettings,
  updateSettings
};
