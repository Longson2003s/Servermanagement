const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServerApp } = require('../server');

const FAKE_SIGNATURE =
  'data:image/png;base64,' +
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAIUlEQVR42mNk+M9QzwAEjDAGNzYAAIoaB6E0jR4YAwA2iAIFf8s0dQAAAABJRU5ErkJggg==';

async function apiRequest(baseUrl, path, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers['Cookie'] = cookie;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  const setCookie = res.headers.get('set-cookie');
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, data, setCookie, contentType };
}

function extractCookiePair(setCookieHeader) {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0];
}

describe('Server Room Management API & Web Server', () => {
  let app;
  let baseUrl;
  let inspectorCookie;
  let adminCookie;
  let createdInspectionId;

  before(async () => {
    app = createServerApp({ DB_PATH: ':memory:', PORT: 0 });
    await new Promise((resolve) => {
      app.server.listen(0, '127.0.0.1', () => {
        const { port } = app.server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
  });

  it('serves health check and static index.html', async () => {
    const health = await apiRequest(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    const home = await apiRequest(baseUrl, '/');
    assert.equal(home.status, 200);
    assert.match(home.contentType, /text\/html/);
    assert.match(home.data, /Quản Lý Phòng Server/);
  });

  it('blocks unauthenticated access to protected endpoints', async () => {
    const res = await apiRequest(baseUrl, '/api/inspections');
    assert.equal(res.status, 401);
  });

  it('authenticates inspector and returns profile', async () => {
    const bad = await apiRequest(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'kythuat1', password: 'wrong' }
    });
    assert.equal(bad.status, 401);

    const login = await apiRequest(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'kythuat1', password: '123456' }
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.username, 'kythuat1');
    assert.equal(login.data.user.role, 'inspector');
    inspectorCookie = extractCookiePair(login.setCookie);
    assert.ok(inspectorCookie.startsWith('srm_session='));

    const me = await apiRequest(baseUrl, '/api/auth/me', { cookie: inspectorCookie });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.employee_code, 'NV002');
  });

  it('enforces confirmation, signature, and range validation when recording inspection', async () => {
    const noConfirm = await apiRequest(baseUrl, '/api/inspections', {
      method: 'POST',
      cookie: inspectorCookie,
      body: {
        temperature: 22.5,
        humidity: 50,
        checked_at: '2026-12-15T09:30:00',
        shift: 'Sáng',
        confirmed: false,
        signature_data: FAKE_SIGNATURE
      }
    });
    assert.equal(noConfirm.status, 400);

    const noSig = await apiRequest(baseUrl, '/api/inspections', {
      method: 'POST',
      cookie: inspectorCookie,
      body: {
        temperature: 22.5,
        humidity: 50,
        checked_at: '2026-12-15T09:30:00',
        shift: 'Sáng',
        confirmed: true,
        signature_data: ''
      }
    });
    assert.equal(noSig.status, 400);

    const badHumidity = await apiRequest(baseUrl, '/api/inspections', {
      method: 'POST',
      cookie: inspectorCookie,
      body: {
        temperature: 22.5,
        humidity: 120,
        checked_at: '2026-12-15T09:30:00',
        shift: 'Sáng',
        confirmed: true,
        signature_data: FAKE_SIGNATURE
      }
    });
    assert.equal(badHumidity.status, 400);
  });

  it('records normal and warning inspections with inspector confirmation and integrity hash', async () => {
    const normalRes = await apiRequest(baseUrl, '/api/inspections', {
      method: 'POST',
      cookie: inspectorCookie,
      body: {
        temperature: 21.8,
        humidity: 48.5,
        checked_at: '2026-12-15T08:15:00',
        shift: 'Sáng',
        notes: 'Điều hòa hoạt động bình thường',
        confirmed: true,
        signature_data: FAKE_SIGNATURE
      }
    });
    assert.equal(normalRes.status, 201);
    assert.equal(normalRes.data.inspection.status, 'normal');
    assert.equal(normalRes.data.inspection.inspector_name, 'Trần Minh Tuấn');
    assert.equal(normalRes.data.inspection.checked_at, '2026-12-15 08:15:00');
    assert.equal(normalRes.data.inspection.confirmed, 1);
    assert.ok(normalRes.data.inspection.integrity_hash.length === 16);
    createdInspectionId = normalRes.data.inspection.id;

    const warnRes = await apiRequest(baseUrl, '/api/inspections', {
      method: 'POST',
      cookie: inspectorCookie,
      body: {
        temperature: 29.4,
        humidity: 68.0,
        checked_at: '2026-12-15T14:00:00',
        shift: 'Chiều',
        notes: 'Nhiệt độ cao, đã báo bảo trì máy lạnh',
        confirmed: true,
        signature_data: FAKE_SIGNATURE
      }
    });
    assert.equal(warnRes.status, 201);
    assert.equal(warnRes.data.inspection.status, 'warning');

    const detail = await apiRequest(baseUrl, `/api/inspections/${createdInspectionId}`, {
      cookie: inspectorCookie
    });
    assert.equal(detail.status, 200);
    assert.equal(detail.data.inspection.integrity_valid, true);
    assert.equal(detail.data.inspection.signature_data, FAKE_SIGNATURE);
  });

  it('returns dashboard summary, filtered list, and CSV export', async () => {
    const summary = await apiRequest(baseUrl, '/api/dashboard/summary', { cookie: inspectorCookie });
    assert.equal(summary.status, 200);
    assert.equal(summary.data.total_count, 2);
    assert.equal(summary.data.warning_last_7_days, 1);
    assert.equal(summary.data.latest.temperature, 29.4);

    const filtered = await apiRequest(baseUrl, '/api/inspections?status=warning', {
      cookie: inspectorCookie
    });
    assert.equal(filtered.status, 200);
    assert.equal(filtered.data.items.length, 1);
    assert.equal(filtered.data.items[0].status, 'warning');

    const csvRes = await fetch(`${baseUrl}/api/inspections/export`, {
      headers: { Cookie: inspectorCookie }
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') || '', /text\/csv/);
    const rawBuf = Buffer.from(await csvRes.arrayBuffer());
    assert.deepEqual(Array.from(rawBuf.subarray(0, 3)), [0xef, 0xbb, 0xbf]);
    const csvText = rawBuf.subarray(3).toString('utf8');
    assert.match(csvText, /Trần Minh Tuấn/);
    assert.match(csvText, /21\.8/);
  });

  it('enforces admin-only RBAC for user management, settings, and deletion', async () => {
    const forbiddenUsers = await apiRequest(baseUrl, '/api/users', { cookie: inspectorCookie });
    assert.equal(forbiddenUsers.status, 403);

    const forbiddenDelete = await apiRequest(baseUrl, `/api/inspections/${createdInspectionId}`, {
      method: 'DELETE',
      cookie: inspectorCookie
    });
    assert.equal(forbiddenDelete.status, 403);

    const adminLogin = await apiRequest(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'admin123' }
    });
    assert.equal(adminLogin.status, 200);
    adminCookie = extractCookiePair(adminLogin.setCookie);

    const newUser = await apiRequest(baseUrl, '/api/users', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        employee_code: 'NV009',
        username: 'kythuat9',
        full_name: 'Phạm Quốc Bảo',
        title: 'Kỹ sư vận hành',
        role: 'inspector',
        password: 'password123'
      }
    });
    assert.equal(newUser.status, 201);
    assert.equal(newUser.data.user.employee_code, 'NV009');

    const updateSettings = await apiRequest(baseUrl, '/api/settings', {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        room_name: 'Phòng Server Trụ Sở Chính',
        room_location: 'Tầng 3 - Tòa A',
        temp_min: 19,
        temp_max: 26,
        humidity_min: 42,
        humidity_max: 58
      }
    });
    assert.equal(updateSettings.status, 200);
    assert.equal(updateSettings.data.settings.temp_max, 26);

    const delRes = await apiRequest(baseUrl, `/api/inspections/${createdInspectionId}`, {
      method: 'DELETE',
      cookie: adminCookie
    });
    assert.equal(delRes.status, 200);

    const logoutRes = await apiRequest(baseUrl, '/api/auth/logout', {
      method: 'POST',
      cookie: adminCookie
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await apiRequest(baseUrl, '/api/auth/me', { cookie: adminCookie });
    assert.equal(afterLogout.status, 401);
  });
});
