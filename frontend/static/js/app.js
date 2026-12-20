/* BoardRent Cloud Frontend SPA */

const state = {
  token: localStorage.getItem('boardrent_token') || null,
  user: JSON.parse(localStorage.getItem('boardrent_user') || 'null'),
  activeTab: 'games',
  gameFilterStatus: 'all',
  gameSearch: '',
  rentalFilterStatus: 'all',
  rentalSearch: '',
  games: [],
  rentals: [],
};

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML;
}

function formatMoney(vnd) {
  return `${Number(vnd || 0).toLocaleString('vi-VN')}đ`;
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

/* ---------------- Health Check Indicator ---------------- */
async function refreshHealthPill() {
  const dot = document.getElementById('health-dot');
  const label = document.getElementById('health-label');
  try {
    const h = await apiFetch('/health');
    if (dot) dot.className = 'health-dot ok';
    if (label) label.textContent = `Online · ${String(h.db_backend || 'DB').toUpperCase()} OK`;
  } catch (err) {
    if (dot) dot.className = 'health-dot err';
    if (label) label.textContent = 'Lỗi kết nối /health';
  }
}

async function openHealthModal() {
  try {
    const [h, m] = await Promise.all([apiFetch('/health'), apiFetch('/metrics')]);
    openModal(
      '📊 Giám Sát Hệ Thống (/health & /metrics)',
      `
      <div class="metrics-grid">
        <div class="metric-box"><small>Trạng thái App</small><strong>${escapeHtml(h.status.toUpperCase())} (${escapeHtml(h.version)})</strong></div>
        <div class="metric-box"><small>Database (${escapeHtml(h.db_backend)})</small><strong>${escapeHtml(h.database)}</strong></div>
        <div class="metric-box"><small>Tổng HTTP Requests</small><strong>${m.total_requests}</strong></div>
        <div class="metric-box"><small>Độ trễ trung bình</small><strong>${m.avg_latency_ms} ms</strong></div>
        <div class="metric-box"><small>Lỗi 4xx / 5xx</small><strong>${m.error_4xx} / ${m.error_5xx}</strong></div>
        <div class="metric-box"><small>Thời gian hoạt động</small><strong>${m.uptime_seconds} s</strong></div>
        <div class="metric-box"><small>Số Board Game</small><strong>${m.board_games_count}</strong></div>
        <div class="metric-box"><small>Phiếu Chưa Trả</small><strong>${m.pending_rentals_count}</strong></div>
      </div>
      <p style="font-size:0.8rem; color:var(--text-muted);">
        Endpoint Prometheus thô: <a href="/metrics?format=prometheus" target="_blank">/metrics?format=prometheus</a>
      </p>
      `
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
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

/* ---------------- Auth Rendering & Handlers ---------------- */
function renderAuthOrDashboard() {
  const authSec = document.getElementById('auth-section');
  const dashSec = document.getElementById('dashboard-section');
  const userBox = document.getElementById('topbar-user-box');
  const userNameEl = document.getElementById('topbar-user-name');

  if (state.token && state.user) {
    authSec.classList.add('hidden');
    dashSec.classList.remove('hidden');
    userBox.classList.remove('hidden');
    userNameEl.textContent = `👤 ${state.user.full_name}`;
    loadDashboardData();
  } else {
    dashSec.classList.add('hidden');
    userBox.classList.add('hidden');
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

/* ---------------- Dashboard Loading & Rendering ---------------- */
async function loadDashboardData() {
  try {
    const gParams = new URLSearchParams({
      status: state.gameFilterStatus,
      q: state.gameSearch,
    });
    const rParams = new URLSearchParams({
      status: state.rentalFilterStatus,
      q: state.rentalSearch,
    });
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

    renderGamesGrid();
    renderRentalsTable();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderGamesGrid() {
  const grid = document.getElementById('games-grid');
  if (!grid) return;

  if (state.games.length === 0) {
    grid.innerHTML = `<div class="empty-state">Không tìm thấy Board Game nào phù hợp bộ lọc.</div>`;
    return;
  }

  const statusText = {
    available: 'Còn sẵn',
    out_of_stock: 'Hết hàng',
    maintenance: 'Bảo trì',
  };

  grid.innerHTML = state.games
    .map(
      (g) => `
      <article class="game-card">
        <div class="game-card-top">
          <div class="game-title">${escapeHtml(g.name)}</div>
          <span class="status-pill status-${escapeHtml(g.status)}">${statusText[g.status] || escapeHtml(g.status)}</span>
        </div>
        <div class="game-meta">
          <span class="meta-pill">🏷️ ${escapeHtml(g.category)}</span>
          <span class="meta-pill">👥 ${escapeHtml(g.players_range)}</span>
        </div>
        <p class="game-desc">${escapeHtml(g.description || 'Chưa có mô tả chi tiết.')}</p>
        <div class="game-stats-row">
          <span class="price-tag">${formatMoney(g.daily_price)}/ngày</span>
          <span>Kho: ${g.available_qty} / ${g.total_qty} bộ</span>
        </div>
        <div class="game-actions">
          <button class="btn btn-accent btn-sm" data-action="rent-game" data-id="${g.id}" ${g.available_qty <= 0 || g.status === 'maintenance' ? 'disabled style="opacity:0.45;cursor:not-allowed;"' : ''}>
            📋 Cho thuê
          </button>
          <button class="btn btn-soft btn-sm" data-action="edit-game" data-id="${g.id}">✏️ Sửa</button>
          <button class="btn btn-danger-soft btn-sm" data-action="delete-game" data-id="${g.id}">🗑️</button>
        </div>
      </article>
    `
    )
    .join('');
}

function renderRentalsTable() {
  const tbody = document.getElementById('rentals-tbody');
  if (!tbody) return;

  if (state.rentals.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Chưa có phiếu cho thuê nào theo bộ lọc này.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.rentals
    .map((r) => {
      const statusBadge =
        r.status === 'completed'
          ? '<span class="status-pill status-completed">Đã hoàn thành</span>'
          : r.is_overdue
          ? '<span class="status-pill status-overdue">Quá hạn (Chưa trả)</span>'
          : '<span class="status-pill status-pending">Chưa hoàn thành</span>';

      return `
        <tr>
          <td><strong>${escapeHtml(r.game_name)}</strong></td>
          <td>
            <div><strong>${escapeHtml(r.borrower_name)}</strong></div>
            <div style="font-size:0.76rem; color:var(--text-muted);">${escapeHtml(r.borrower_phone || '')}</div>
          </td>
          <td><strong>${r.quantity}</strong></td>
          <td>${escapeHtml(r.due_date)}</td>
          <td>${statusBadge}</td>
          <td style="max-width:220px; color:var(--text-muted); font-size:0.82rem;">${escapeHtml(r.note || '—')}</td>
          <td style="text-align:right; white-space:nowrap;">
            ${r.status === 'pending' ? `<button class="btn btn-mint btn-sm" data-action="return-rental" data-id="${r.id}">✅ Đã trả</button>` : ''}
            <button class="btn btn-soft btn-sm" data-action="edit-rental" data-id="${r.id}">✏️</button>
            <button class="btn btn-danger-soft btn-sm" data-action="delete-rental" data-id="${r.id}">🗑️</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

/* ---------------- CRUD Modals ---------------- */
function openGameFormModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(
    isEdit ? `✏️ Cập Nhật: ${existing.name}` : '🎲 Thêm Board Game Mới',
    `
    <form id="form-game-crud" class="auth-form">
      <div class="field">
        <label>Tên Board Game *</label>
        <input name="name" required minlength="2" value="${escapeHtml(existing?.name || '')}" placeholder="Ví dụ: Catan, Splendor, Uno..." />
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
      <button type="submit" class="btn btn-accent btn-full">${isEdit ? 'Lưu thay đổi' : 'Thêm vào kho'}</button>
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
    isEdit ? `✏️ Sửa Phiếu Thuê #${existing.id}` : '📋 Tạo Phiếu Cho Thuê Mới',
    `
    <form id="form-rental-crud" class="auth-form">
      ${
        isEdit
          ? `<div class="field"><label>Board Game</label><input disabled value="${escapeHtml(existing.game_name)}" /></div>`
          : `
        <div class="field">
          <label>Chọn Board Game *</label>
          <select name="game_id" required>
            ${availGames
              .map(
                (g) =>
                  `<option value="${g.id}" ${Number(preselectedGameId) === g.id ? 'selected' : ''}>${escapeHtml(g.name)} (Còn ${g.available_qty} · ${formatMoney(g.daily_price)}/ngày)</option>`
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
          <label>Số điện thoại</label>
          <input name="borrower_phone" value="${escapeHtml(existing?.borrower_phone || '')}" placeholder="09xx..." />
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
            <input name="quantity" type="number" min="1" value="1" required />
          </div>`
        }
        <div class="field">
          <label>Hạn trả dự kiến *</label>
          <input name="due_date" type="date" required value="${escapeHtml(existing?.due_date || defaultDue)}" />
        </div>
      </div>
      <div class="field">
        <label>Ghi chú / Tiền cọc</label>
        <textarea name="note" rows="2" placeholder="Ví dụ: Cọc 200.000đ, đủ quân bài...">${escapeHtml(existing?.note || '')}</textarea>
      </div>
      <button type="submit" class="btn btn-accent btn-full">${isEdit ? 'Cập nhật phiếu' : 'Xác nhận cho thuê'}</button>
    </form>
    `
  );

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
            due_date: fd.get('due_date'),
            status: fd.get('status'),
            note: fd.get('note'),
          }),
        });
        showToast('Đã cập nhật phiếu thuê!', 'success');
      } else {
        await apiFetch('/api/rentals', {
          method: 'POST',
          body: JSON.stringify({
            game_id: Number(fd.get('game_id')),
            borrower_name: fd.get('borrower_name'),
            borrower_phone: fd.get('borrower_phone'),
            quantity: Number(fd.get('quantity')),
            due_date: fd.get('due_date'),
            note: fd.get('note'),
          }),
        });
        showToast('Đã tạo phiếu cho thuê thành công!', 'success');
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
  document.getElementById('btn-modal-close')?.addEventListener('click', closeModal);
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.getElementById('btn-logout')?.addEventListener('click', () => logout(true));

  // Auth tabs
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

  // Main workspace tabs
  document.querySelectorAll('.nav-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.activeTab = pill.dataset.tab;
      document.querySelectorAll('.nav-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      document.getElementById('tab-games').classList.toggle('hidden', state.activeTab !== 'games');
      document.getElementById('tab-rentals').classList.toggle('hidden', state.activeTab !== 'rentals');
      document.getElementById('btn-add-primary').textContent =
        state.activeTab === 'games' ? '+ Thêm Board Game' : '+ Tạo Phiếu Thuê';
    });
  });

  document.getElementById('btn-add-primary')?.addEventListener('click', () => {
    if (state.activeTab === 'games') openGameFormModal(null);
    else openRentalFormModal(null, null);
  });

  // Filters & search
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

  // Games card clicks
  document.getElementById('games-grid')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const game = state.games.find((g) => g.id === id);
    if (!game) return;

    if (btn.dataset.action === 'rent-game') {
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

  // Rentals table clicks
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
        showToast('Đã xóa phiếu thuê', 'success');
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
