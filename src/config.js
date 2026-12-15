const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');

module.exports = {
  HOST: process.env.HOST || '0.0.0.0',
  PORT: Number(process.env.PORT || 3000),
  DB_PATH: process.env.DB_PATH || path.join(DATA_DIR, 'server_room.db'),
  DATA_DIR,
  PUBLIC_DIR: path.join(ROOT_DIR, 'public'),
  SESSION_COOKIE_NAME: 'srm_session',
  SESSION_TTL_HOURS: Number(process.env.SESSION_TTL_HOURS || 12),
  MAX_BODY_BYTES: 2 * 1024 * 1024 // 2MB (đủ cho ảnh chữ ký PNG base64)
};
