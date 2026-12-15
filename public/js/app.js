(function () {
  const state = {
    user: null,
    settings: null,
    activeTab: 'record',
    historyPage: 1,
    historyTotalPages: 1,
    currentDetailId: null,
    signaturePad: null
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toDatetimeLocalValue(date = new Date()) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  }

  function formatDisplayDateTime(str) {
    if (!str) return '-';
    const normalized = str.replace('T', ' ');
    const parts = normalized.split(' ');
    if (parts.length < 2) return str;
    const [y, m, d] = parts[0].split('-');
    return `${d}/${m}/${y} ${parts[1]}`;
  }

  function detectDefaultShift(date = new Date()) {
    const h = date.getHours();
    if (h >= 6 && h < 12) return 'Sáng';
    if (h >= 12 && h < 18) return 'Chiều';
    return 'Tối';
  }

  function showToast(message, type = 'info') {
    const container = $('toast-container');
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3600);
  }

  function startClock() {
    const update = () => {
      const now = new Date();
      const dateStr = `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()}`;
      const timeStr = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
      const clockEl = $('live-clock-text');
      if (clockEl) {
        clockEl.textContent = `${dateStr} • ${timeStr}`;
      }
    };
    update();
    setInterval(update, 1000);
  }

  function getInitials(name) {
    const parts = (name || '').trim().split(/\s+/);
    if (parts.length === 0) return 'NV';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function showLoginView() {
    $('login-view').classList.remove('hidden');
    $('app-shell').classList.add('hidden');
    $('login-username').focus();
  }

  function showAppView() {
    $('login-view').classList.add('hidden');
    $('app-shell').classList.remove('hidden');

    renderUserChrome();
    renderSettingsChrome();
    resetInspectionForm();

    if (!state.signaturePad) {
      const canvas = $('signature-canvas');
      state.signaturePad = new window.SignaturePad(canvas, canvas.parentElement);
    } else {
      state.signaturePad.resize();
    }

    switchTab('record');
    loadDashboard();
    loadInspectorFilterOptions();
  }

  function renderUserChrome() {
    const u = state.user;
    if (!u) return;
    $('user-avatar').textContent = getInitials(u.full_name);
    $('user-fullname').textContent = u.full_name;
    const roleLabel = u.role === 'admin' ? 'Quản trị viên' : 'Nhân viên kiểm tra';
    $('user-role-code').textContent = `${u.employee_code} • ${roleLabel}`;

    $('confirm-inspector-name').textContent = u.full_name;
    $('confirm-inspector-code').textContent = u.employee_code;
    $('confirm-inspector-title').textContent = u.title;

    if (u.role === 'admin') {
      $('nav-admin-tab').classList.remove('hidden');
    } else {
      $('nav-admin-tab').classList.add('hidden');
    }
  }

  function renderSettingsChrome() {
    const s = state.settings;
    if (!s) return;
    $('header-room-name').textContent = s.room_name;
    $('header-room-location').textContent = s.room_location || 'Giám sát môi trường phòng máy';
    $('stat-temp-range').textContent = `Ngưỡng chuẩn: ${s.temp_min}°C – ${s.temp_max}°C`;
    $('stat-humidity-range').textContent = `Ngưỡng chuẩn: ${s.humidity_min}% – ${s.humidity_max}% RH`;
    $('hint-temperature').textContent = `Ngưỡng chuẩn: ${s.temp_min}°C – ${s.temp_max}°C`;
    $('hint-humidity').textContent = `Ngưỡng chuẩn: ${s.humidity_min}% – ${s.humidity_max}%`;
    $('print-subtitle').textContent = `${s.room_name}${s.room_location ? ` (${s.room_location})` : ''} • Ngưỡng chuẩn: ${s.temp_min}–${s.temp_max}°C, ${s.humidity_min}–${s.humidity_max}% RH`;
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
    });

    if (tabName === 'record') {
      loadDashboard();
      if (state.signaturePad) {
        requestAnimationFrame(() => state.signaturePad.resize());
      }
    } else if (tabName === 'history') {
      loadHistory(1);
    } else if (tabName === 'admin' && state.user && state.user.role === 'admin') {
      loadAdminData();
    }
  }

  function setDefaultShiftRadio() {
    const shift = detectDefaultShift(new Date());
    const radio = document.querySelector(`input[name="shift"][value="${shift}"]`);
    if (radio) radio.checked = true;
  }

  function resetInspectionForm() {
    $('inp-temperature').value = '';
    $('inp-humidity').value = '';
    $('inp-checked-at').value = toDatetimeLocalValue(new Date());
    $('inp-notes').value = '';
    $('inp-confirmed').checked = false;
    $('inspection-form-error').classList.add('hidden');
    setDefaultShiftRadio();
    if (state.signaturePad) {
      state.signaturePad.clear();
    }
    evaluateLiveInputs();
  }

  function evaluateLiveInputs() {
    const s = state.settings;
    if (!s) return;

    const tRaw = $('inp-temperature').value;
    const hRaw = $('inp-humidity').value;
    const tempHint = $('hint-temperature');
    const humHint = $('hint-humidity');
    const evalBadge = $('live-eval-badge');

    let tempOk = null;
    let humOk = null;

    if (tRaw !== '') {
      const t = Number(tRaw);
      if (Number.isFinite(t)) {
        tempOk = t >= s.temp_min && t <= s.temp_max;
        tempHint.textContent = tempOk
          ? `Đạt ngưỡng chuẩn (${s.temp_min}°C – ${s.temp_max}°C)`
          : `Cảnh báo: vượt ngưỡng chuẩn (${s.temp_min}°C – ${s.temp_max}°C)`;
        tempHint.className = `field-hint ${tempOk ? 'ok' : 'warn'}`;
      }
    } else {
      tempHint.textContent = `Ngưỡng chuẩn: ${s.temp_min}°C – ${s.temp_max}°C`;
      tempHint.className = 'field-hint';
    }

    if (hRaw !== '') {
      const h = Number(hRaw);
      if (Number.isFinite(h)) {
        humOk = h >= s.humidity_min && h <= s.humidity_max;
        humHint.textContent = humOk
          ? `Đạt ngưỡng chuẩn (${s.humidity_min}% – ${s.humidity_max}%)`
          : `Cảnh báo: vượt ngưỡng chuẩn (${s.humidity_min}% – ${s.humidity_max}%)`;
        humHint.className = `field-hint ${humOk ? 'ok' : 'warn'}`;
      }
    } else {
      humHint.textContent = `Ngưỡng chuẩn: ${s.humidity_min}% – ${s.humidity_max}%`;
      humHint.className = 'field-hint';
    }

    if (tempOk === null && humOk === null) {
      evalBadge.textContent = 'Chờ nhập thông số';
      evalBadge.className = 'badge badge-muted';
    } else if (tempOk === false || humOk === false) {
      evalBadge.textContent = 'Cảnh báo vượt ngưỡng';
      evalBadge.className = 'badge badge-danger';
    } else if (tempOk === true && humOk === true) {
      evalBadge.textContent = 'Thông số bình thường';
      evalBadge.className = 'badge badge-success';
    } else {
      evalBadge.textContent = 'Đang nhập thông số...';
      evalBadge.className = 'badge badge-info';
    }
  }

  async function loadDashboard() {
    try {
      const data = await window.ApiClient.get('/api/dashboard/summary');
      state.settings = data.settings;
      renderSettingsChrome();

      const latest = data.latest;
      const s = data.settings;

      if (latest) {
        $('stat-latest-temp').textContent = `${Number(latest.temperature).toFixed(1)}°C`;
        const tOk = latest.temperature >= s.temp_min && latest.temperature <= s.temp_max;
        $('stat-temp-badge').textContent = tOk ? 'Bình thường' : 'Vượt ngưỡng';
        $('stat-temp-badge').className = `badge ${tOk ? 'badge-success' : 'badge-danger'}`;

        $('stat-latest-humidity').textContent = `${Number(latest.humidity).toFixed(1)}%`;
        const hOk = latest.humidity >= s.humidity_min && latest.humidity <= s.humidity_max;
        $('stat-humidity-badge').textContent = hOk ? 'Bình thường' : 'Vượt ngưỡng';
        $('stat-humidity-badge').className = `badge ${hOk ? 'badge-success' : 'badge-danger'}`;

        $('stat-latest-meta').textContent = `Gần nhất: ${formatDisplayDateTime(latest.checked_at)} • ${latest.inspector_name}`;
      } else {
        $('stat-latest-temp').textContent = '--';
        $('stat-temp-badge').textContent = 'Chưa có';
        $('stat-temp-badge').className = 'badge badge-muted';
        $('stat-latest-humidity').textContent = '--';
        $('stat-humidity-badge').textContent = 'Chưa có';
        $('stat-humidity-badge').className = 'badge badge-muted';
        $('stat-latest-meta').textContent = 'Chưa có lượt kiểm tra nào';
      }

      $('stat-today-count').textContent = String(data.today_count);
      $('stat-warning-count').textContent = String(data.warning_last_7_days);
      $('stat-total-count').textContent = `Tổng: ${data.total_count}`;

      renderTrendChart(data.recent_trend || []);
      renderRecentList((data.recent_trend || []).slice().reverse().slice(0, 5));
    } catch (err) {
      if (err.status === 401) {
        showLoginView();
      } else {
        showToast(err.message, 'error');
      }
    }
  }

  function renderTrendChart(points) {
    const container = $('trend-chart-container');
    if (!points || points.length === 0) {
      container.innerHTML = '<div class="trend-empty">Chưa có dữ liệu kiểm tra để vẽ biểu đồ</div>';
      return;
    }

    const width = 460;
    const height = 180;
    const padL = 34;
    const padR = 16;
    const padT = 16;
    const padB = 26;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    const temps = points.map((p) => Number(p.temperature));
    const hums = points.map((p) => Number(p.humidity));
    const maxVal = Math.max(80, ...temps, ...hums);
    const minVal = Math.min(0, ...temps, ...hums);
    const span = Math.max(10, maxVal - minVal);

    const xAt = (i) =>
      points.length === 1 ? padL + innerW / 2 : padL + (i / (points.length - 1)) * innerW;
    const yAt = (v) => padT + innerH - ((v - minVal) / span) * innerH;

    const tempPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.temperature).toFixed(1)}`).join(' ');
    const humPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.humidity).toFixed(1)}`).join(' ');

    const gridTicks = [0, 25, 50, 75, 100].filter((t) => t >= minVal && t <= maxVal);
    const gridLines = gridTicks
      .map((tick) => {
        const y = yAt(tick).toFixed(1);
        return `
          <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3,3" />
          <text x="${padL - 6}" y="${Number(y) + 3}" text-anchor="end" font-size="10" fill="#64748b">${tick}</text>
        `;
      })
      .join('');

    const dots = points
      .map((p, i) => {
        const x = xAt(i).toFixed(1);
        const yt = yAt(p.temperature).toFixed(1);
        const yh = yAt(p.humidity).toFixed(1);
        const label = `${formatDisplayDateTime(p.checked_at)}: ${Number(p.temperature).toFixed(1)}°C / ${Number(p.humidity).toFixed(1)}%`;
        return `
          <circle cx="${x}" cy="${yt}" r="3.5" fill="#ef4444"><title>${escapeHtml(label)}</title></circle>
          <circle cx="${x}" cy="${yh}" r="3.5" fill="#0284c7"><title>${escapeHtml(label)}</title></circle>
        `;
      })
      .join('');

    const firstLabel = points[0].checked_at.slice(5, 16);
    const lastLabel = points[points.length - 1].checked_at.slice(5, 16);

    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="180" role="img" aria-label="Biểu đồ xu hướng nhiệt độ và độ ẩm">
        ${gridLines}
        <path d="${humPath}" fill="none" stroke="#0284c7" stroke-width="2.2" />
        <path d="${tempPath}" fill="none" stroke="#ef4444" stroke-width="2.2" />
        ${dots}
        <text x="${padL}" y="${height - 6}" font-size="10" fill="#64748b">${escapeHtml(firstLabel)}</text>
        <text x="${width - padR}" y="${height - 6}" text-anchor="end" font-size="10" fill="#64748b">${escapeHtml(lastLabel)}</text>
      </svg>
    `;
  }

  function renderRecentList(items) {
    const container = $('recent-list');
    if (!items || items.length === 0) {
      container.innerHTML = '<div class="muted" style="font-size:0.86rem;">Chưa có bản ghi kiểm tra nào.</div>';
      return;
    }

    container.innerHTML = items
      .map(
        (item) => `
          <div class="recent-item" data-inspect-id="${item.id}">
            <div class="recent-item-top">
              <span class="recent-metrics">${Number(item.temperature).toFixed(1)}°C &bull; ${Number(item.humidity).toFixed(1)}% RH</span>
              <span class="badge ${item.status === 'normal' ? 'badge-success' : 'badge-danger'}">
                ${item.status === 'normal' ? 'Bình thường' : 'Cảnh báo'}
              </span>
            </div>
            <div class="recent-meta">
              ${escapeHtml(formatDisplayDateTime(item.checked_at))} &bull; ${escapeHtml(item.inspector_name)}
            </div>
          </div>
        `
      )
      .join('');
  }

  async function loadInspectorFilterOptions() {
    try {
      const data = await window.ApiClient.get('/api/inspectors');
      const select = $('flt-inspector');
      const current = select.value;
      select.innerHTML = '<option value="">Tất cả nhân viên</option>';
      for (const insp of data.inspectors || []) {
        const opt = document.createElement('option');
        opt.value = String(insp.id);
        opt.textContent = `${insp.full_name} (${insp.employee_code})`;
        select.appendChild(opt);
      }
      select.value = current;
    } catch {
      // ignore
    }
  }

  function getHistoryFilterParams(page) {
    const params = new URLSearchParams();
    if ($('flt-from').value) params.set('from', $('flt-from').value);
    if ($('flt-to').value) params.set('to', $('flt-to').value);
    if ($('flt-inspector').value) params.set('inspector_id', $('flt-inspector').value);
    if ($('flt-status').value) params.set('status', $('flt-status').value);
    if ($('flt-shift').value) params.set('shift', $('flt-shift').value);
    if ($('flt-keyword').value.trim()) params.set('q', $('flt-keyword').value.trim());
    if (page) {
      params.set('page', String(page));
      params.set('limit', '15');
    }
    return params;
  }

  async function loadHistory(page = 1) {
    try {
      const params = getHistoryFilterParams(page);
      const data = await window.ApiClient.get(`/api/inspections?${params.toString()}`);
      state.historyPage = data.pagination.page;
      state.historyTotalPages = data.pagination.total_pages;

      const tbody = $('history-tbody');
      if (!data.items || data.items.length === 0) {
        tbody.innerHTML = '<tr><td colspan="10" class="empty-cell">Không tìm thấy bản ghi kiểm tra phù hợp.</td></tr>';
      } else {
        tbody.innerHTML = data.items
          .map(
            (r) => `
              <tr>
                <td><strong>#${r.id}</strong></td>
                <td>${escapeHtml(formatDisplayDateTime(r.checked_at))}</td>
                <td>${escapeHtml(r.shift)}</td>
                <td><strong>${Number(r.temperature).toFixed(1)}°C</strong></td>
                <td><strong>${Number(r.humidity).toFixed(1)}%</strong></td>
                <td>
                  <span class="badge ${r.status === 'normal' ? 'badge-success' : 'badge-danger'}">
                    ${r.status === 'normal' ? 'Bình thường' : 'Cảnh báo'}
                  </span>
                </td>
                <td>
                  <div><strong>${escapeHtml(r.inspector_name)}</strong></div>
                  <div class="muted" style="font-size:0.78rem;">${escapeHtml(r.inspector_code)}</div>
                </td>
                <td>
                  <span class="badge badge-success">Đã ký xác nhận</span>
                  <div class="muted" style="font-size:0.74rem;">${escapeHtml(formatDisplayDateTime(r.confirmed_at))}</div>
                </td>
                <td class="note-cell" title="${escapeHtml(r.notes)}">${escapeHtml(r.notes || '—')}</td>
                <td class="no-print">
                  <button type="button" class="btn btn-outline btn-sm" data-inspect-id="${r.id}">Xem biên bản</button>
                </td>
              </tr>
            `
          )
          .join('');
      }

      $('pagination-info').textContent = `Tổng cộng ${data.pagination.total} lượt kiểm tra`;
      $('pagination-page').textContent = `Trang ${data.pagination.page} / ${data.pagination.total_pages}`;
      $('btn-prev-page').disabled = data.pagination.page <= 1;
      $('btn-next-page').disabled = data.pagination.page >= data.pagination.total_pages;
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function openInspectionDetail(id) {
    try {
      const data = await window.ApiClient.get(`/api/inspections/${id}`);
      const r = data.inspection;
      state.currentDetailId = r.id;

      const statusBadge =
        r.status === 'normal'
          ? '<span class="badge badge-success">Bình thường (Đạt ngưỡng chuẩn)</span>'
          : '<span class="badge badge-danger">Cảnh báo vượt ngưỡng chuẩn</span>';

      const integrityText = r.integrity_valid
        ? 'Trạng thái toàn vẹn: Hợp lệ (dữ liệu chưa bị sửa đổi)'
        : 'Cảnh báo: Mã toàn vẹn không khớp!';

      $('detail-modal-title').textContent = `Biên bản kiểm tra #${r.id}`;
      $('detail-modal-body').innerHTML = `
        <div class="receipt-header">
          <h2>Biên Bản Kiểm Tra Phòng Server</h2>
          <p>${escapeHtml(r.room_name)} &bull; Mã phiếu #${r.id}</p>
        </div>

        <div class="receipt-metrics">
          <div class="receipt-metric-box">
            <div class="label">Nhiệt độ ghi nhận</div>
            <div class="val">${Number(r.temperature).toFixed(1)} °C</div>
          </div>
          <div class="receipt-metric-box">
            <div class="label">Độ ẩm ghi nhận</div>
            <div class="val">${Number(r.humidity).toFixed(1)} % RH</div>
          </div>
        </div>

        <div class="receipt-grid">
          <div class="receipt-field">
            <span class="k">Đánh giá môi trường</span>
            <span class="v">${statusBadge}</span>
          </div>
          <div class="receipt-field">
            <span class="k">Ca kiểm tra</span>
            <span class="v">${escapeHtml(r.shift)}</span>
          </div>
          <div class="receipt-field">
            <span class="k">Thời gian kiểm tra</span>
            <span class="v">${escapeHtml(formatDisplayDateTime(r.checked_at))}</span>
          </div>
          <div class="receipt-field">
            <span class="k">Thời gian xác nhận trên hệ thống</span>
            <span class="v">${escapeHtml(formatDisplayDateTime(r.confirmed_at))}</span>
          </div>
          <div class="receipt-field">
            <span class="k">Người kiểm tra</span>
            <span class="v">${escapeHtml(r.inspector_name)}</span>
          </div>
          <div class="receipt-field">
            <span class="k">Mã nhân viên</span>
            <span class="v">${escapeHtml(r.inspector_code)}</span>
          </div>
        </div>

        <div class="receipt-notes">
          <strong>Ghi chú:</strong> ${escapeHtml(r.notes || 'Không có ghi chú bổ sung.')}
        </div>

        <div class="receipt-sig-box">
          <div class="muted" style="font-size:0.82rem;">Chữ ký xác nhận người kiểm tra</div>
          ${
            r.signature_data
              ? `<img class="receipt-sig-img" src="${r.signature_data}" alt="Chữ ký người kiểm tra" />`
              : '<div class="muted">Không có ảnh chữ ký</div>'
          }
          <strong>${escapeHtml(r.inspector_name)} (${escapeHtml(r.inspector_code)})</strong>
        </div>

        <div class="integrity-strip">
          <span>${escapeHtml(integrityText)}</span>
          <span>Mã SHA-256: <strong>${escapeHtml(r.integrity_hash)}</strong></span>
        </div>
      `;

      const delBtn = $('btn-delete-inspection');
      if (state.user && state.user.role === 'admin') {
        delBtn.classList.remove('hidden');
      } else {
        delBtn.classList.add('hidden');
      }

      $('detail-modal').classList.remove('hidden');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function closeModal(modalId) {
    $(modalId).classList.add('hidden');
  }

  async function loadAdminData() {
    try {
      const [settingsData, usersData] = await Promise.all([
        window.ApiClient.get('/api/settings'),
        window.ApiClient.get('/api/users')
      ]);

      const s = settingsData.settings;
      state.settings = s;
      renderSettingsChrome();

      $('set-room-name').value = s.room_name;
      $('set-room-location').value = s.room_location || '';
      $('set-temp-min').value = s.temp_min;
      $('set-temp-max').value = s.temp_max;
      $('set-hum-min').value = s.humidity_min;
      $('set-hum-max').value = s.humidity_max;

      const tbody = $('users-tbody');
      tbody.innerHTML = (usersData.users || [])
        .map((u) => {
          const isSelf = state.user && u.id === state.user.id;
          return `
            <tr>
              <td><strong>${escapeHtml(u.employee_code)}</strong></td>
              <td>${escapeHtml(u.full_name)}</td>
              <td><code>${escapeHtml(u.username)}</code></td>
              <td>${escapeHtml(u.title)}</td>
              <td>
                <span class="badge ${u.role === 'admin' ? 'badge-info' : 'badge-muted'}">
                  ${u.role === 'admin' ? 'Quản trị viên' : 'Nhân viên'}
                </span>
              </td>
              <td>
                <span class="badge ${u.is_active ? 'badge-success' : 'badge-danger'}">
                  ${u.is_active ? 'Đang hoạt động' : 'Đã khóa'}
                </span>
              </td>
              <td>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="btn btn-outline btn-sm" data-reset-pw="${u.id}" data-user-label="${escapeHtml(u.full_name)}">Đặt lại MK</button>
                  ${
                    isSelf
                      ? ''
                      : `<button type="button" class="btn ${u.is_active ? 'btn-outline' : 'btn-primary'} btn-sm" data-toggle-active="${u.id}" data-next-active="${u.is_active ? '0' : '1'}">${u.is_active ? 'Khóa' : 'Mở khóa'}</button>`
                  }
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function bindEvents() {
    // Login form
    $('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('login-error');
      errBox.classList.add('hidden');
      const submitBtn = $('login-submit');
      submitBtn.disabled = true;

      try {
        const data = await window.ApiClient.post('/api/auth/login', {
          username: $('login-username').value.trim(),
          password: $('login-password').value
        });
        state.user = data.user;
        state.settings = data.settings;
        $('login-password').value = '';
        showToast(`Xin chào, ${data.user.full_name}!`, 'success');
        showAppView();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      } finally {
        submitBtn.disabled = false;
      }
    });

    // Logout
    $('btn-logout').addEventListener('click', async () => {
      try {
        await window.ApiClient.post('/api/auth/logout');
      } catch {
        // ignore
      }
      state.user = null;
      showToast('Đã đăng xuất khỏi hệ thống.', 'info');
      showLoginView();
    });

    // Navigation tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    $('btn-goto-history').addEventListener('click', () => switchTab('history'));

    // Inspection form helpers
    $('inp-temperature').addEventListener('input', evaluateLiveInputs);
    $('inp-humidity').addEventListener('input', evaluateLiveInputs);

    $('btn-set-now').addEventListener('click', () => {
      $('inp-checked-at').value = toDatetimeLocalValue(new Date());
      setDefaultShiftRadio();
    });

    $('btn-clear-sig').addEventListener('click', () => {
      if (state.signaturePad) state.signaturePad.clear();
    });

    $('btn-reset-form').addEventListener('click', (e) => {
      e.preventDefault();
      resetInspectionForm();
    });

    // Submit inspection
    $('inspection-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('inspection-form-error');
      errBox.classList.add('hidden');

      if (!state.signaturePad || state.signaturePad.isEmpty()) {
        errBox.textContent = 'Vui lòng ký tên vào ô chữ ký xác nhận trước khi lưu.';
        errBox.classList.remove('hidden');
        return;
      }

      if (!$('inp-confirmed').checked) {
        errBox.textContent = 'Vui lòng tích vào ô xác nhận người kiểm tra.';
        errBox.classList.remove('hidden');
        return;
      }

      const shiftInput = document.querySelector('input[name="shift"]:checked');
      const submitBtn = $('btn-submit-inspection');
      submitBtn.disabled = true;

      try {
        const payload = {
          temperature: Number($('inp-temperature').value),
          humidity: Number($('inp-humidity').value),
          checked_at: $('inp-checked-at').value,
          shift: shiftInput ? shiftInput.value : 'Sáng',
          notes: $('inp-notes').value.trim(),
          confirmed: true,
          signature_data: state.signaturePad.toDataURL()
        };

        const data = await window.ApiClient.post('/api/inspections', payload);
        showToast(`Đã lưu & xác nhận phiếu kiểm tra #${data.inspection.id}!`, 'success');
        resetInspectionForm();
        await loadDashboard();
        openInspectionDetail(data.inspection.id);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      } finally {
        submitBtn.disabled = false;
      }
    });

    // Click recent item or history button -> detail modal
    document.addEventListener('click', (e) => {
      const target = e.target.closest('[data-inspect-id]');
      if (target) {
        openInspectionDetail(Number(target.dataset.inspectId));
        return;
      }

      const closeTarget = e.target.closest('[data-close-modal]');
      if (closeTarget) {
        closeModal(closeTarget.dataset.closeModal);
        return;
      }

      const resetBtn = e.target.closest('[data-reset-pw]');
      if (resetBtn) {
        const uid = Number(resetBtn.dataset.resetPw);
        const label = resetBtn.dataset.userLabel;
        const newPw = window.prompt(`Nhập mật khẩu mới cho ${label} (tối thiểu 6 ký tự):`);
        if (newPw === null) return;
        if (newPw.length < 6) {
          showToast('Mật khẩu mới phải có ít nhất 6 ký tự.', 'error');
          return;
        }
        window.ApiClient.put(`/api/users/${uid}`, { password: newPw })
          .then(() => showToast(`Đã đặt lại mật khẩu cho ${label}.`, 'success'))
          .catch((err) => showToast(err.message, 'error'));
        return;
      }

      const toggleBtn = e.target.closest('[data-toggle-active]');
      if (toggleBtn) {
        const uid = Number(toggleBtn.dataset.toggleActive);
        const nextActive = toggleBtn.dataset.nextActive === '1';
        window.ApiClient.put(`/api/users/${uid}`, { is_active: nextActive })
          .then(() => {
            showToast(nextActive ? 'Đã mở khóa tài khoản.' : 'Đã khóa tài khoản.', 'success');
            loadAdminData();
          })
          .catch((err) => showToast(err.message, 'error'));
      }
    });

    // History filters & pagination
    $('filter-form').addEventListener('submit', (e) => {
      e.preventDefault();
      loadHistory(1);
    });

    $('btn-clear-filter').addEventListener('click', () => {
      $('flt-from').value = '';
      $('flt-to').value = '';
      $('flt-inspector').value = '';
      $('flt-status').value = '';
      $('flt-shift').value = '';
      $('flt-keyword').value = '';
      loadHistory(1);
    });

    $('btn-prev-page').addEventListener('click', () => {
      if (state.historyPage > 1) loadHistory(state.historyPage - 1);
    });

    $('btn-next-page').addEventListener('click', () => {
      if (state.historyPage < state.historyTotalPages) loadHistory(state.historyPage + 1);
    });

    $('btn-export-csv').addEventListener('click', () => {
      const params = getHistoryFilterParams();
      window.location.href = `/api/inspections/export?${params.toString()}`;
    });

    $('btn-print-log').addEventListener('click', () => {
      document.body.classList.remove('printing-detail');
      window.print();
    });

    $('btn-print-detail').addEventListener('click', () => {
      document.body.classList.add('printing-detail');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-detail'), 500);
    });

    $('btn-delete-inspection').addEventListener('click', async () => {
      if (!state.currentDetailId) return;
      if (!window.confirm(`Bạn có chắc chắn muốn xóa phiếu kiểm tra #${state.currentDetailId}?`)) {
        return;
      }
      try {
        await window.ApiClient.del(`/api/inspections/${state.currentDetailId}`);
        closeModal('detail-modal');
        showToast('Đã xóa bản ghi kiểm tra.', 'info');
        loadDashboard();
        if (state.activeTab === 'history') loadHistory(state.historyPage);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Password modal
    $('btn-open-password').addEventListener('click', () => {
      $('change-password-form').reset();
      $('password-modal').classList.remove('hidden');
    });

    $('change-password-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const cur = $('pw-current').value;
      const next = $('pw-new').value;
      const conf = $('pw-confirm').value;
      if (next !== conf) {
        showToast('Xác nhận mật khẩu mới không khớp.', 'error');
        return;
      }
      try {
        await window.ApiClient.post('/api/auth/change-password', {
          current_password: cur,
          new_password: next
        });
        closeModal('password-modal');
        showToast('Đổi mật khẩu thành công!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Admin: Save settings
    $('settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const data = await window.ApiClient.put('/api/settings', {
          room_name: $('set-room-name').value.trim(),
          room_location: $('set-room-location').value.trim(),
          temp_min: Number($('set-temp-min').value),
          temp_max: Number($('set-temp-max').value),
          humidity_min: Number($('set-hum-min').value),
          humidity_max: Number($('set-hum-max').value)
        });
        state.settings = data.settings;
        renderSettingsChrome();
        evaluateLiveInputs();
        showToast('Đã lưu cấu hình phòng server.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Admin: Create user
    $('create-user-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.ApiClient.post('/api/users', {
          employee_code: $('new-emp-code').value.trim(),
          username: $('new-username').value.trim(),
          full_name: $('new-fullname').value.trim(),
          title: $('new-title').value.trim(),
          role: $('new-role').value,
          password: $('new-password').value
        });
        $('create-user-form').reset();
        $('new-title').value = 'Kỹ thuật viên trực ca';
        showToast('Đã tạo tài khoản nhân viên mới.', 'success');
        loadAdminData();
        loadInspectorFilterOptions();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  async function bootstrap() {
    startClock();
    bindEvents();

    try {
      const data = await window.ApiClient.get('/api/auth/me');
      state.user = data.user;
      state.settings = data.settings;
      showAppView();
    } catch {
      showLoginView();
    }
  }

  bootstrap();
})();
