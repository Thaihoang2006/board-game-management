/* BoardRent Cloud Frontend — Clean Minimal List + Detail Popup + Left Taskbar */

const state = {
  token: localStorage.getItem('boardrent_token') || null,
  user: JSON.parse(localStorage.getItem('boardrent_user') || 'null'),
  activeNav: 'games',
  gameFilterStatus: 'all',
  gameSearch: '',
  rentalFilterStatus: 'all',
  rentalSearch: '',
  games: [],
  rentals: [],
  sidebarCollapsed: localStorage.getItem('boardrent_sidebar_collapsed') === 'true',
};

const NAV_TITLES = {
  games: 'Kho Board Game',
  rentals: 'Phiếu Cho Thuê',
  overview: 'Tổng Quan',
  monitoring: 'Giám Sát Hệ Thống',
};

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML;
}

function formatMoney(vnd) {
  return `${Number(vnd || 0).toLocaleString('vi-VN')}đ`;
}

function getInitials(name) {
  const parts = String(name || 'BR').trim().split(/\s+/);
  return parts.length >= 2
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : parts[0].slice(0, 2).toUpperCase();
}

function showToast(msg, type = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

async function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/')) {
      logout(false);
    }
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function saveSession(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem('boardrent_token', token);
  localStorage.setItem('boardrent_user', JSON.stringify(user));
}

function logout(notify = true) {
  state.token = null;
  state.user = null;
  localStorage.removeItem('boardrent_token');
  localStorage.removeItem('boardrent_user');
  if (notify) showToast('Đã đăng xuất', 'info');
  renderAuthOrDashboard();
}

/* ---------------- Health & Monitoring ---------------- */
async function refreshHealthPill() {
  const dots = [document.getElementById('health-dot'), document.getElementById('auth-health-dot')];
  const labels = [document.getElementById('health-label'), document.getElementById('auth-health-label')];
  try {
    const h = await apiFetch('/health');
    dots.forEach((d) => d && (d.className = 'health-dot ok'));
    labels.forEach((l) => l && (l.textContent = `Online · ${String(h.db_backend || 'DB').toUpperCase()} OK`));
  } catch (err) {
    dots.forEach((d) => d && (d.className = 'health-dot err'));
    labels.forEach((l) => l && (l.textContent = 'Lỗi kết nối /health'));
  }
}

async function renderMonitoringStats(targetEl) {
  if (!targetEl) return;
  try {
    const [h, m] = await Promise.all([apiFetch('/health'), apiFetch('/metrics')]);
    targetEl.innerHTML = `
      <div class="metrics-grid">
        <div class="metric-box"><small>Trạng thái App</small><strong>${escapeHtml(h.status.toUpperCase())} (${escapeHtml(h.version)})</strong></div>
        <div class="metric-box"><small>Database (${escapeHtml(h.db_backend)})</small><strong>${escapeHtml(h.database)}</strong></div>
        <div class="metric-box"><small>Tổng HTTP Requests</small><strong>${m.total_requests}</strong></div>
        <div class="metric-box"><small>Độ trễ trung bình</small><strong>${m.avg_latency_ms} ms</strong></div>
        <div class="metric-box"><small>Lỗi 4xx / 5xx</small><strong>${m.error_4xx} / ${m.error_5xx}</strong></div>
        <div class="metric-box"><small>Uptime</small><strong>${m.uptime_seconds} s</strong></div>
        <div class="metric-box"><small>Số Board Game</small><strong>${m.board_games_count}</strong></div>
        <div class="metric-box"><small>Phiếu Chưa Trả</small><strong>${m.pending_rentals_count}</strong></div>
      </div>
      <p style="font-size:0.82rem; color:var(--text-muted);">
        Prometheus Endpoint: <a href="/metrics?format=prometheus" target="_blank">/metrics?format=prometheus</a>
      </p>
    `;
  } catch (err) {
    targetEl.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

async function openHealthModal() {
  openModal('Giám Sát Hệ Thống (/health & /metrics)', `<div id="modal-monitoring-box">Đang tải...</div>`);
  await renderMonitoringStats(document.getElementById('modal-monitoring-box'));
}

/* ---------------- Modal Helpers ---------------- */
function openModal(title, htmlBody) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = htmlBody;
  document.getElementById('modal-backdrop').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
}

/* ---------------- Navigation & Shell ---------------- */
function switchNav(navKey) {
  state.activeNav = navKey;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === navKey);
  });

  ['games', 'rentals', 'overview', 'monitoring'].forEach((k) => {
    document.getElementById(`view-${k}`)?.classList.toggle('hidden', k !== navKey);
  });

  document.getElementById('topbar-page-title').textContent = NAV_TITLES[navKey] || 'BoardRent Cloud';
  const cta = document.getElementById('btn-add-primary');
  if (cta) {
    cta.textContent = navKey === 'rentals' ? '+ Tạo Phiếu Thuê' : '+ Thêm Board Game';
  }

  if (navKey === 'monitoring') {
    renderMonitoringStats(document.getElementById('monitoring-body'));
  }

  document.getElementById('app-sidebar')?.classList.remove('mobile-open');
  document.getElementById('sidebar-backdrop')?.classList.remove('active');
}

function renderAuthOrDashboard() {
  const authSec = document.getElementById('auth-section');
  const appShell = document.getElementById('app-shell');

  if (state.token && state.user) {
    authSec.classList.add('hidden');
    appShell.classList.remove('hidden');
    appShell.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
    document.getElementById('sidebar-user-name').textContent = state.user.full_name;
    document.getElementById('sidebar-user-email').textContent = state.user.email;
    document.getElementById('sidebar-avatar').textContent = getInitials(state.user.full_name);
    switchNav(state.activeNav);
    loadDashboardData();
  } else {
    appShell.classList.add('hidden');
    authSec.classList.remove('hidden');
  }
}

async function loginWithCreds(email, password) {
  const res = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  saveSession(res.token, res.user);
  showToast(`Chào mừng ${res.user.full_name}!`, 'success');
  renderAuthOrDashboard();
}

/* ---------------- Data Loading & List Rendering ---------------- */
async function loadDashboardData() {
  try {
    const gParams = new URLSearchParams({ status: state.gameFilterStatus, q: state.gameSearch });
    const rParams = new URLSearchParams({ status: state.rentalFilterStatus, q: state.rentalSearch });
    const [stats, gamesData, rentalsData] = await Promise.all([
      apiFetch('/api/stats'),
      apiFetch(`/api/games?${gParams}`),
      apiFetch(`/api/rentals?${rParams}`),
    ]);

    state.games = gamesData.games || [];
    state.rentals = rentalsData.rentals || [];

    document.getElementById('stat-total-titles').textContent = stats.total_titles;
    document.getElementById('stat-available-copies').textContent = `${stats.available_copies}/${stats.total_copies}`;
    document.getElementById('stat-pending-rentals').textContent = stats.pending_rentals;
    document.getElementById('stat-overdue-rentals').textContent = stats.overdue_rentals;

    document.getElementById('nav-badge-games').textContent = stats.total_titles;
    document.getElementById('nav-badge-rentals').textContent = stats.pending_rentals;

    renderGamesList();
    renderRentalsTable();
    renderOverview();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderGamesList() {
  const tbody = document.getElementById('games-tbody');
  if (!tbody) return;

  if (state.games.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Không tìm thấy Board Game nào phù hợp bộ lọc.</td></tr>`;
    return;
  }

  const statusText = {
    available: 'Còn sẵn',
    out_of_stock: 'Hết hàng',
    maintenance: 'Bảo trì',
  };

  tbody.innerHTML = state.games
    .map(
      (g) => `
      <tr>
        <td>
          <button type="button" class="game-link-btn" data-action="detail-game" data-id="${g.id}">
            ${escapeHtml(g.name)}
          </button>
        </td>
        <td style="white-space:nowrap;"><strong>${formatMoney(g.daily_price)}</strong></td>
        <td style="white-space:nowrap;"><strong>${g.available_qty}</strong> / ${g.total_qty} bộ</td>
        <td><span class="status-pill status-${escapeHtml(g.status)}">${statusText[g.status] || escapeHtml(g.status)}</span></td>
        <td style="text-align:right; white-space:nowrap;">
          <button class="btn btn-soft btn-sm" data-action="detail-game" data-id="${g.id}">Chi tiết</button>
          <button class="btn btn-royal btn-sm" data-action="rent-game" data-id="${g.id}" ${g.available_qty <= 0 || g.status === 'maintenance' ? 'disabled style="opacity:0.45;cursor:not-allowed;"' : ''}>
            Thuê
          </button>
          <button class="btn btn-soft btn-sm" data-action="edit-game" data-id="${g.id}">Sửa</button>
          <button class="btn btn-danger-soft btn-sm" data-action="delete-game" data-id="${g.id}">Xóa</button>
        </td>
      </tr>
    `
    )
    .join('');
}

function renderRentalsTable() {
  const tbody = document.getElementById('rentals-tbody');
  if (!tbody) return;

  if (state.rentals.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state">Chưa có phiếu cho thuê nào theo bộ lọc này.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.rentals
    .map((r) => {
      const statusBadge =
        r.status === 'completed'
          ? '<span class="status-pill status-completed">Đã hoàn thành</span>'
          : r.is_overdue
          ? '<span class="status-pill status-overdue">Quá hạn</span>'
          : '<span class="status-pill status-pending">Chưa hoàn thành</span>';

      return `
        <tr>
          <td>
            <div class="game-list-title">${escapeHtml(r.game_name)}</div>
            <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:3px;">
              <span class="meta-pill">SL: ${r.quantity}</span>
              <span class="meta-pill">Cọc: ${formatMoney(r.deposit_amount)}</span>
            </div>
          </td>
          <td>
            <div><strong>${escapeHtml(r.borrower_name)}</strong></div>
            <div style="font-size:0.75rem; color:var(--text-muted);">${escapeHtml(r.borrower_phone || '')}</div>
          </td>
          <td style="white-space:nowrap;">${escapeHtml(r.due_date)}</td>
          <td>${statusBadge}</td>
          <td class="game-list-desc" style="max-width:115px; display:table-cell;" title="${escapeHtml(r.note || '')}">${escapeHtml(r.note || '—')}</td>
          <td style="text-align:right; white-space:nowrap;">
            ${r.status === 'pending' ? `<button class="btn btn-mint btn-sm" data-action="return-rental" data-id="${r.id}">Đã trả</button>` : ''}
            <button class="btn btn-soft btn-sm" data-action="edit-rental" data-id="${r.id}">Sửa</button>
            <button class="btn btn-danger-soft btn-sm" data-action="delete-rental" data-id="${r.id}">Xóa</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderOverview() {
  const pendEl = document.getElementById('overview-pending-list');
  const lowEl = document.getElementById('overview-lowstock-list');
  if (!pendEl || !lowEl) return;

  const pendList = state.rentals.filter((r) => r.status === 'pending').slice(0, 6);
  pendEl.innerHTML =
    pendList.length === 0
      ? `<div class="overview-row">Không có phiếu thuê nào đang chờ trả.</div>`
      : pendList
          .map(
            (r) => `
        <div class="overview-row">
          <div>
            <strong>${escapeHtml(r.game_name)}</strong> (${r.quantity} bộ) · ${escapeHtml(r.borrower_name)}
            <div style="font-size:0.76rem; color:var(--text-muted);">Hạn trả: ${escapeHtml(r.due_date)}</div>
          </div>
          <span class="status-pill ${r.is_overdue ? 'status-overdue' : 'status-pending'}">
            ${r.is_overdue ? 'Quá hạn' : 'Chưa trả'}
          </span>
        </div>
      `
          )
          .join('');

  const lowList = state.games.filter((g) => g.available_qty <= 1 || g.status !== 'available').slice(0, 6);
  lowEl.innerHTML =
    lowList.length === 0
      ? `<div class="overview-row">Tất cả Board Game trong kho đều đang sẵn sàng.</div>`
      : lowList
          .map(
            (g) => `
        <div class="overview-row">
          <div>
            <strong>${escapeHtml(g.name)}</strong>
            <div style="font-size:0.76rem; color:var(--text-muted);">${escapeHtml(g.category)} · ${formatMoney(g.daily_price)}/ngày</div>
          </div>
          <span class="status-pill status-${g.available_qty === 0 ? 'out_of_stock' : 'pending'}">
            Còn ${g.available_qty}/${g.total_qty}
          </span>
        </div>
      `
          )
          .join('');
}

/* ---------------- Detail & CRUD Modals ---------------- */
async function openGameDetailModal(game) {
  const statusText = {
    available: 'Còn sẵn',
    out_of_stock: 'Hết hàng',
    maintenance: 'Bảo trì',
  };

  let allRentals = state.rentals;
  try {
    const res = await apiFetch('/api/rentals?status=pending');
    allRentals = res.rentals || [];
  } catch {
    // Fallback to cached list
  }
  const activeRentals = allRentals.filter((r) => r.game_id === game.id && r.status === 'pending');

  openModal(
    `Chi Tiết: ${game.name}`,
    `
    <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem;">
      <strong style="font-size:1.1rem; color:var(--color-midnight);">${escapeHtml(game.name)}</strong>
      <span class="status-pill status-${escapeHtml(game.status)}">${statusText[game.status] || escapeHtml(game.status)}</span>
    </div>

    <div class="detail-grid">
      <div class="detail-box"><small>Thể loại</small><strong>${escapeHtml(game.category)}</strong></div>
      <div class="detail-box"><small>Số người chơi</small><strong>${escapeHtml(game.players_range)}</strong></div>
      <div class="detail-box"><small>Giá thuê / ngày</small><strong>${formatMoney(game.daily_price)}</strong></div>
      <div class="detail-box"><small>Tồn kho (Còn / Tổng)</small><strong>${game.available_qty} / ${game.total_qty} bộ</strong></div>
    </div>

    <div>
      <div style="font-size:0.8rem; font-weight:700; color:var(--text-muted); margin-bottom:0.3rem;">Mô tả &amp; Tình trạng bộ game</div>
      <div class="detail-desc-box">${escapeHtml(game.description || 'Chưa có mô tả chi tiết.')}</div>
    </div>

    <div>
      <div style="font-size:0.8rem; font-weight:700; color:var(--text-muted); margin-bottom:0.35rem;">
        Phiếu đang cho thuê (${activeRentals.length})
      </div>
      ${
        activeRentals.length === 0
          ? `<div style="font-size:0.82rem; color:var(--text-muted);">Hiện chưa có ai đang thuê bộ này.</div>`
          : `<div class="detail-rentals-list">
              ${activeRentals
                .map(
                  (r) => `
                  <div class="detail-rental-item">
                    <span><strong>${escapeHtml(r.borrower_name)}</strong> (${r.quantity} bộ · Cọc ${formatMoney(r.deposit_amount)})</span>
                    <span>Hạn trả: ${escapeHtml(r.due_date)}</span>
                  </div>
                `
                )
                .join('')}
            </div>`
      }
    </div>

    <div class="detail-actions">
      <button type="button" class="btn btn-soft btn-sm" id="detail-btn-edit">Chỉnh sửa</button>
      <button type="button" class="btn btn-royal btn-sm" id="detail-btn-rent" ${game.available_qty <= 0 || game.status === 'maintenance' ? 'disabled style="opacity:0.45;cursor:not-allowed;"' : ''}>
        Cho thuê ngay
      </button>
    </div>
    `
  );

  document.getElementById('detail-btn-edit')?.addEventListener('click', () => openGameFormModal(game));
  document.getElementById('detail-btn-rent')?.addEventListener('click', () => openRentalFormModal(game.id, null));
}

function openGameFormModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(
    isEdit ? `Cập Nhật: ${existing.name}` : 'Thêm Board Game Mới',
    `
    <form id="form-game-crud" class="auth-form">
      <div class="field">
        <label>Tên Board Game *</label>
        <input name="name" required minlength="2" value="${escapeHtml(existing?.name || '')}" placeholder="Ví dụ: Catan, Splendor, Azul..." />
      </div>
      <div class="form-row-2">
        <div class="field">
          <label>Thể loại</label>
          <select name="category">
            ${['Chiến thuật', 'Gia đình', 'Party', 'Tâm lý', 'Cổ điển', 'Giải trí']
              .map((c) => `<option value="${c}" ${existing?.category === c ? 'selected' : ''}>${c}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label>Số người chơi</label>
          <input name="players_range" value="${escapeHtml(existing?.players_range || '2-4 người')}" />
        </div>
      </div>
      <div class="form-row-2">
        <div class="field">
          <label>Giá thuê / ngày (VNĐ) *</label>
          <input name="daily_price" type="number" min="0" required value="${existing ? existing.daily_price : 35000}" />
        </div>
        <div class="field">
          <label>Tổng số bộ trong kho *</label>
          <input name="total_qty" type="number" min="1" required value="${existing ? existing.total_qty : 2}" />
        </div>
      </div>
      <div class="field">
        <label>Trạng thái bảo quản</label>
        <select name="status">
          <option value="available" ${existing?.status !== 'maintenance' ? 'selected' : ''}>Sẵn sàng cho thuê</option>
          <option value="maintenance" ${existing?.status === 'maintenance' ? 'selected' : ''}>Tạm bảo trì / Kiểm đếm lại</option>
        </select>
      </div>
      <div class="field">
        <label>Mô tả &amp; Tình trạng linh kiện</label>
        <textarea name="description" rows="3" placeholder="Mô tả tình trạng hộp, số lá bài, phụ kiện đi kèm...">${escapeHtml(existing?.description || '')}</textarea>
      </div>
      <button type="submit" class="btn btn-royal btn-full">${isEdit ? 'Lưu thay đổi' : 'Thêm vào kho'}</button>
    </form>
    `
  );

  document.getElementById('form-game-crud').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      name: fd.get('name'),
      category: fd.get('category'),
      players_range: fd.get('players_range'),
      daily_price: Number(fd.get('daily_price')),
      total_qty: Number(fd.get('total_qty')),
      status: fd.get('status'),
      description: fd.get('description'),
    };
    try {
      if (isEdit) {
        await apiFetch(`/api/games/${existing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        showToast('Đã cập nhật Board Game!', 'success');
      } else {
        await apiFetch('/api/games', { method: 'POST', body: JSON.stringify(payload) });
        showToast('Đã thêm Board Game mới!', 'success');
      }
      closeModal();
      loadDashboardData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function openRentalFormModal(preselectedGameId = null, existing = null) {
  const isEdit = Boolean(existing);
  const defaultDue = new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10);
  const availGames = state.games.filter((g) => g.available_qty > 0 && g.status !== 'maintenance');

  if (!isEdit && availGames.length === 0) {
    showToast('Hiện không có Board Game nào còn sẵn để cho thuê!', 'error');
    return;
  }

  openModal(
    isEdit ? `Sửa Phiếu Thuê #${existing.id}` : 'Tạo Phiếu Cho Thuê Mới',
    `
    <form id="form-rental-crud" class="auth-form">
      ${
        isEdit
          ? `<div class="field"><label>Board Game</label><input disabled value="${escapeHtml(existing.game_name)}" /></div>`
          : `
        <div class="field">
          <label>Chọn Board Game *</label>
          <select name="game_id" id="rental-game-select" required>
            ${availGames
              .map(
                (g) =>
                  `<option value="${g.id}" data-avail="${g.available_qty}" ${Number(preselectedGameId) === g.id ? 'selected' : ''}>${escapeHtml(g.name)} (Còn ${g.available_qty} · ${formatMoney(g.daily_price)}/ngày)</option>`
              )
              .join('')}
          </select>
        </div>`
      }
      <div class="form-row-2">
        <div class="field">
          <label>Tên khách thuê *</label>
          <input name="borrower_name" required minlength="2" value="${escapeHtml(existing?.borrower_name || '')}" placeholder="Nguyễn Văn B" />
        </div>
        <div class="field">
          <label>Số điện thoại *</label>
          <input name="borrower_phone" type="tel" required pattern="[0-9 +().-]{8,15}" title="Nhập số điện thoại từ 8 đến 15 chữ số" value="${escapeHtml(existing?.borrower_phone || '')}" placeholder="0912345678" />
        </div>
      </div>
      <div class="form-row-2">
        ${
          isEdit
            ? `
          <div class="field">
            <label>Trạng thái phiếu</label>
            <select name="status">
              <option value="pending" ${existing.status === 'pending' ? 'selected' : ''}>Chưa hoàn thành (Đang thuê)</option>
              <option value="completed" ${existing.status === 'completed' ? 'selected' : ''}>Đã hoàn thành (Đã trả)</option>
            </select>
          </div>`
            : `
          <div class="field">
            <label>Số lượng thuê *</label>
            <input name="quantity" id="rental-qty-input" type="number" min="1" value="1" required />
          </div>`
        }
        <div class="field">
          <label>Hạn trả dự kiến *</label>
          <input name="due_date" type="date" required value="${escapeHtml(existing?.due_date || defaultDue)}" />
        </div>
      </div>
      <div class="field">
        <label>Tiền cọc (VNĐ) *</label>
        <input name="deposit_amount" type="number" min="1000" step="1000" required value="${existing ? (existing.deposit_amount || 200000) : 200000}" placeholder="Ví dụ: 200000" />
      </div>
      <div class="field">
        <label>Ghi chú thêm</label>
        <textarea name="note" rows="2" placeholder="Tình trạng bộ game khi giao hoặc ghi chú khác...">${escapeHtml(existing?.note || '')}</textarea>
      </div>
      <button type="submit" class="btn btn-royal btn-full">${isEdit ? 'Cập nhật phiếu' : 'Xác nhận cho thuê (Trừ kho)'}</button>
    </form>
    `
  );

  const gameSel = document.getElementById('rental-game-select');
  const qtyInp = document.getElementById('rental-qty-input');
  const syncMaxQty = () => {
    if (!gameSel || !qtyInp) return;
    const avail = Number(gameSel.selectedOptions[0]?.dataset.avail || 1);
    qtyInp.max = String(avail);
  };
  syncMaxQty();
  gameSel?.addEventListener('change', syncMaxQty);

  document.getElementById('form-rental-crud').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      if (isEdit) {
        await apiFetch(`/api/rentals/${existing.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            borrower_name: fd.get('borrower_name'),
            borrower_phone: fd.get('borrower_phone'),
            deposit_amount: Number(fd.get('deposit_amount')),
            due_date: fd.get('due_date'),
            status: fd.get('status'),
            note: fd.get('note'),
          }),
        });
        showToast('Đã cập nhật phiếu thuê & tồn kho!', 'success');
      } else {
        const qty = Number(fd.get('quantity'));
        await apiFetch('/api/rentals', {
          method: 'POST',
          body: JSON.stringify({
            game_id: Number(fd.get('game_id')),
            borrower_name: fd.get('borrower_name'),
            borrower_phone: fd.get('borrower_phone'),
            deposit_amount: Number(fd.get('deposit_amount')),
            quantity: qty,
            due_date: fd.get('due_date'),
            note: fd.get('note'),
          }),
        });
        showToast(`Đã cho thuê ${qty} bộ và tự động trừ kho!`, 'success');
      }
      closeModal();
      loadDashboardData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

/* ---------------- Event Wiring ---------------- */
function bindEvents() {
  document.getElementById('btn-open-health')?.addEventListener('click', openHealthModal);
  document.getElementById('btn-auth-health')?.addEventListener('click', openHealthModal);
  document.getElementById('btn-refresh-monitoring')?.addEventListener('click', () => {
    renderMonitoringStats(document.getElementById('monitoring-body'));
  });

  document.getElementById('btn-modal-close')?.addEventListener('click', closeModal);
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.getElementById('btn-logout')?.addEventListener('click', () => logout(true));

  document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    localStorage.setItem('boardrent_sidebar_collapsed', String(state.sidebarCollapsed));
    document.getElementById('app-shell')?.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
  });
  document.getElementById('btn-mobile-menu')?.addEventListener('click', () => {
    document.getElementById('app-sidebar')?.classList.add('mobile-open');
    document.getElementById('sidebar-backdrop')?.classList.add('active');
  });
  document.getElementById('sidebar-backdrop')?.addEventListener('click', () => {
    document.getElementById('app-sidebar')?.classList.remove('mobile-open');
    document.getElementById('sidebar-backdrop')?.classList.remove('active');
  });

  document.querySelectorAll('.nav-item[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => switchNav(btn.dataset.nav));
  });

  document.querySelectorAll('.auth-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.auth-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.authTab;
      document.getElementById('form-login').classList.toggle('hidden', tab !== 'login');
      document.getElementById('form-register').classList.toggle('hidden', tab !== 'register');
    });
  });

  document.getElementById('btn-demo-login')?.addEventListener('click', async () => {
    try {
      await loginWithCreds('demo@boardrent.vn', 'Demo@2026');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('form-login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await loginWithCreds(
        document.getElementById('login-email').value,
        document.getElementById('login-password').value
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('form-register')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          full_name: document.getElementById('reg-name').value,
          email: document.getElementById('reg-email').value,
          password: document.getElementById('reg-password').value,
        }),
      });
      saveSession(res.token, res.user);
      showToast('Đăng ký thành công!', 'success');
      renderAuthOrDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-add-primary')?.addEventListener('click', () => {
    if (state.activeNav === 'rentals') openRentalFormModal(null, null);
    else openGameFormModal(null);
  });

  document.getElementById('games-search')?.addEventListener('input', (e) => {
    state.gameSearch = e.target.value;
    loadDashboardData();
  });
  document.getElementById('rentals-search')?.addEventListener('input', (e) => {
    state.rentalSearch = e.target.value;
    loadDashboardData();
  });

  document.getElementById('games-status-filters')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.filter-chip');
    if (!chip) return;
    state.gameFilterStatus = chip.dataset.status;
    document.querySelectorAll('#games-status-filters .filter-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    loadDashboardData();
  });

  document.getElementById('rentals-status-filters')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.filter-chip');
    if (!chip) return;
    state.rentalFilterStatus = chip.dataset.status;
    document.querySelectorAll('#rentals-status-filters .filter-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    loadDashboardData();
  });

  // Games List Actions
  document.getElementById('games-tbody')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const game = state.games.find((g) => g.id === id);
    if (!game) return;

    if (btn.dataset.action === 'detail-game') {
      openGameDetailModal(game);
    } else if (btn.dataset.action === 'rent-game') {
      openRentalFormModal(id, null);
    } else if (btn.dataset.action === 'edit-game') {
      openGameFormModal(game);
    } else if (btn.dataset.action === 'delete-game') {
      if (!confirm(`Xác nhận xóa "${game.name}" khỏi kho?`)) return;
      try {
        await apiFetch(`/api/games/${id}`, { method: 'DELETE' });
        showToast('Đã xóa Board Game', 'success');
        loadDashboardData();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });

  // Rentals Table Actions
  document.getElementById('rentals-tbody')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const rental = state.rentals.find((r) => r.id === id);
    if (!rental) return;

    if (btn.dataset.action === 'return-rental') {
      try {
        await apiFetch(`/api/rentals/${id}/return`, { method: 'POST' });
        showToast('Đã đánh dấu trả bộ Board Game & cộng lại kho!', 'success');
        loadDashboardData();
      } catch (err) {
        showToast(err.message, 'error');
      }
    } else if (btn.dataset.action === 'edit-rental') {
      openRentalFormModal(null, rental);
    } else if (btn.dataset.action === 'delete-rental') {
      if (!confirm(`Xác nhận xóa phiếu thuê của "${rental.borrower_name}"?`)) return;
      try {
        await apiFetch(`/api/rentals/${id}`, { method: 'DELETE' });
        showToast('Đã xóa phiếu thuê & cập nhật lại kho', 'success');
        loadDashboardData();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  refreshHealthPill();
  renderAuthOrDashboard();
});
