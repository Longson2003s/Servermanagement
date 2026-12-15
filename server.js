const http = require('node:http');
const os = require('node:os');
const defaultConfig = require('./src/config');
const { initDatabase } = require('./src/db');
const { createApiRouter } = require('./src/router');
const { serveStatic } = require('./src/static');

function createServerApp(overrides = {}) {
  const config = { ...defaultConfig, ...overrides };
  const db = initDatabase(config.DB_PATH);
  const handleApi = createApiRouter(db, config);

  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');

    if (req.url && req.url.startsWith('/api/')) {
      handleApi(req, res);
      return;
    }

    serveStatic(req, res, config.PUBLIC_DIR);
  });

  return { server, db, config };
}

function getLocalNetworkUrls(port) {
  const interfaces = os.networkInterfaces();
  const urls = [`http://localhost:${port}`];
  for (const list of Object.values(interfaces)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

if (require.main === module) {
  const { server, db, config } = createServerApp();

  server.listen(config.PORT, config.HOST, () => {
    console.log('=======================================================');
    console.log('  PHẦN MỀM QUẢN LÝ PHÒNG SERVER ĐÃ KHỞI CHẠY');
    console.log('=======================================================');
    console.log('  Truy cập trên máy này / mạng nội bộ (LAN):');
    for (const url of getLocalNetworkUrls(config.PORT)) {
      console.log(`   - ${url}`);
    }
    console.log(`  Cơ sở dữ liệu SQLite: ${config.DB_PATH}`);
    console.log('  Tài khoản mặc định: admin / admin123 | kythuat1 / 123456');
    console.log('=======================================================');
  });

  const shutdown = () => {
    server.close(() => {
      try {
        db.close();
      } catch {
        // ignore
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createServerApp };
