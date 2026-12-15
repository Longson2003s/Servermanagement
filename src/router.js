const {
  hashPassword,
  verifyPassword,
  generateSessionToken,
  hashToken,
  computeIntegrityHash,
  parseCookies
} = require('./auth');
const { getSettings, updateSettings } = require('./db');

const VALID_SHIFTS = ['Sáng', 'Chiều', 'Tối', 'Đột xuất'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatLocalDateTime(date = new Date()) {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

function normalizeCheckedAt(input) {
  if (!input || typeof input !== 'string') {
    return formatLocalDateTime(new Date());
  }
  const trimmed = input.trim().replace('T', ' ');
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})(?::(\d{2}))?$/);
  if (!match) {
    return null;
  }
  const [, datePart, timePart, secPart] = match;
  const candidate = `${datePart} ${timePart}:${secPart || '00'}`;
  const parsed = new Date(`${datePart}T${timePart}:${secPart || '00'}`);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return candidate;
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Dữ liệu gửi lên quá lớn'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Định dạng JSON không hợp lệ'), { statusCode: 400 }));
      }
    });

    req.on('error', (err) => reject(err));
  });
}

function csvEscape(value) {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    employee_code: user.employee_code,
    username: user.username,
    full_name: user.full_name,
    title: user.title,
    role: user.role,
    is_active: Boolean(user.is_active),
    created_at: user.created_at
  };
}

function createApiRouter(db, config) {
  function purgeExpiredSessions() {
    const now = formatLocalDateTime(new Date());
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  }

  function getAuthenticatedUser(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[config.SESSION_COOKIE_NAME];
    if (!token) return null;

    const tokenHash = hashToken(token);
    const now = formatLocalDateTime(new Date());

    const row = db
      .prepare(`
        SELECT u.*, s.id AS session_id, s.expires_at
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1
      `)
      .get(tokenHash, now);

    return row || null;
  }

  function setSessionCookie(token, maxAgeSeconds) {
    const parts = [
      `${config.SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${maxAgeSeconds}`
    ];
    return parts.join('; ');
  }

  function clearSessionCookie() {
    return `${config.SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  }

  function buildInspectionFilterQuery(searchParams) {
    const conditions = [];
    const params = [];

    const fromDate = searchParams.get('from');
    const toDate = searchParams.get('to');
    const inspectorId = searchParams.get('inspector_id');
    const status = searchParams.get('status');
    const shift = searchParams.get('shift');
    const keyword = searchParams.get('q');

    if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
      conditions.push('checked_at >= ?');
      params.push(`${fromDate} 00:00:00`);
    }
    if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      conditions.push('checked_at <= ?');
      params.push(`${toDate} 23:59:59`);
    }
    if (inspectorId && /^\d+$/.test(inspectorId)) {
      conditions.push('inspector_id = ?');
      params.push(Number(inspectorId));
    }
    if (status === 'normal' || status === 'warning') {
      conditions.push('status = ?');
      params.push(status);
    }
    if (shift && VALID_SHIFTS.includes(shift)) {
      conditions.push('shift = ?');
      params.push(shift);
    }
    if (keyword && keyword.trim()) {
      const like = `%${keyword.trim()}%`;
      conditions.push('(notes LIKE ? OR inspector_name LIKE ? OR inspector_code LIKE ? OR room_name LIKE ? OR integrity_hash LIKE ?)');
      params.push(like, like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    return { whereClause, params };
  }

  return async function handleApi(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const method = req.method.toUpperCase();

    try {
      // Health check
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { status: 'ok', server_time: formatLocalDateTime(new Date()) });
      }

      // Auth: Login
      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req, config.MAX_BODY_BYTES);
        const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';

        if (!username || !password) {
          return sendJson(res, 400, { error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
        }

        const user = db.prepare('SELECT * FROM users WHERE LOWER(username) = ?').get(username);
        if (!user || !verifyPassword(password, user.password_hash)) {
          return sendJson(res, 401, { error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
        }
        if (!user.is_active) {
          return sendJson(res, 403, { error: 'Tài khoản này đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.' });
        }

        purgeExpiredSessions();
        const token = generateSessionToken();
        const tokenHash = hashToken(token);
        const ttlMs = config.SESSION_TTL_HOURS * 60 * 60 * 1000;
        const expiresAt = formatLocalDateTime(new Date(Date.now() + ttlMs));

        db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
          tokenHash,
          user.id,
          expiresAt
        );

        return sendJson(
          res,
          200,
          { user: sanitizeUser(user), settings: getSettings(db) },
          { 'Set-Cookie': setSessionCookie(token, Math.floor(ttlMs / 1000)) }
        );
      }

      // Auth: Logout
      if (method === 'POST' && pathname === '/api/auth/logout') {
        const cookies = parseCookies(req.headers.cookie);
        const token = cookies[config.SESSION_COOKIE_NAME];
        if (token) {
          db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
        }
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
      }

      // Auth: Me
      if (method === 'GET' && pathname === '/api/auth/me') {
        const user = getAuthenticatedUser(req);
        if (!user) {
          return sendJson(res, 401, { error: 'Chưa đăng nhập.' });
        }
        return sendJson(res, 200, {
          user: sanitizeUser(user),
          settings: getSettings(db),
          server_time: formatLocalDateTime(new Date())
        });
      }

      // Require authenticated user for all routes below
      const currentUser = getAuthenticatedUser(req);
      if (!currentUser) {
        return sendJson(res, 401, { error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
      }

      // Auth: Change own password
      if (method === 'POST' && pathname === '/api/auth/change-password') {
        const body = await readJsonBody(req, config.MAX_BODY_BYTES);
        const currentPassword = typeof body.current_password === 'string' ? body.current_password : '';
        const newPassword = typeof body.new_password === 'string' ? body.new_password : '';

        if (!verifyPassword(currentPassword, currentUser.password_hash)) {
          return sendJson(res, 400, { error: 'Mật khẩu hiện tại không đúng.' });
        }
        if (newPassword.length < 6) {
          return sendJson(res, 400, { error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
        }

        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
          hashPassword(newPassword),
          currentUser.id
        );
        return sendJson(res, 200, { ok: true, message: 'Đổi mật khẩu thành công.' });
      }

      // Summary / Dashboard stats
      if (method === 'GET' && pathname === '/api/dashboard/summary') {
        const todayPrefix = formatLocalDateTime(new Date()).slice(0, 10);
        const sevenDaysAgo = formatLocalDateTime(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));

        const latest = db
          .prepare(`
            SELECT id, room_name, temperature, humidity, status, shift, checked_at,
                   notes, inspector_id, inspector_code, inspector_name, confirmed,
                   confirmed_at, integrity_hash, created_at
            FROM inspections
            ORDER BY checked_at DESC, id DESC
            LIMIT 1
          `)
          .get();

        const todayCount = db
          .prepare('SELECT COUNT(*) AS count FROM inspections WHERE checked_at >= ?')
          .get(`${todayPrefix} 00:00:00`).count;

        const warningLast7Days = db
          .prepare("SELECT COUNT(*) AS count FROM inspections WHERE status = 'warning' AND checked_at >= ?")
          .get(sevenDaysAgo).count;

        const totalCount = db
          .prepare('SELECT COUNT(*) AS count FROM inspections')
          .get().count;

        const recentTrend = db
          .prepare(`
            SELECT id, temperature, humidity, status, checked_at, inspector_name
            FROM inspections
            ORDER BY checked_at DESC, id DESC
            LIMIT 14
          `)
          .all()
          .reverse();

        return sendJson(res, 200, {
          latest: latest || null,
          today_count: todayCount,
          warning_last_7_days: warningLast7Days,
          total_count: totalCount,
          recent_trend: recentTrend,
          settings: getSettings(db),
          server_time: formatLocalDateTime(new Date())
        });
      }

      // Inspectors list for filters
      if (method === 'GET' && pathname === '/api/inspectors') {
        const inspectors = db
          .prepare('SELECT id, employee_code, full_name, title, is_active FROM users ORDER BY full_name ASC')
          .all();
        return sendJson(res, 200, { inspectors });
      }

      // Inspections: Export CSV
      if (method === 'GET' && pathname === '/api/inspections/export') {
        const { whereClause, params } = buildInspectionFilterQuery(url.searchParams);
        const rows = db
          .prepare(`
            SELECT id, room_name, checked_at, shift, temperature, humidity, status,
                   inspector_code, inspector_name, confirmed_at, notes, integrity_hash, created_at
            FROM inspections
            ${whereClause}
            ORDER BY checked_at DESC, id DESC
            LIMIT 5000
          `)
          .all(...params);

        const header = [
          'Mã phiếu',
          'Phòng server',
          'Thời gian kiểm tra',
          'Ca trực',
          'Nhiệt độ (°C)',
          'Độ ẩm (%RH)',
          'Đánh giá',
          'Mã NV',
          'Người kiểm tra',
          'Thời gian xác nhận',
          'Ghi chú',
          'Mã xác thực'
        ];

        const lines = [header.map(csvEscape).join(',')];
        for (const r of rows) {
          lines.push(
            [
              `#${r.id}`,
              r.room_name,
              r.checked_at,
              r.shift,
              Number(r.temperature).toFixed(1),
              Number(r.humidity).toFixed(1),
              r.status === 'normal' ? 'Bình thường' : 'Cảnh báo vượt ngưỡng',
              r.inspector_code,
              r.inspector_name,
              r.confirmed_at,
              r.notes,
              r.integrity_hash
            ]
              .map(csvEscape)
              .join(',')
          );
        }

        const filename = `nhat-ky-phong-server-${formatLocalDateTime(new Date()).slice(0, 10)}.csv`;
        const csvContent = '\uFEFF' + lines.join('\r\n');
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store'
        });
        return res.end(csvContent);
      }

      // Inspections: List
      if (method === 'GET' && pathname === '/api/inspections') {
        const { whereClause, params } = buildInspectionFilterQuery(url.searchParams);
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const limit = Math.min(100, Math.max(5, Number(url.searchParams.get('limit') || 20)));
        const offset = (page - 1) * limit;

        const total = db
          .prepare(`SELECT COUNT(*) AS count FROM inspections ${whereClause}`)
          .get(...params).count;

        const items = db
          .prepare(`
            SELECT id, room_name, temperature, humidity, status, shift, checked_at,
                   notes, inspector_id, inspector_code, inspector_name, confirmed,
                   confirmed_at, integrity_hash, created_at,
                   CASE WHEN length(signature_data) > 0 THEN 1 ELSE 0 END AS has_signature
            FROM inspections
            ${whereClause}
            ORDER BY checked_at DESC, id DESC
            LIMIT ? OFFSET ?
          `)
          .all(...params, limit, offset);

        return sendJson(res, 200, {
          items,
          pagination: {
            page,
            limit,
            total,
            total_pages: Math.max(1, Math.ceil(total / limit))
          }
        });
      }

      // Inspections: Create (Record temperature, humidity, inspection time, inspector confirmation + signature)
      if (method === 'POST' && pathname === '/api/inspections') {
        const body = await readJsonBody(req, config.MAX_BODY_BYTES);
        const settings = getSettings(db);

        const temperature = Number(body.temperature);
        const humidity = Number(body.humidity);

        if (!Number.isFinite(temperature) || temperature < -20 || temperature > 80) {
          return sendJson(res, 400, { error: 'Nhiệt độ không hợp lệ (phải nằm trong khoảng -20°C đến 80°C).' });
        }
        if (!Number.isFinite(humidity) || humidity < 0 || humidity > 100) {
          return sendJson(res, 400, { error: 'Độ ẩm không hợp lệ (phải nằm trong khoảng 0% đến 100%).' });
        }

        const checkedAt = normalizeCheckedAt(body.checked_at);
        if (!checkedAt) {
          return sendJson(res, 400, { error: 'Thời gian kiểm tra không đúng định dạng.' });
        }

        const shift = VALID_SHIFTS.includes(body.shift) ? body.shift : 'Sáng';
        const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : '';

        if (body.confirmed !== true) {
          return sendJson(res, 400, { error: 'Người kiểm tra cần tích xác nhận trước khi lưu nhật ký.' });
        }

        const signatureData = typeof body.signature_data === 'string' ? body.signature_data.trim() : '';
        if (!signatureData.startsWith('data:image/png;base64,') || signatureData.length < 100) {
          return sendJson(res, 400, { error: 'Vui lòng ký tên xác nhận vào ô chữ ký trước khi lưu.' });
        }
        if (signatureData.length > 1500000) {
          return sendJson(res, 400, { error: 'Dữ liệu chữ ký vượt quá kích thước cho phép.' });
        }

        const roomName =
          typeof body.room_name === 'string' && body.room_name.trim()
            ? body.room_name.trim().slice(0, 120)
            : settings.room_name;

        const isNormal =
          temperature >= settings.temp_min &&
          temperature <= settings.temp_max &&
          humidity >= settings.humidity_min &&
          humidity <= settings.humidity_max;
        const status = isNormal ? 'normal' : 'warning';

        const confirmedAt = formatLocalDateTime(new Date());
        const integrityHash = computeIntegrityHash({
          room_name: roomName,
          temperature,
          humidity,
          checked_at: checkedAt,
          inspector_id: currentUser.id,
          inspector_name: currentUser.full_name,
          confirmed_at: confirmedAt
        });

        const result = db
          .prepare(`
            INSERT INTO inspections (
              room_name, temperature, humidity, status, shift, checked_at, notes,
              inspector_id, inspector_code, inspector_name, confirmed, confirmed_at,
              signature_data, integrity_hash, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
          `)
          .run(
            roomName,
            Math.round(temperature * 100) / 100,
            Math.round(humidity * 100) / 100,
            status,
            shift,
            checkedAt,
            notes,
            currentUser.id,
            currentUser.employee_code,
            currentUser.full_name,
            confirmedAt,
            signatureData,
            integrityHash,
            confirmedAt
          );

        const created = db
          .prepare('SELECT * FROM inspections WHERE id = ?')
          .get(result.lastInsertRowid);

        return sendJson(res, 201, { inspection: created });
      }

      // Inspections: Get single record (including signature image)
      const detailMatch = pathname.match(/^\/api\/inspections\/(\d+)$/);
      if (detailMatch && method === 'GET') {
        const id = Number(detailMatch[1]);
        const record = db.prepare('SELECT * FROM inspections WHERE id = ?').get(id);
        if (!record) {
          return sendJson(res, 404, { error: 'Không tìm thấy bản ghi kiểm tra.' });
        }
        const expectedHash = computeIntegrityHash(record);
        return sendJson(res, 200, {
          inspection: {
            ...record,
            integrity_valid: expectedHash === record.integrity_hash
          }
        });
      }

      // Inspections: Delete (Admin only)
      if (detailMatch && method === 'DELETE') {
        if (currentUser.role !== 'admin') {
          return sendJson(res, 403, { error: 'Chỉ quản trị viên mới có quyền xóa bản ghi nhật ký.' });
        }
        const id = Number(detailMatch[1]);
        const info = db.prepare('DELETE FROM inspections WHERE id = ?').run(id);
        if (info.changes === 0) {
          return sendJson(res, 404, { error: 'Không tìm thấy bản ghi kiểm tra.' });
        }
        return sendJson(res, 200, { ok: true });
      }

      // Settings: Get
      if (method === 'GET' && pathname === '/api/settings') {
        return sendJson(res, 200, { settings: getSettings(db) });
      }

      // Settings: Update (Admin only)
      if (method === 'PUT' && pathname === '/api/settings') {
        if (currentUser.role !== 'admin') {
          return sendJson(res, 403, { error: 'Chỉ quản trị viên mới có quyền thay đổi cài đặt.' });
        }
        const body = await readJsonBody(req, config.MAX_BODY_BYTES);
        const tempMin = Number(body.temp_min);
        const tempMax = Number(body.temp_max);
        const humMin = Number(body.humidity_min);
        const humMax = Number(body.humidity_max);
        const roomName = typeof body.room_name === 'string' ? body.room_name.trim() : '';
        const roomLocation = typeof body.room_location === 'string' ? body.room_location.trim() : '';

        if (!roomName) {
          return sendJson(res, 400, { error: 'Tên phòng server không được để trống.' });
        }
        if (!Number.isFinite(tempMin) || !Number.isFinite(tempMax) || tempMin >= tempMax) {
          return sendJson(res, 400, { error: 'Ngưỡng nhiệt độ không hợp lệ (tối thiểu phải nhỏ hơn tối đa).' });
        }
        if (!Number.isFinite(humMin) || !Number.isFinite(humMax) || humMin < 0 || humMax > 100 || humMin >= humMax) {
          return sendJson(res, 400, { error: 'Ngưỡng độ ẩm không hợp lệ (0–100%, tối thiểu phải nhỏ hơn tối đa).' });
        }

        const updated = updateSettings(db, {
          room_name: roomName.slice(0, 120),
          room_location: roomLocation.slice(0, 200),
          temp_min: tempMin,
          temp_max: tempMax,
          humidity_min: humMin,
          humidity_max: humMax
        });
        return sendJson(res, 200, { settings: updated });
      }

      // Users: List (Admin only)
      if (method === 'GET' && pathname === '/api/users') {
        if (currentUser.role !== 'admin') {
          return sendJson(res, 403, { error: 'Chỉ quản trị viên mới có quyền xem danh sách tài khoản.' });
        }
        const users = db.prepare('SELECT * FROM users ORDER BY id ASC').all().map(sanitizeUser);
        return sendJson(res, 200, { users });
      }

      // Users: Create (Admin only)
      if (method === 'POST' && pathname === '/api/users') {
        if (currentUser.role !== 'admin') {
          return sendJson(res, 403, { error: 'Chỉ quản trị viên mới có quyền tạo tài khoản.' });
        }
        const body = await readJsonBody(req, config.MAX_BODY_BYTES);
        const employeeCode = typeof body.employee_code === 'string' ? body.employee_code.trim().toUpperCase() : '';
        const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
        const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
        const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Kỹ thuật viên hệ thống';
        const role = body.role === 'admin' ? 'admin' : 'inspector';
        const password = typeof body.password === 'string' ? body.password : '';

        if (!employeeCode || !username || !fullName) {
          return sendJson(res, 400, { error: 'Vui lòng nhập đầy đủ mã nhân viên, tên đăng nhập và họ tên.' });
        }
        if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
          return sendJson(res, 400, { error: 'Tên đăng nhập chỉ gồm chữ thường, số, dấu chấm/gạch ngang (3–32 ký tự).' });
        }
        if (password.length < 6) {
          return sendJson(res, 400, { error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
        }

        try {
          const result = db
            .prepare(`
              INSERT INTO users (employee_code, username, full_name, title, role, password_hash, is_active)
              VALUES (?, ?, ?, ?, ?, ?, 1)
            `)
            .run(employeeCode, username, fullName, title, role, hashPassword(password));
          const created = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
          return sendJson(res, 201, { user: sanitizeUser(created) });
        } catch (err) {
          if (String(err.message).includes('UNIQUE')) {
            return sendJson(res, 409, { error: 'Mã nhân viên hoặc tên đăng nhập đã tồn tại.' });
          }
          throw err;
        }
      }

      // Users: Update / Toggle active / Reset password (Admin only)
      const userMatch = pathname.match(/^\/api\/users\/(\d+)$/);
      if (userMatch && method === 'PUT') {
        if (currentUser.role !== 'admin') {
          return sendJson(res, 403, { error: 'Chỉ quản trị viên mới có quyền cập nhật tài khoản.' });
        }
        const targetId = Number(userMatch[1]);
        const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
        if (!target) {
          return sendJson(res, 404, { error: 'Không tìm thấy nhân viên.' });
        }

        const body = await readJsonBody(req, config.MAX_BODY_BYTES);
        const fullName = typeof body.full_name === 'string' && body.full_name.trim() ? body.full_name.trim() : target.full_name;
        const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : target.title;
        const role = body.role === 'admin' || body.role === 'inspector' ? body.role : target.role;
        const isActive = typeof body.is_active === 'boolean' ? (body.is_active ? 1 : 0) : target.is_active;

        if (targetId === currentUser.id && (!isActive || role !== 'admin')) {
          return sendJson(res, 400, { error: 'Không thể tự khóa hoặc hạ quyền quản trị của chính mình.' });
        }

        let passwordHash = target.password_hash;
        if (typeof body.password === 'string' && body.password.length > 0) {
          if (body.password.length < 6) {
            return sendJson(res, 400, { error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
          }
          passwordHash = hashPassword(body.password);
        }

        db.prepare(`
          UPDATE users
          SET full_name = ?, title = ?, role = ?, is_active = ?, password_hash = ?
          WHERE id = ?
        `).run(fullName, title, role, isActive, passwordHash, targetId);

        if (!isActive) {
          db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
        }

        const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
        return sendJson(res, 200, { user: sanitizeUser(updated) });
      }

      return sendJson(res, 404, { error: 'API endpoint không tồn tại.' });
    } catch (err) {
      const statusCode = err.statusCode || 500;
      if (statusCode >= 500) {
        console.error('[API Error]', err);
      }
      return sendJson(res, statusCode, {
        error: statusCode >= 500 ? 'Lỗi hệ thống nội bộ.' : err.message
      });
    }
  };
}

module.exports = {
  createApiRouter,
  formatLocalDateTime,
  normalizeCheckedAt
};
