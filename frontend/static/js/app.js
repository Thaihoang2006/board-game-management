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
  allGames: [],
  allRentals: [],
  cmdkIndex: 0,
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

function getLocalDateOffset(days = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/* ---------------- Health & Monitoring ---------------- */
async function refreshHealthPill() {
  const dots = [document.getElementById('health-dot'), document.getElementById('auth-health-dot')];
  const labels = [document.getElementById('health-label'), document.getElementById('auth-health-label')];
  try {
    await apiFetch('/health');
    dots.forEach((d) => d && (d.className = 'health-dot ok'));
    labels.forEach((l) => l && (l.textContent = 'Hệ thống OK'));
  } catch (err) {
    dots.forEach((d) => d && (d.className = 'health-dot err'));
    labels.forEach((l) => l && (l.textContent = 'Mất kết nối'));
  }
}

async function renderHealthDropdownContent(dropdownEl, showFullMonitorBtn) {
  if (!dropdownEl) return;
  dropdownEl.innerHTML = `<div style="font-size:0.8rem; color:var(--text-muted);">Đang tải trạng thái hệ thống...</div>`;
  try {
    const [h, m] = await Promise.all([apiFetch('/health'), apiFetch('/metrics')]);
    dropdownEl.innerHTML = `
      <div class="health-dd-head">
        <span>Giám sát hệ thống (/health)</span>
        <span class="status-pill status-available">${escapeHtml(h.status.toUpperCase())}</span>
      </div>
      <div class="health-dd-grid">
        <div class="health-dd-item"><small>Database</small><strong>${escapeHtml(String(h.db_backend || 'DB').toUpperCase())} OK</strong></div>
        <div class="health-dd-item"><small>Độ trễ TB</small><strong>${m.avg_latency_ms} ms</strong></div>
        <div class="health-dd-item"><small>Requests</small><strong>${m.total_requests}</strong></div>
        <div class="health-dd-item"><small>Uptime</small><strong>${m.uptime_seconds} s</strong></div>
      </div>
      <div class="health-dd-actions">
        <button type="button" class="btn btn-soft btn-sm" data-dd-refresh="true">Làm mới</button>
        ${showFullMonitorBtn ? `<button type="button" class="btn btn-royal btn-sm" data-dd-full="true">Xem chi tiết</button>` : ''}
      </div>
    `;
  } catch (err) {
    dropdownEl.innerHTML = `<div style="font-size:0.8rem; color:var(--red-fg);">${escapeHtml(err.message)}</div>`;
  }
}

function closeAllHealthDropdowns() {
  [
    ['btn-open-health', 'health-dropdown'],
    ['btn-auth-health', 'auth-health-dropdown'],
  ].forEach(([btnId, ddId]) => {
    document.getElementById(ddId)?.classList.add('hidden');
    document.getElementById(btnId)?.setAttribute('aria-expanded', 'false');
  });
}

async function toggleHealthDropdown(btnId, dropdownId, showFullMonitorBtn) {
  const btn = document.getElementById(btnId);
  const dd = document.getElementById(dropdownId);
  if (!btn || !dd) return;
  const isCurrentlyOpen = !dd.classList.contains('hidden');
  closeAllHealthDropdowns();
  if (isCurrentlyOpen) return;
  dd.classList.remove('hidden');
  btn.setAttribute('aria-expanded', 'true');
  await renderHealthDropdownContent(dd, showFullMonitorBtn);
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
  syncAllFilterThumbs();
}

function syncFilterThumb(groupId) {
  const group = document.getElementById(groupId);
  if (!group || group.offsetParent === null) return;
  const thumb = group.querySelector('.filter-thumb');
  const active = group.querySelector('.filter-chip.active');
  if (!thumb || !active) return;
  thumb.style.width = `${active.offsetWidth}px`;
  thumb.style.height = `${active.offsetHeight}px`;
  thumb.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
}

function syncAllFilterThumbs() {
  requestAnimationFrame(() => {
    syncFilterThumb('games-status-filters');
    syncFilterThumb('rentals-status-filters');
  });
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
    const gFiltered = state.gameFilterStatus !== 'all' || state.gameSearch.trim() !== '';
    const rFiltered = state.rentalFilterStatus !== 'all' || state.rentalSearch.trim() !== '';
    const gParams = new URLSearchParams({ status: state.gameFilterStatus, q: state.gameSearch });
    const rParams = new URLSearchParams({ status: state.rentalFilterStatus, q: state.rentalSearch });

    const [stats, gamesData, rentalsData, allGamesData, allRentalsData] = await Promise.all([
      apiFetch('/api/stats'),
      apiFetch(`/api/games?${gParams}`),
      apiFetch(`/api/rentals?${rParams}`),
      gFiltered ? apiFetch('/api/games') : Promise.resolve(null),
      rFiltered ? apiFetch('/api/rentals') : Promise.resolve(null),
    ]);

    state.games = gamesData.games || [];
    state.rentals = rentalsData.rentals || [];
    state.allGames = allGamesData ? allGamesData.games || [] : state.games;
    state.allRentals = allRentalsData ? allRentalsData.rentals || [] : state.rentals;

    updateFilterCounts();

    document.getElementById('stat-total-titles').textContent = stats.total_titles;
    document.getElementById('stat-available-copies').textContent = `${stats.available_copies}/${stats.total_copies}`;
    const availPct = stats.total_copies > 0 ? Math.round((stats.available_copies / stats.total_copies) * 100) : 0;
    const availPctEl = document.getElementById('stat-available-pct');
    if (availPctEl) availPctEl.textContent = `Sẵn sàng ${availPct}% tổng kho`;
    document.getElementById('stat-pending-rentals').textContent = stats.pending_rentals;
    document.getElementById('stat-overdue-rentals').textContent = stats.overdue_rentals;

    document.getElementById('nav-badge-games').textContent = stats.total_titles;
    document.getElementById('nav-badge-rentals').textContent = stats.pending_rentals;

    renderGamesList();
    renderRentalsTable();
    renderOverview(stats);
    syncAllFilterThumbs();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function updateFilterCounts() {
  const gAll = state.allGames;
  const rAll = state.allRentals;
  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };
  setTxt('count-games-all', gAll.length);
  setTxt('count-games-available', gAll.filter((g) => g.status === 'available').length);
  setTxt('count-games-out_of_stock', gAll.filter((g) => g.status === 'out_of_stock').length);
  setTxt('count-games-maintenance', gAll.filter((g) => g.status === 'maintenance').length);

  setTxt('count-rentals-all', rAll.length);
  setTxt('count-rentals-pending', rAll.filter((r) => r.status === 'pending').length);
  setTxt('count-rentals-completed', rAll.filter((r) => r.status === 'completed').length);
  setTxt('count-rentals-overdue', rAll.filter((r) => r.status === 'pending' && r.is_overdue).length);
}

function renderGamesList() {
  const tbody = document.getElementById('games-tbody');
  if (!tbody) return;

  if (state.games.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="empty-state">Không tìm thấy Board Game nào phù hợp bộ lọc.</td></tr>`;
    return;
  }

  const statusText = {
    available: 'Còn sẵn',
    out_of_stock: 'Hết hàng',
    maintenance: 'Bảo trì',
  };

  tbody.innerHTML = state.games
    .map((g) => {
      const ratio = g.total_qty > 0 ? Math.round((g.available_qty / g.total_qty) * 100) : 0;
      const barCls = g.available_qty === 0 ? 'empty' : ratio <= 35 ? 'low' : '';

      return `
      <tr class="clickable-row" data-action="detail-game" data-id="${g.id}" tabindex="0" role="button" aria-label="Xem chi tiết ${escapeHtml(g.name)}">
        <td>
          <div class="game-cell">
            <span class="game-monogram" aria-hidden="true">${escapeHtml(getInitials(g.name))}</span>
            <div>
              <span class="game-link-btn">${escapeHtml(g.name)}</span>
              <div class="game-sub-meta">${escapeHtml(g.category || 'Board Game')} · ${escapeHtml(g.players_range || '2-4 người')}</div>
            </div>
          </div>
        </td>
        <td class="tabular" style="white-space:nowrap;"><strong>${formatMoney(g.daily_price)}</strong></td>
        <td class="stock-cell">
          <div class="stock-text tabular"><strong>${g.available_qty}</strong> / ${g.total_qty} bộ</div>
          <div class="stock-bar-track" aria-hidden="true">
            <div class="stock-bar-fill ${barCls}" style="width:${ratio}%"></div>
          </div>
        </td>
        <td><span class="status-pill status-${escapeHtml(g.status)}">${statusText[g.status] || escapeHtml(g.status)}</span></td>
      </tr>
    `;
    })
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
            <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px;">
              <span class="meta-pill tabular">SL: ${r.quantity}</span>
              <span class="meta-pill meta-pill-deposit tabular">Cọc: ${formatMoney(r.deposit_amount)}</span>
            </div>
          </td>
          <td>
            <div class="borrower-cell">
              <span class="borrower-avatar" aria-hidden="true">${escapeHtml(getInitials(r.borrower_name))}</span>
              <div>
                <div><strong>${escapeHtml(r.borrower_name)}</strong></div>
                <a class="borrower-phone-link tabular" href="tel:${escapeHtml(r.borrower_phone || '')}">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                  ${escapeHtml(r.borrower_phone || '')}
                </a>
              </div>
            </div>
          </td>
          <td class="tabular" style="white-space:nowrap; ${r.is_overdue && r.status === 'pending' ? 'color:var(--red-fg);font-weight:700;' : ''}">${escapeHtml(r.due_date)}</td>
          <td>${statusBadge}</td>
          <td class="game-list-desc" style="max-width:92px; display:table-cell;" title="${escapeHtml(r.note || '')}">${escapeHtml(r.note || '—')}</td>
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

function renderOverview(stats = null) {
  const pendEl = document.getElementById('overview-pending-list');
  const lowEl = document.getElementById('overview-lowstock-list');
  const utilEl = document.getElementById('overview-utilization-banner');
  if (!pendEl || !lowEl) return;

  if (utilEl && stats) {
    const totalCopies = Number(stats.total_copies || 0);
    const rentedCopies = Math.max(0, totalCopies - Number(stats.available_copies || 0));
    const utilPct = totalCopies > 0 ? Math.round((rentedCopies / totalCopies) * 100) : 0;
    utilEl.innerHTML = `
      <div class="utilization-top">
        <strong>Công suất cho thuê hiện tại</strong>
        <span class="tabular"><strong>${rentedCopies}</strong> / ${totalCopies} bộ đang cho thuê (${utilPct}%)</span>
      </div>
      <div class="utilization-track" aria-hidden="true">
        <div class="utilization-fill" style="width:${utilPct}%"></div>
      </div>
    `;
  }

  const pendList = state.rentals.filter((r) => r.status === 'pending').slice(0, 6);
  pendEl.innerHTML =
    pendList.length === 0
      ? `<div class="overview-row">Không có phiếu thuê nào đang chờ trả.</div>`
      : pendList
          .map(
            (r) => `
        <div class="overview-row">
          <div>
            <strong>${escapeHtml(r.game_name)}</strong> (${r.quantity} bộ · Cọc ${formatMoney(r.deposit_amount)}) · ${escapeHtml(r.borrower_name)}
            <div style="font-size:0.75rem; color:var(--text-muted);" class="tabular">Hạn trả: ${escapeHtml(r.due_date)} · SĐT: ${escapeHtml(r.borrower_phone || '')}</div>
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
            <div style="font-size:0.75rem; color:var(--text-muted);">${escapeHtml(g.category)} · ${formatMoney(g.daily_price)}/ngày</div>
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
      <button type="button" class="btn btn-danger-soft btn-sm" id="detail-btn-delete">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
        Xóa Board Game
      </button>
      <div class="detail-actions-right">
        <button type="button" class="btn btn-soft btn-sm" id="detail-btn-edit">Chỉnh sửa</button>
        <button type="button" class="btn btn-royal btn-sm" id="detail-btn-rent" ${game.available_qty <= 0 || game.status === 'maintenance' ? 'disabled style="opacity:0.45;cursor:not-allowed;"' : ''}>
          Cho thuê ngay
        </button>
      </div>
    </div>
    `
  );

  document.getElementById('detail-btn-edit')?.addEventListener('click', () => openGameFormModal(game));
  document.getElementById('detail-btn-rent')?.addEventListener('click', () => openRentalFormModal(game.id, null));
  document.getElementById('detail-btn-delete')?.addEventListener('click', async () => {
    if (!confirm(`Xác nhận xóa "${game.name}" khỏi kho?`)) return;
    try {
      await apiFetch(`/api/games/${game.id}`, { method: 'DELETE' });
      showToast('Đã xóa Board Game khỏi kho', 'success');
      closeModal();
      loadDashboardData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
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
  const tomorrowStr = getLocalDateOffset(1);
  const defaultDue = getLocalDateOffset(2);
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
          <input name="borrower_phone" type="tel" required minlength="8" maxlength="20" title="Nhập số điện thoại từ 8 đến 15 chữ số" value="${escapeHtml(existing?.borrower_phone || '')}" placeholder="0912345678" />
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
          <input name="due_date" type="date" required ${!isEdit || (existing?.due_date && existing.due_date >= tomorrowStr) ? `min="${tomorrowStr}"` : ''} value="${escapeHtml(existing?.due_date || defaultDue)}" />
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
    const phoneDigits = String(fd.get('borrower_phone') || '').replace(/[\s\-().+]/g, '');
    if (!/^\d{8,15}$/.test(phoneDigits)) {
      showToast('Vui lòng nhập số điện thoại hợp lệ (8-15 chữ số)!', 'error');
      return;
    }
    const chosenDue = String(fd.get('due_date') || '');
    if ((!isEdit || chosenDue !== existing.due_date) && chosenDue < tomorrowStr) {
      showToast('Hạn trả dự kiến phải lớn hơn ngày hiện tại ít nhất 1 ngày!', 'error');
      return;
    }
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
  document.getElementById('btn-open-health')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleHealthDropdown('btn-open-health', 'health-dropdown', true);
  });
  document.getElementById('btn-auth-health')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleHealthDropdown('btn-auth-health', 'auth-health-dropdown', false);
  });
  ['health-dropdown', 'auth-health-dropdown'].forEach((ddId) => {
    document.getElementById(ddId)?.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (e.target.closest('[data-dd-refresh]')) {
        await refreshHealthPill();
        await renderHealthDropdownContent(document.getElementById(ddId), ddId === 'health-dropdown');
      } else if (e.target.closest('[data-dd-full]')) {
        closeAllHealthDropdowns();
        switchNav('monitoring');
      }
    });
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.health-dropdown-wrap')) closeAllHealthDropdowns();
  });

  document.getElementById('btn-toggle-cloud-menu')?.addEventListener('click', () => {
    const btn = document.getElementById('btn-toggle-cloud-menu');
    const sub = document.getElementById('cloud-submenu');
    if (!btn || !sub) return;
    const isHidden = sub.classList.toggle('hidden');
    btn.setAttribute('aria-expanded', String(!isHidden));
  });

  document.getElementById('btn-refresh-monitoring')?.addEventListener('click', () => {
    renderMonitoringStats(document.getElementById('monitoring-body'));
  });

  document.getElementById('btn-modal-close')?.addEventListener('click', closeModal);
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });

  // Command-K Spotlight Search
  const openCmdk = () => {
    if (!state.token) return;
    const bd = document.getElementById('cmdk-backdrop');
    const inp = document.getElementById('cmdk-input');
    if (!bd || !inp) return;
    bd.classList.remove('hidden');
    inp.value = '';
    state.cmdkIndex = 0;
    renderCmdkResults('');
    setTimeout(() => inp.focus(), 10);
  };
  const closeCmdk = () => {
    document.getElementById('cmdk-backdrop')?.classList.add('hidden');
  };
  const activateCmdkItem = (itemBtn) => {
    if (!itemBtn) return;
    const type = itemBtn.dataset.type;
    const id = Number(itemBtn.dataset.id);
    closeCmdk();
    if (type === 'game') {
      const game = state.allGames.find((g) => g.id === id) || state.games.find((g) => g.id === id);
      if (game) {
        switchNav('games');
        openGameDetailModal(game);
      }
    } else if (type === 'rental') {
      const rental = state.allRentals.find((r) => r.id === id) || state.rentals.find((r) => r.id === id);
      if (rental) {
        switchNav('rentals');
        openRentalFormModal(null, rental);
      }
    }
  };
  const renderCmdkResults = (rawQuery) => {
    const box = document.getElementById('cmdk-results');
    if (!box) return;
    const q = String(rawQuery || '').trim().toLowerCase();
    const games = state.allGames.filter(
      (g) => !q || `${g.name} ${g.category} ${g.players_range}`.toLowerCase().includes(q)
    ).slice(0, 5);
    const rentals = state.allRentals.filter(
      (r) => !q || `${r.borrower_name} ${r.borrower_phone} ${r.game_name}`.toLowerCase().includes(q)
    ).slice(0, 5);

    if (games.length === 0 && rentals.length === 0) {
      box.innerHTML = `<div class="cmdk-empty">Không tìm thấy Board Game hoặc phiếu thuê phù hợp "${escapeHtml(rawQuery)}".</div>`;
      return;
    }

    const gStatusLabel = { available: 'Còn sẵn', out_of_stock: 'Hết hàng', maintenance: 'Bảo trì' };
    let html = '';
    let idx = 0;
    if (games.length > 0) {
      html += `<div class="cmdk-group-label">Kho Board Game</div>`;
      html += games
        .map((g) => {
          const activeCls = idx === state.cmdkIndex ? 'active' : '';
          idx += 1;
          return `
            <button type="button" class="cmdk-item ${activeCls}" data-type="game" data-id="${g.id}">
              <div class="cmdk-item-left">
                <span class="game-monogram" style="width:30px;height:30px;font-size:0.72rem;">${escapeHtml(getInitials(g.name))}</span>
                <div>
                  <div class="cmdk-item-title">${escapeHtml(g.name)}</div>
                  <div class="cmdk-item-sub">${escapeHtml(g.category)} · Còn ${g.available_qty}/${g.total_qty} bộ · ${formatMoney(g.daily_price)}/ngày</div>
                </div>
              </div>
              <span class="status-pill status-${escapeHtml(g.status)}">${gStatusLabel[g.status] || escapeHtml(g.status)}</span>
            </button>
          `;
        })
        .join('');
    }
    if (rentals.length > 0) {
      html += `<div class="cmdk-group-label">Phiếu Cho Thuê</div>`;
      html += rentals
        .map((r) => {
          const activeCls = idx === state.cmdkIndex ? 'active' : '';
          idx += 1;
          const stCls = r.status === 'completed' ? 'completed' : r.is_overdue ? 'overdue' : 'pending';
          const stTxt = r.status === 'completed' ? 'Đã hoàn thành' : r.is_overdue ? 'Quá hạn' : 'Đang thuê';
          return `
            <button type="button" class="cmdk-item ${activeCls}" data-type="rental" data-id="${r.id}">
              <div class="cmdk-item-left">
                <span class="borrower-avatar">${escapeHtml(getInitials(r.borrower_name))}</span>
                <div>
                  <div class="cmdk-item-title">${escapeHtml(r.borrower_name)} · ${escapeHtml(r.game_name)}</div>
                  <div class="cmdk-item-sub tabular">SĐT: ${escapeHtml(r.borrower_phone || '—')} · Hạn trả: ${escapeHtml(r.due_date)}</div>
                </div>
              </div>
              <span class="status-pill status-${stCls}">${stTxt}</span>
            </button>
          `;
        })
        .join('');
    }
    box.innerHTML = html;
  };

  document.getElementById('btn-cmdk-trigger')?.addEventListener('click', openCmdk);
  document.getElementById('btn-cmdk-close')?.addEventListener('click', closeCmdk);
  document.getElementById('cmdk-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'cmdk-backdrop') closeCmdk();
  });
  document.getElementById('cmdk-input')?.addEventListener('input', (e) => {
    state.cmdkIndex = 0;
    renderCmdkResults(e.target.value);
  });
  document.getElementById('cmdk-results')?.addEventListener('click', (e) => {
    activateCmdkItem(e.target.closest('.cmdk-item'));
  });
  document.getElementById('cmdk-input')?.addEventListener('keydown', (e) => {
    const items = Array.from(document.querySelectorAll('#cmdk-results .cmdk-item'));
    if (items.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      state.cmdkIndex = (state.cmdkIndex + 1) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === state.cmdkIndex));
      items[state.cmdkIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      state.cmdkIndex = (state.cmdkIndex - 1 + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === state.cmdkIndex));
      items[state.cmdkIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      activateCmdkItem(items[state.cmdkIndex] || items[0]);
    }
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const bd = document.getElementById('cmdk-backdrop');
      if (bd?.classList.contains('hidden')) openCmdk();
      else closeCmdk();
      return;
    }
    if (e.key === 'Escape') {
      if (!document.getElementById('cmdk-backdrop')?.classList.contains('hidden')) {
        closeCmdk();
      } else if (!document.getElementById('modal-backdrop')?.classList.contains('hidden')) {
        closeModal();
      }
    }
  });
  window.addEventListener('resize', syncAllFilterThumbs);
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

  const switchAuthTab = (tab) => {
    document.getElementById('auth-tabs')?.classList.toggle('is-register', tab === 'register');
    document.querySelectorAll('.auth-tab').forEach((b) => {
      const isActive = b.dataset.authTab === tab;
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-selected', String(isActive));
    });
    document.getElementById('form-login').classList.toggle('hidden', tab !== 'login');
    document.getElementById('form-register').classList.toggle('hidden', tab !== 'register');
    const heading = document.getElementById('auth-heading');
    const subheading = document.getElementById('auth-subheading');
    if (heading && subheading) {
      heading.textContent = tab === 'register' ? 'Tạo tài khoản mới' : 'Chào mừng trở lại';
      subheading.textContent =
        tab === 'register'
          ? 'Đăng ký tài khoản quản trị viên cho cửa hàng Board Game'
          : 'Đăng nhập vào không gian quản lý BoardRent Cloud';
    }
  };

  document.querySelectorAll('.auth-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab));
  });

  document.querySelectorAll('.password-toggle[data-toggle-pass]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.togglePass);
      if (!input) return;
      input.type = input.type === 'password' ? 'text' : 'password';
    });
  });

  document.getElementById('btn-fill-demo-creds')?.addEventListener('click', () => {
    switchAuthTab('login');
    const emailEl = document.getElementById('login-email');
    const passEl = document.getElementById('login-password');
    if (emailEl) emailEl.value = 'demo@boardrent.vn';
    if (passEl) passEl.value = 'Demo@2026';
    emailEl?.focus();
    showToast('Đã điền tài khoản Demo vào biểu mẫu', 'info');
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
    syncFilterThumb('games-status-filters');
    loadDashboardData();
  });

  document.getElementById('rentals-status-filters')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.filter-chip');
    if (!chip) return;
    state.rentalFilterStatus = chip.dataset.status;
    document.querySelectorAll('#rentals-status-filters .filter-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    syncFilterThumb('rentals-status-filters');
    loadDashboardData();
  });

  // Games List Row Click -> Open Detail Popup (with Rent / Edit / Delete actions inside)
  const gamesTbody = document.getElementById('games-tbody');
  const openGameFromRow = (rowEl) => {
    if (!rowEl) return;
    const id = Number(rowEl.dataset.id);
    const game = state.games.find((g) => g.id === id);
    if (game) openGameDetailModal(game);
  };
  gamesTbody?.addEventListener('click', (e) => {
    openGameFromRow(e.target.closest('tr[data-action="detail-game"]'));
  });
  gamesTbody?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const row = e.target.closest('tr[data-action="detail-game"]');
      if (row) {
        e.preventDefault();
        openGameFromRow(row);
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
