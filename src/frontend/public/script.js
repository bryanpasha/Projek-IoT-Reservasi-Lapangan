/* ============================================================
   SportSync IoT Arena — Script
   script.js | Vanilla JS | Auth + Page Guard + Real-Time Sync
   ============================================================ */

'use strict';

// ─── TOAST NOTIFICATION SYSTEM ───────────────────────────────
/**
 * SVG icon markup untuk setiap tipe toast.
 */
const TOAST_ICONS = {
  success: `<svg class="toast-icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`,
  error:   `<svg class="toast-icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`,
  warning: `<svg class="toast-icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>`,
  info:    `<svg class="toast-icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`,
};
const TOAST_LABELS = { success: 'Berhasil', error: 'Kesalahan', warning: 'Peringatan', info: 'Info' };

/**
 * Tampilkan toast notifikasi di pojok kanan bawah layar.
 * @param {'success'|'error'|'warning'|'info'} type
 * @param {string} message - Teks pesan yang ditampilkan.
 * @param {number} [duration] - Durasi ms sebelum auto-dismiss (0 = tidak auto-dismiss).
 */
function showToast(type, message, duration) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  // Tentukan durasi default: error & warning tidak auto-dismiss, yang lain 4 detik
  const ms = (duration !== undefined) ? duration : (type === 'error' || type === 'warning' ? 0 : 4000);

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'alert');
  toast.setAttribute('aria-live', 'assertive');
  toast.setAttribute('aria-atomic', 'true');
  toast.innerHTML = `
    ${TOAST_ICONS[type] || TOAST_ICONS.info}
    <div class="toast-body">
      <span class="toast-label">${TOAST_LABELS[type] || type}</span>
      <span class="toast-message">${message}</span>
    </div>
    <button class="toast-dismiss" aria-label="Tutup notifikasi" tabindex="0">
      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    </button>`;

  const dismiss = () => {
    toast.classList.add('toast-closing');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
  };
  toast.querySelector('.toast-dismiss').addEventListener('click', dismiss);

  // Keyboard dismiss (Esc saat toast mendapat fokus)
  toast.addEventListener('keydown', (e) => { if (e.key === 'Escape') dismiss(); });

  container.appendChild(toast);

  if (ms > 0) setTimeout(dismiss, ms);
}

// ─── CONFIRM DIALOG ──────────────────────────────────────────
/**
 * Ganti window.confirm() dengan in-page dialog yang sesuai design system.
 * @param {string} title   - Judul singkat tindakan yang dikonfirmasi.
 * @param {string} body    - Deskripsi lengkap risiko/dampak tindakan.
 * @param {Function} onConfirm - Callback yang dijalankan jika user klik "Ya, Lanjutkan".
 */
function showConfirmDialog(title, body, onConfirm) {
  const overlay = document.getElementById('confirm-dialog-overlay');
  if (!overlay) return;

  const titleEl  = document.getElementById('confirm-dialog-title');
  const bodyEl   = document.getElementById('confirm-dialog-body');
  const confirmBtn = document.getElementById('confirm-dialog-confirm');
  const cancelBtn  = document.getElementById('confirm-dialog-cancel');

  if (titleEl)  titleEl.textContent = title;
  if (bodyEl)   bodyEl.textContent  = body;

  overlay.classList.remove('hidden');

  // Fokus ke tombol konfirmasi untuk aksesibilitas keyboard
  setTimeout(() => confirmBtn && confirmBtn.focus(), 50);

  const closeDialog = () => overlay.classList.add('hidden');

  // Bersihkan listener lama sebelum pasang baru (hindari double-fire)
  const newConfirmBtn = confirmBtn.cloneNode(true);
  const newCancelBtn  = cancelBtn.cloneNode(true);
  confirmBtn.parentNode.replaceChild(newConfirmBtn, confirmBtn);
  cancelBtn.parentNode.replaceChild(newCancelBtn, cancelBtn);

  newConfirmBtn.addEventListener('click', () => { closeDialog(); onConfirm(); });
  newCancelBtn.addEventListener('click', closeDialog);

  // Tutup dengan Esc
  const onKeyDown = (e) => {
    if (e.key === 'Escape') { closeDialog(); document.removeEventListener('keydown', onKeyDown); }
  };
  document.addEventListener('keydown', onKeyDown);
  // Cleanup listener saat dialog ditutup via tombol
  newConfirmBtn.addEventListener('click', () => document.removeEventListener('keydown', onKeyDown), { once: true });
  newCancelBtn.addEventListener('click',  () => document.removeEventListener('keydown', onKeyDown), { once: true });
}

// ─── INLINE MODAL ERROR ──────────────────────────────────────
/**
 * Tampilkan pesan error di dalam modal booking (inline, bukan toast).
 * Modal tetap terbuka dan input user tidak direset.
 * @param {string} message
 */
function showModalError(message) {
  const el = document.getElementById('modal-booking-error');
  if (!el) return;
  el.querySelector('.modal-error-text').textContent = message;
  el.classList.remove('hidden');
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function clearModalError() {
  const el = document.getElementById('modal-booking-error');
  if (el) el.classList.add('hidden');
}

// ─── HELPERS ─────────────────────────────────────────────────
/** Baca data user dari sessionStorage. Kembalikan null jika belum login. */
const getUser = () => {
  try { return JSON.parse(sessionStorage.getItem('user')); }
  catch { return null; }
};

/** Simpan data user ke sessionStorage. */
const saveUser = (userData) => sessionStorage.setItem('user', JSON.stringify(userData));

/** Hapus data user dari sessionStorage. */
const clearUser = () => sessionStorage.removeItem('user');

// ─── PAGE GUARD ───────────────────────────────────────────────
/**
 * Middleware frontend — dipanggil di awal setiap halaman dashboard.
 *
 * Aturan:
 *  - Halaman /dashboard  : wajib login, role boleh apa saja
 *  - Halaman /admin      : wajib login DAN role harus 'admin'
 *  - Jika tidak memenuhi : redirect ke /login atau /dashboard
 *
 * @param {'user'|'admin'} requiredRole - Role yang diizinkan di halaman ini.
 */
function guardPage(requiredRole) {
  const user = getUser();

  // Belum login sama sekali -> redirect ke /login
  if (!user) {
    window.location.replace('/login');
    return;
  }

  // Pelanggan mencoba buka halaman admin -> redirect ke /dashboard
  if (requiredRole === 'admin' && user.role !== 'admin') {
    window.location.replace('/dashboard');
    return;
  }

  // Semua aman — isi profil sidebar dari sessionStorage
  const nameEl  = document.getElementById('profile-name');
  const emailEl = document.getElementById('profile-email');
  if (nameEl)  nameEl.textContent  = user.nama_lengkap || user.email;
  if (emailEl) emailEl.textContent = user.email;
}

// ─── LOGOUT ───────────────────────────────────────────────────
/**
 * Hapus sesi dan redirect ke halaman login.
 * Dipanggil oleh tombol Logout di semua halaman dashboard.
 */
function handleLogout() {
  clearUser();
  window.location.replace('/login');
}

// ─── LOGIN ────────────────────────────────────────────────────
/**
 * Menangani submit form login di login.html.
 * @param {Event} event
 */
async function handleLogin(event) {
  event.preventDefault();

  const emailInput = document.getElementById('login-email');
  const passInput  = document.getElementById('login-password');
  const emailErr   = document.getElementById('login-email-err');
  const passErr    = document.getElementById('login-password-err');
  const serverErr  = document.getElementById('login-server-err');

  // Reset error state
  [emailInput, passInput].forEach(el => el && el.classList.remove('input-error'));
  [emailErr, passErr, serverErr].forEach(el => el && el.classList.add('hidden'));

  const email    = emailInput.value.trim();
  const password = passInput.value;

  // Validasi sisi klien
  let hasError = false;
  if (!email)    { emailInput.classList.add('input-error'); emailErr.classList.remove('hidden'); hasError = true; }
  if (!password) { passInput.classList.add('input-error');  passErr.classList.remove('hidden');  hasError = true; }
  if (hasError) return;

  const btn     = document.getElementById('login-btn');
  const btnText = document.getElementById('login-btn-text');
  btn.disabled      = true;
  btnText.textContent = 'Memverifikasi...';

  try {
    const res  = await fetch('/api/login', {
      method : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body   : JSON.stringify({ email, password }),
    });
    const json = await res.json();

    if (!res.ok) {
      serverErr.textContent = json.message || 'Email atau password salah.';
      serverErr.classList.remove('hidden');
      return;
    }

    // Simpan data user ke sessionStorage
    saveUser(json.data);

    // Redirect berdasarkan role
    window.location.href = json.data.role === 'admin' ? '/admin' : '/dashboard';
  } catch {
    serverErr.textContent = 'Tidak dapat terhubung ke server backend.';
    serverErr.classList.remove('hidden');
  } finally {
    btn.disabled        = false;
    btnText.textContent = 'Masuk ke Platform';
  }
}

// ─── REGISTER ─────────────────────────────────────────────────
/**
 * Menangani submit form registrasi di register.html.
 * @param {Event} event
 */
async function handleRegister(event) {
  event.preventDefault();

  const namaInput  = document.getElementById('reg-nama');
  const emailInput = document.getElementById('reg-email');
  const passInput  = document.getElementById('reg-password');
  const serverErr  = document.getElementById('reg-server-err');

  // Reset error state
  [namaInput, emailInput, passInput].forEach(el => el && el.classList.remove('input-error'));
  ['reg-nama-err', 'reg-email-err', 'reg-password-err'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });
  if (serverErr) serverErr.classList.add('hidden');

  const nama     = namaInput.value.trim();
  const email    = emailInput.value.trim();
  const password = passInput.value;

  // Validasi sisi klien
  let hasError = false;
  if (!nama)     { namaInput.classList.add('input-error');  document.getElementById('reg-nama-err').classList.remove('hidden');     hasError = true; }
  if (!email)    { emailInput.classList.add('input-error'); document.getElementById('reg-email-err').classList.remove('hidden');    hasError = true; }
  if (!password) { passInput.classList.add('input-error');  document.getElementById('reg-password-err').classList.remove('hidden'); hasError = true; }
  if (hasError) return;

  const btn     = document.getElementById('reg-btn');
  const btnText = document.getElementById('reg-btn-text');
  btn.disabled      = true;
  btnText.textContent = 'Mendaftarkan...';

  try {
    const res  = await fetch('/api/register', {
      method : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body   : JSON.stringify({ nama_lengkap: nama, email, password }),
    });
    const json = await res.json();

    if (!res.ok) {
      serverErr.textContent = json.message || 'Registrasi gagal.';
      serverErr.classList.remove('hidden');
      return;
    }

    // Sukses -> kembali ke halaman login
    window.location.href = '/login';
  } catch {
    serverErr.textContent = 'Tidak dapat terhubung ke server backend.';
    serverErr.classList.remove('hidden');
  } finally {
    btn.disabled        = false;
    btnText.textContent = 'Daftar Sekarang';
  }
}

// ─── CLOCK ───────────────────────────────────────────────────
function updateClock() {
  const el = document.getElementById('clock');
  if (el) el.textContent = new Date().toLocaleString('id-ID', { hour12: false });
}

// ─── TAB SWITCHER ─────────────────────────────────────────────
function switchTab(e, tabId) {
  if (e) e.preventDefault();
  document.querySelectorAll('.tab-page').forEach(p => p.classList.remove('active'));
  const target = document.getElementById(tabId);
  if (target) target.classList.add('active');
  document.querySelectorAll('.sidebar-link[data-tab]').forEach(link => {
    link.classList.toggle('active', link.dataset.tab === tabId);
  });

  // Muat ulang data riwayat setiap kali tab Riwayat Booking dibuka
  if (tabId === 'page-history') {
    loadRiwayatBooking();
  }

  // Pada layar mobile, tutup drawer otomatis setelah memilih menu
  if (window.innerWidth <= 900) {
    setNavigationDrawer(false);
  }
}

function setNavigationDrawer(open) {
  const drawer = document.getElementById('app-drawer');
  if (!drawer) return;

  const isDesktop = window.innerWidth > 900;
  if (isDesktop) {
    // Desktop: toggle body.sidebar-collapsed (sidebar visible by default)
    document.body.classList.toggle('sidebar-collapsed', !open);
  } else {
    // Mobile: toggle .active on the drawer (sidebar hidden by default)
    drawer.classList.toggle('active', open);
  }

  document.querySelectorAll('.hamburger-toggle').forEach(btn => {
    btn.setAttribute('aria-expanded', String(open));
  });
}

document.addEventListener('click', (event) => {
  const toggle = event.target.closest('.hamburger-toggle');
  if (toggle) {
    const isDesktop = window.innerWidth > 900;
    const isOpen = isDesktop
      ? !document.body.classList.contains('sidebar-collapsed')
      : document.getElementById('app-drawer')?.classList.contains('active') ?? false;
    setNavigationDrawer(!isOpen);
  }
});

// ─── CONSTANTS & SPORT SVG ICONS ──────────────────────────────
const PRICE_PER_HOUR = 50000;

const SPORT_SVGS = {
  futsal: `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m4.93 4.93 4.24 4.24"/><path d="m14.83 9.17 4.24-4.24"/><path d="m14.83 14.83 4.24 4.24"/><path d="m9.17 14.83-4.24 4.24"/><circle cx="12" cy="12" r="4"/></svg>`,
  basket: `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M4.93 4.93C8 8 16 8 19.07 4.93"/><path d="M4.93 19.07C8 16 16 16 19.07 19.07"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/></svg>`,
  badminton: `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m14 10 5.5-5.5a2.12 2.12 0 0 0-3-3L11 7"/><path d="m8 13-1.5 1.5a2.12 2.12 0 0 0 3 3L11 16"/><circle cx="6.5" cy="17.5" r="2.5"/><path d="m10 14 4-4"/></svg>`
};

/**
 * Metadata statis lapangan (fokus 1 unit: Lapangan A - Futsal Vinyl)
 */
const COURT_META = {
  1: { label: 'A', subtitle: 'Futsal Vinyl', sport: 'futsal' },
};

// Cache data lapangan dari API
let courts = [];
let activeCourt   = null;
let selectedHours = 1;
let bookingCount  = 0;

// ─── KPI ─────────────────────────────────────────────────────
function updateKPI() {
  const cards = document.querySelectorAll('#court-grid .court-card');
  let available = 0, occupied = 0;
  cards.forEach(card => {
    if (card.style.display === 'none') return;
    if (card.dataset.status === 'tersedia') available++;
    else occupied++;
  });
  const avEl = document.getElementById('kpi-available');
  const ocEl = document.getElementById('kpi-occupied');
  if (avEl) avEl.textContent = available;
  if (ocEl) ocEl.textContent = occupied;
}

// ─── CARD RENDERER (Option B: Hardcourt Blueprint & Clay) ────
const STATUS_ICON_READY = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>`;
const STATUS_ICON_OCCUPIED = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path stroke-linecap="round" stroke-linejoin="round" d="M12 7v5l3 2"/></svg>`;

/**
 * Merender kartu lapangan dengan pita header Hardcourt Navy, badan kertas terang
 * bergaris jadwal pertandingan, dan tombol booking lebar penuh.
 * @param {Object} court - Row dari GET /api/lapangan yang sudah di-merge dengan COURT_META.
 */
function renderCard(court) {
  const existing    = document.getElementById(`court-card-${court.id}`);
  const card        = existing || document.createElement('div');

  const isAvailable = court.status_realtime === 'tersedia';
  const statusKey   = isAvailable ? 'tersedia' : 'terpakai';
  const sportKey    = court.sport || court.kategori || 'futsal';
  const iconSvg     = SPORT_SVGS[sportKey] || SPORT_SVGS.futsal;
  const sportLabel  = RECEIPT_SPORT_LABEL[sportKey] || court.subtitle || sportKey;

  card.id               = `court-card-${court.id}`;
  card.className        = `court-card ${isAvailable ? 'available' : 'occupied'}`;
  card.dataset.status   = statusKey;
  card.dataset.nama     = `${court.name} ${court.subtitle}`.toLowerCase();
  card.dataset.kategori = court.kategori;

  card.innerHTML = `
    <div class="court-card-top">
      <div class="court-header-left">
        <span class="court-badge-letter">${court.label}</span>
        <div class="court-header-titles">
          <span class="court-sport-kicker">${escapeAdminHtml(sportLabel)}</span>
          <h3 class="court-name">${escapeAdminHtml(court.name)}</h3>
        </div>
      </div>
      <div class="court-sport-icon" aria-hidden="true">
        ${iconSvg}
      </div>
    </div>

    <div class="court-card-body">
      <div class="court-spec-table">
        <div class="court-spec-row">
          <span class="court-spec-label">Status Saat Ini</span>
          <span class="status-pill ${isAvailable ? 'ready' : 'occupied'}">
            ${isAvailable ? STATUS_ICON_READY : STATUS_ICON_OCCUPIED}
            <span class="status-pill-dot" aria-hidden="true"></span>
            <span>${isAvailable ? 'Tersedia' : 'Sedang Dipakai'}</span>
          </span>
        </div>
        <div class="court-spec-row">
          <span class="court-spec-label">Permukaan &amp; Kelas</span>
          <span class="court-subtitle">${escapeAdminHtml(court.subtitle)}</span>
        </div>
        <div class="court-spec-row">
          <span class="court-spec-label">Perangkat IoT</span>
          <span class="court-subtitle">ESP32 Node #1 (Lampu, PIR, Buzzer)</span>
        </div>
        <div class="court-spec-row">
          <span class="court-spec-label">Jam Operasional</span>
          <span class="court-hours">
            <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            <span>08.00 - 22.00 WIB</span>
          </span>
        </div>
        <div class="court-spec-row court-spec-rate-row">
          <span class="court-spec-label">Tarif Sewa</span>
          <div class="court-rate">
            Rp ${(court.harga_per_jam || PRICE_PER_HOUR).toLocaleString('id-ID')} <span>/ jam</span>
          </div>
        </div>
      </div>

      <div class="court-actions">
        ${isAvailable
          ? `<button type="button" class="btn-action-primary" onclick="openBookingModal(${court.id})">
               <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
               <span>Booking Sekarang</span>
             </button>`
          : `<button type="button" class="btn-action-disabled" disabled>
               ${STATUS_ICON_OCCUPIED}
               <span>Tidak Tersedia</span>
             </button>`
        }
      </div>
    </div>
  `;

  const grid = document.getElementById('court-grid');
  if (!existing && grid) grid.appendChild(card);
}

/**
 * Mengambil data lapangan dari GET /api/lapangan dan me-render ulang semua kartu.
 */
async function loadLapangan() {
  const grid = document.getElementById('court-grid');

  // Tampilkan skeleton loading hanya saat pemuatan pertama (ketika belum ada kartu)
  if (grid && grid.children.length === 0) {
    grid.innerHTML = `
      <div id="court-grid-loading" class="state-feedback-box">
        <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" fill="none" viewBox="0 0 24 24" stroke="currentColor" class="state-feedback-spinner" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/>
        </svg>
        <p class="state-feedback-title">Memuat data lapangan...</p>
      </div>`;
  }

  try {
    const response = await fetch('/api/lapangan');
    const json     = await response.json();
    if (!json.success) throw new Error(json.message);

    // Merge data DB dengan metadata statis
    courts = json.data.map(row => ({
      ...row,
      id      : row.id_lapangan,
      name    : row.nama_lapangan,
      ...(COURT_META[row.id_lapangan] || { label: String(row.id_lapangan), subtitle: row.kategori, sport: 'futsal' }),
    }));

    if (!grid) {
      // Halaman admin: sinkronisasi status relay & IoT
      syncAdminRelayCount(courts);
      return;
    }

    const loadingBox = document.getElementById('court-grid-loading');
    if (loadingBox) loadingBox.remove();

    courts.forEach(renderCard);
    applyFilter();
    syncAdminRelayCount(courts);
  } catch (err) {
    console.error('[loadLapangan] Error:', err.message);
    if (grid) {
      grid.innerHTML = `
        <div class="state-feedback-box state-feedback-error">
          <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
          </svg>
          <p class="state-feedback-title">Gagal memuat data lapangan. Periksa koneksi jaringan Anda.</p>
          <button type="button" onclick="loadLapangan()" class="btn-action-outline state-retry-btn">
            ↻ Coba Lagi
          </button>
        </div>`;
    }
  }
}

// ─── SEARCH & FILTER ─────────────────────────────────────────
function applyFilter() {
  const searchEl   = document.getElementById('search-input');
  const filterEl   = document.getElementById('filter-kategori');
  const keyword    = searchEl  ? searchEl.value.trim().toLowerCase()  : '';
  const kategori   = filterEl  ? filterEl.value.toLowerCase()         : '';

  let visibleCount = 0;
  document.querySelectorAll('#court-grid .court-card').forEach(card => {
    const matchNama     = !keyword  || card.dataset.nama.includes(keyword);
    const matchKategori = !kategori || card.dataset.kategori === kategori;
    const isVisible     = Boolean(matchNama && matchKategori);
    card.style.display  = isVisible ? '' : 'none';
    if (isVisible) visibleCount++;
  });

  const grid = document.getElementById('court-grid');
  if (grid && courts.length > 0) {
    let emptyFilterEl = document.getElementById('court-filter-empty');
    if (visibleCount === 0) {
      if (!emptyFilterEl) {
        emptyFilterEl = document.createElement('div');
        emptyFilterEl.id = 'court-filter-empty';
        emptyFilterEl.className = 'state-feedback-box';
        emptyFilterEl.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 104.5 12a7.5 7.5 0 0012.15 4.65z"/>
          </svg>
          <p class="state-feedback-title">Tidak ada lapangan yang cocok dengan pencarian atau filter ini.</p>
        `;
        grid.appendChild(emptyFilterEl);
      }
    } else if (emptyFilterEl) {
      emptyFilterEl.remove();
    }
  }

  updateKPI();
}

// ─── JADWAL TERPESAN HARI INI (LAPANGAN A) ───────────────────
/**
 * Memuat daftar jadwal terpesan pada Lapangan A untuk hari ini dari GET /api/jadwal-aktif.
 * Memiliki state loading, empty, dan error sesuai pedoman UI.
 */
async function loadJadwalLapangan() {
  const listEl  = document.getElementById('today-schedule-list');
  const badgeEl = document.getElementById('schedule-count-badge');
  if (!listEl) return;

  if (listEl.children.length === 0) {
    listEl.innerHTML = `
      <div class="schedule-state-box">
        <p class="schedule-state-title">Memuat jadwal Lapangan A hari ini...</p>
      </div>`;
  }

  try {
    const response = await fetch('/api/jadwal-aktif');
    const json     = await response.json();
    if (!response.ok || !json.success) {
      throw new Error(json.message || 'Gagal memuat jadwal.');
    }

    const rows = Array.isArray(json.data) ? json.data : [];
    const activeOrUpcomingCount = rows.filter(r => r.status_sesi !== 'selesai').length;
    if (badgeEl) {
      badgeEl.textContent = `${activeOrUpcomingCount} Sesi Aktif`;
    }

    if (rows.length === 0) {
      listEl.innerHTML = `
        <div class="schedule-state-box schedule-state-empty">
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>
          </svg>
          <p class="schedule-state-title">Belum ada jadwal terpesan hari ini</p>
          <p class="schedule-state-desc">Seluruh jam operasional (08.00 - 22.00 WIB) pada Lapangan A masih kosong dan siap dipesan.</p>
        </div>`;
      return;
    }

    listEl.innerHTML = rows.map(item => {
      const jamMulai   = formatReceiptTime(item.waktu_mulai).replace(' WIB', '');
      const jamSelesai = formatReceiptTime(item.waktu_selesai);
      const tglLabel   = formatReceiptDate(item.waktu_mulai);
      const isRunning  = item.status_sesi === 'berjalan';
      const isUpcoming = item.status_sesi === 'terjadwal';

      let pillClass = 'status-pill status-pill-muted';
      let pillLabel = 'Selesai';
      let pillIcon  = STATUS_ICON_READY;

      if (isRunning) {
        pillClass = 'status-pill occupied';
        pillLabel = 'Sedang Berjalan';
        pillIcon  = STATUS_ICON_OCCUPIED;
      } else if (isUpcoming) {
        pillClass = 'status-pill status-pill-session';
        pillLabel = 'Terjadwal';
        pillIcon  = STATUS_ICON_OCCUPIED;
      }

      return `
        <div class="schedule-slot-item ${isRunning ? 'is-running' : ''}">
          <div class="schedule-slot-main">
            <div class="schedule-slot-time">${escapeAdminHtml(jamMulai)} - ${escapeAdminHtml(jamSelesai)}</div>
            <div class="schedule-slot-meta">
              <span>${escapeAdminHtml(tglLabel)}</span>
              <span>•</span>
              <span>Durasi ${escapeAdminHtml(item.durasi_jam)} menit</span>
            </div>
          </div>
          <span class="${pillClass}">
            ${pillIcon}
            <span class="status-pill-dot" aria-hidden="true"></span>
            <span>${pillLabel}</span>
          </span>
        </div>
      `;
    }).join('');
  } catch (err) {
    console.error('[loadJadwalLapangan] Error:', err.message);
    listEl.innerHTML = `
      <div class="schedule-state-box schedule-state-error">
        <p class="schedule-state-title">Gagal memuat jadwal hari ini</p>
        <p class="schedule-state-desc">Periksa koneksi server lalu muat ulang jadwal.</p>
        <button type="button" onclick="loadJadwalLapangan()" class="btn-action-outline state-retry-btn">
          Muat Ulang Jadwal
        </button>
      </div>`;
  }
}

// ─── MODAL HELPERS ───────────────────────────────────────────
function showStep(stepId) {
  ['step-form', 'step-loading', 'step-success'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', id !== stepId);
  });
}

function openBookingModal(courtId) {
  activeCourt   = courts.find(c => c.id === courtId);
  if (!activeCourt) return;
  selectedHours = 1;
  document.getElementById('form-court-name').textContent =
    `${activeCourt.name} (${activeCourt.subtitle})`;
  
  // Isi default dan batas minimum datetime-local.
  // min diset 2 menit ke belakang agar menit yang sedang berjalan tidak
  // langsung diblokir oleh browser (sesuai grace period 2 menit di backend).
  // Default value selalu menit saat ini (bukan mundur), sehingga picker
  // membuka di waktu yang wajar. Nilai min direset setiap kali modal dibuka
  // agar tidak basi kalau modal dibiarkan terbuka beberapa menit.
  const dtInput = document.getElementById('input-waktu-mulai');
  if (dtInput) {
    const now     = new Date();
    const minTime = new Date(now.getTime() - 2 * 60 * 1000); // now − 2 menit
    const toLocalStr = (d) => {
      const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
      return local.toISOString().slice(0, 16); // "YYYY-MM-DDTHH:mm"
    };
    dtInput.min = toLocalStr(minTime);
    if (!dtInput.value) dtInput.value = toLocalStr(now);
  }

  updateDurationUI(1);
  showStep('step-form');
  document.getElementById('modal-overlay').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
  document.body.style.overflow = '';
  activeCourt = null;
  clearModalError();
}

// ─── DURATION SELECTOR ───────────────────────────────────────
function updateDurationUI(hours) {
  selectedHours = hours;
  const rate = activeCourt ? (activeCourt.harga_per_jam || PRICE_PER_HOUR) : PRICE_PER_HOUR;
  const total = hours * rate;
  document.getElementById('price-display').textContent =
    `Rp ${total.toLocaleString('id-ID')}`;
  document.querySelectorAll('.duration-btn').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.val) === hours);
  });
}

// ─── PAYMENT FLOW ────────────────────────────────────────────
/**
 * Validasi input waktu pemesanan sebelum memproses pembayaran:
 *  1. Tanggal tidak boleh sudah lewat (hari kemarin/sebelumnya).
 *  2. Jam mulai tidak boleh mundur dari waktu sekarang (toleransi 2 menit).
 *  3. Jam mulai dan selesai wajib berada dalam jam operasional (08.00 - 22.00 WIB).
 * @returns {string|null} Pesan error jika tidak valid, atau null jika valid.
 */
function validateBookingScheduleInput() {
  const dtInput = document.getElementById('input-waktu-mulai');
  if (!dtInput || !dtInput.value) {
    return 'Silakan pilih tanggal dan waktu mulai main terlebih dahulu.';
  }

  const mulaiDate = new Date(dtInput.value.replace(' ', 'T'));
  if (isNaN(mulaiDate.getTime())) {
    return 'Format tanggal dan waktu mulai tidak valid.';
  }

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const mulaiDayStart = new Date(mulaiDate.getFullYear(), mulaiDate.getMonth(), mulaiDate.getDate());

  // 1. Tanggal sudah lewat (misal hari ini tgl 26, pesan tgl 25)
  if (mulaiDayStart < todayStart) {
    return 'Tanggal pemesanan sudah terlewat. Silakan pilih tanggal hari ini atau tanggal berikutnya.';
  }

  // 2. Jam mundur pada hari ini (misal sekarang 14.00, pesan 13.00)
  const gracePeriodMs = 2 * 60 * 1000;
  if (mulaiDate < new Date(now.getTime() - gracePeriodMs)) {
    return 'Waktu mulai tidak boleh mundur atau sudah terlewat. Silakan pilih jam yang akan datang.';
  }

  // 3. Jam operasional 08.00 - 22.00 WIB
  const startMinutes = mulaiDate.getHours() * 60 + mulaiDate.getMinutes();
  const OPEN_MINUTES  = 8 * 60;  // 08:00
  const CLOSE_MINUTES = 22 * 60; // 22:00

  if (startMinutes < OPEN_MINUTES || startMinutes >= CLOSE_MINUTES) {
    return 'Di luar jam operasional. Pemesanan Lapangan A hanya dibuka pukul 08.00 hingga 22.00 WIB.';
  }

  return null;
}

/**
 * Memulai animasi progress pembayaran lalu memanggil submitBookingToAPI().
 */
function proceedPayment() {
  if (!activeCourt) return;
  clearModalError();

  const validationError = validateBookingScheduleInput();
  if (validationError) {
    showModalError(validationError);
    return;
  }

  showStep('step-loading');

  const fill = document.getElementById('loading-fill');
  if (fill) fill.style.width = '0%';

  let progress = 0;
  const interval = setInterval(() => {
    progress += 4;
    if (fill) fill.style.width = `${Math.min(progress, 100)}%`;
    if (progress >= 90) {
      clearInterval(interval);
      submitBookingToAPI();
    }
  }, 40);
}

/**
 * Mengirim data booking ke POST /api/booking.
 */
async function submitBookingToAPI() {
  if (!activeCourt) return;

  const user = getUser();
  if (!user) return;

  // Baca input waktu dari datetime-local (format: "YYYY-MM-DDTHH:mm") lalu
  // normalisasi menjadi "YYYY-MM-DD HH:mm:ss" agar MySQL menerimanya dengan benar.
  const dtInput = document.getElementById('input-waktu-mulai');
  let waktu_mulai;
  if (dtInput && dtInput.value) {
    // datetime-local menghasilkan "YYYY-MM-DDTHH:mm" — ganti T dengan spasi
    waktu_mulai = dtInput.value.replace('T', ' ') + ':00';
  } else {
    const now = new Date();
    waktu_mulai = new Date(now.getTime() - (now.getTimezoneOffset() * 60000)).toISOString().slice(0, 19).replace('T', ' ');
  }

  try {
    const response = await fetch('/api/booking', {
      method : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body   : JSON.stringify({
        id_user    : user.id_user,
        id_lapangan: activeCourt.id,
        waktu_mulai,
        durasi_jam : selectedHours,
      }),
    });

    const json = await response.json();

    if (!response.ok || !json.success) {
      throw new Error(json.message || 'Booking gagal.');
    }

    const fill = document.getElementById('loading-fill');
    if (fill) fill.style.width = '100%';

    setTimeout(() => showSuccess(json.data), 300);
  } catch (err) {
    console.error('[Booking] Error:', err.message);
    // Tampilkan error inline di dalam modal — modal tetap terbuka, input tidak direset
    showModalError(err.message);
    showStep('step-form');
  }
}

/**
 * Menampilkan step sukses: bukti pembayaran + Kode Booking (QR referensi).
 * @param {Object} bookingData - Objek dari API: { id_booking, qr_token, ... }
 */
function showSuccess(bookingData) {
  if (!activeCourt) return;

  const code = bookingData ? (bookingData.qr_token || bookingData.id_booking) : `BK-${Date.now()}`;
  const codeEl = document.getElementById('access-code');
  if (codeEl) codeEl.textContent = code;

  const canvas = document.getElementById('qr-canvas');
  if (canvas) drawQR(canvas, code);

  const user = getUser();
  fillReceipt(RECEIPT_IDS_SUKSES, {
    id_booking       : bookingData ? bookingData.id_booking : code,
    pelanggan        : user ? (user.nama_lengkap || user.email) : '',
    lapangan         : activeCourt.name,
    kategori         : activeCourt.kategori || activeCourt.sport,
    waktu_mulai      : bookingData ? bookingData.waktu_mulai : '',
    waktu_selesai    : bookingData ? bookingData.waktu_selesai : '',
    durasi_jam       : bookingData ? bookingData.durasi_jam : selectedHours,
    total_harga      : bookingData ? bookingData.total_harga : null,
    status_pembayaran: bookingData ? bookingData.status_pembayaran : 'success',
    waktu_bayar      : null, // respons booking tidak membawa waktu bayar → baris disembunyikan
  });

  showStep('step-success');

  // Refresh status lapangan, jadwal hari ini, dan riwayat
  loadLapangan();
  loadJadwalLapangan();
  loadRiwayatBooking();
}

// ─── BUKTI PEMBAYARAN: helper format & pengisi ────────────────
const RECEIPT_IDS_SUKSES = { status: 'sukses-status', idBooking: 'sukses-id-booking', pelanggan: 'sukses-nama-pelanggan', lapangan: 'sukses-nama-lapangan', olahraga: 'sukses-olahraga', tanggal: 'sukses-tanggal', mulai: 'sukses-jam-mulai', selesai: 'sukses-jam-selesai', durasi: 'sukses-durasi', total: 'sukses-total', bayarRow: 'sukses-row-bayar', bayar: 'sukses-waktu-bayar' };
// tiket-jadwal dipertahankan sebagai id baris "Tanggal"
const RECEIPT_IDS_TIKET  = { status: 'tiket-status', idBooking: 'tiket-id-booking', pelanggan: 'tiket-nama-pelanggan', lapangan: 'tiket-nama-lapangan', olahraga: 'tiket-olahraga', tanggal: 'tiket-jadwal', mulai: 'tiket-jam-mulai', selesai: 'tiket-jam-selesai', durasi: 'tiket-durasi', total: 'tiket-total', bayarRow: 'tiket-row-bayar', bayar: 'tiket-waktu-bayar' };

const RECEIPT_SPORT_LABEL = { futsal: 'Futsal', basket: 'Bola Basket', badminton: 'Bulu Tangkis' };
const RECEIPT_ICON_PAID = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>';
const RECEIPT_ICON_PENDING = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>';

/** Pecah "YYYY-MM-DD HH:MM:SS" (WIB dari server) tanpa konversi zona waktu. */
function parseWibParts(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(value || ''));
  return m ? { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]), h: m[4], mi: m[5] } : null;
}
function formatReceiptDate(value) {
  const p = parseWibParts(value);
  if (!p) return '-';
  return new Date(p.y, p.mo - 1, p.d).toLocaleDateString('id-ID', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
}
function formatReceiptTime(value) {
  const p = parseWibParts(value);
  return p ? `${p.h}:${p.mi} WIB` : '-';
}

/**
 * Isi lembar bukti pembayaran.
 * @param {Object} ids - peta id elemen (RECEIPT_IDS_*).
 * @param {Object} d   - { id_booking, pelanggan, lapangan, kategori, waktu_mulai, waktu_selesai,
 *                         durasi_jam, total_harga, status_pembayaran, waktu_bayar }
 */
function fillReceipt(ids, d) {
  const set = (key, text) => {
    const el = document.getElementById(ids[key]);
    if (el) el.textContent = text;
  };
  set('idBooking', d.id_booking || '-');
  set('pelanggan', d.pelanggan || '-');
  set('lapangan', d.lapangan || '-');
  set('olahraga', RECEIPT_SPORT_LABEL[d.kategori] || d.kategori || '-');
  set('tanggal', formatReceiptDate(d.waktu_mulai));
  set('mulai', formatReceiptTime(d.waktu_mulai));
  set('selesai', formatReceiptTime(d.waktu_selesai));
  set('durasi', d.durasi_jam ? `${d.durasi_jam} Jam` : '-');
  set('total', d.total_harga == null ? '-' : `Rp ${Number(d.total_harga).toLocaleString('id-ID')}`);

  // Status pembayaran: ikon + teks (bukan hanya warna)
  const statusEl = document.getElementById(ids.status);
  if (statusEl) {
    const paid = d.status_pembayaran === 'success';
    statusEl.classList.toggle('pending', !paid);
    statusEl.innerHTML = `${paid ? RECEIPT_ICON_PAID : RECEIPT_ICON_PENDING}<span>${paid ? 'Lunas' : 'Menunggu Pembayaran'}</span>`;
  }

  // Waktu pembayaran hanya tampil jika datanya ada
  const bayarRow = document.getElementById(ids.bayarRow);
  const p = parseWibParts(d.waktu_bayar);
  if (bayarRow) bayarRow.style.display = p ? '' : 'none';
  if (p) set('bayar', `${formatReceiptDate(d.waktu_bayar)}, ${formatReceiptTime(d.waktu_bayar)}`);
}

// Cache baris riwayat agar bukti pembayaran bisa menampilkan data lengkap
const riwayatCache = {};

// ─── BOOKING HISTORY (dari API) ──────────────────────────────
async function loadRiwayatBooking() {
  const user = getUser();
  if (!user) return;

  try {
    const response = await fetch(`/api/history/${user.id_user}`);
    const json     = await response.json();

    if (!response.ok || !json.success) {
      throw new Error(json.message || 'Gagal mengambil riwayat.');
    }

    const rows  = json.data;
    const tbody = document.getElementById('history-tbody');
    if (!tbody) return;

    const scrollContainer = tbody.closest('.table-responsive');
    const prevScrollTop   = scrollContainer ? scrollContainer.scrollTop : 0;

    tbody.innerHTML = '';

    if (rows.length === 0) {
      tbody.innerHTML = `
        <tr id="history-empty-row">
          <td colspan="6" class="empty-state-cell">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/></svg>
            <p class="font-bold text-foreground">Belum ada riwayat booking</p>
            <p class="text-xs text-muted">Lakukan pemesanan pertama Anda melalui halaman Daftar Lapangan.</p>
          </td>
        </tr>`;
    } else {
      rows.forEach(row => {
        riwayatCache[row.id_booking] = row;
        const jadwal = new Date(row.waktu_mulai).toLocaleString('id-ID', {
          day: '2-digit', month: 'short', year: 'numeric',
          hour: '2-digit', minute: '2-digit', hour12: false,
        });

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td class="cell-booking-id">${escapeAdminHtml(row.id_booking)}</td>
          <td class="font-bold text-foreground">${escapeAdminHtml(row.nama_lapangan)}</td>
          <td class="font-mono text-xs">${jadwal}</td>
          <td>${row.durasi_jam} Jam</td>
          <td>
            <span class="status-pill ready">
              ${STATUS_ICON_READY}
              <span class="status-pill-dot" aria-hidden="true"></span>
              <span>Lunas</span>
            </span>
          </td>
          <td>
            <button
              type="button"
              onclick="bukaTiket('${escapeAdminHtml(row.id_booking)}', '${escapeAdminHtml(row.nama_lapangan)}', '${escapeAdminHtml(row.waktu_mulai)}', '${row.durasi_jam}')"
              class="btn-view-ticket">
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 7h.01"/><path d="M17 7h.01"/><path d="M7 17h.01"/><path d="M17 17h.01"/></svg>
              <span>Lihat Bukti Pembayaran</span>
            </button>
          </td>
        `;
        tbody.appendChild(tr);
      });
    }

    if (scrollContainer) {
      scrollContainer.scrollTop = prevScrollTop;
    }

    bookingCount = rows.length;
    const badge  = document.getElementById('history-count');
    if (badge) badge.textContent = `${bookingCount} Transaksi`;
  } catch (err) {
    console.error('[History] Error:', err.message);
    const tbody = document.getElementById('history-tbody');
    if (tbody) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="empty-state-cell" style="color:var(--status-occupied-text)">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
            </svg>
            <p style="font-weight:700;margin-bottom:0.25rem">Gagal memuat riwayat booking</p>
            <p style="font-size:0.8rem;color:var(--text-muted)">Terjadi kesalahan saat mengambil data. Coba muat ulang halaman.</p>
          </td>
        </tr>`;
    }
  }
}

// ─── MODAL BUKTI PEMBAYARAN ──────────────────────────────────
function bukaTiket(id, lapangan, waktu, durasi) {
  // Data lengkap dari cache riwayat; fallback ke argumen lama jika cache kosong
  const row  = riwayatCache[id] || {};
  const user = getUser();

  fillReceipt(RECEIPT_IDS_TIKET, {
    id_booking       : id,
    pelanggan        : user ? (user.nama_lengkap || user.email) : '',
    lapangan         : row.nama_lapangan || lapangan,
    kategori         : row.kategori,
    waktu_mulai      : row.waktu_mulai || waktu,
    waktu_selesai    : row.waktu_selesai,
    durasi_jam       : row.durasi_jam || durasi,
    total_harga      : row.total_harga,
    status_pembayaran: row.status_pembayaran,
    waktu_bayar      : row.created_at, // status 'success' langsung saat booking dibuat → created_at = waktu bayar
  });

  const codeEl = document.getElementById('tiket-kode-booking');
  if (codeEl) codeEl.textContent = id;

  const canvas = document.getElementById('qrcode-tiket');
  if (canvas) drawQR(canvas, id);

  const modal = document.getElementById('modal-tiket');
  if (modal) modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function tutupModalTiket() {
  const modal = document.getElementById('modal-tiket');
  if (modal) modal.classList.add('hidden');
  document.body.style.overflow = '';
}

// ─── HIGH-CONTRAST PROCEDURAL QR GENERATOR ───────────────────
function drawQR(canvas, seed) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const SIZE = canvas.width || 180;
  const MODS = 21;
  const MOD = SIZE / MODS;

  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, SIZE, SIZE);

  let hash = 0;
  const str = String(seed || '');
  for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  function nextBit() {
    hash ^= hash << 13; hash ^= hash >> 17; hash ^= hash << 5;
    return (hash >>> 0) % 2;
  }

  ctx.fillStyle = '#000000';
  for (let r = 0; r < MODS; r++) {
    for (let c = 0; c < MODS; c++) {
      if ((r < 8 && c < 8) || (r < 8 && c >= MODS - 8) || (r >= MODS - 8 && c < 8)) continue;
      if (nextBit()) ctx.fillRect(Math.round(c * MOD), Math.round(r * MOD), Math.ceil(MOD), Math.ceil(MOD));
    }
  }

  [[0, 0], [0, MODS - 7], [MODS - 7, 0]].forEach(([row, col]) => drawFinder(ctx, col * MOD, row * MOD, MOD));

  for (let i = 8; i < MODS - 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#000000' : '#ffffff';
    ctx.fillRect(Math.round(i * MOD), Math.round(6 * MOD), Math.ceil(MOD), Math.ceil(MOD));
    ctx.fillRect(Math.round(6 * MOD), Math.round(i * MOD), Math.ceil(MOD), Math.ceil(MOD));
  }
}

function drawFinder(ctx, x, y, mod) {
  const s = mod * 7;
  ctx.fillStyle = '#000000'; ctx.fillRect(Math.round(x), Math.round(y), Math.round(s), Math.round(s));
  ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(x + mod), Math.round(y + mod), Math.round(mod * 5), Math.round(mod * 5));
  ctx.fillStyle = '#000000'; ctx.fillRect(Math.round(x + mod * 2), Math.round(y + mod * 2), Math.round(mod * 3), Math.round(mod * 3));
}

// ─── ADMIN DASHBOARD SYNC & PIR CONTROLS ───────────────────────
/**
 * Memperbarui status panel IoT di dashboard admin.
 * @param {Array} lapanganData - Data lapangan dari API.
 */
// ─── STATE PIR DAN INTRUSION ALERT ─────────────────────────
// ID alert aktif yang sedang ditampilkan, untuk dismiss ke backend
let activeIntrusionAlertIds = [];

// Lapangan yang sedang dalam kondisi intrusi (set of id_lapangan numbers)
let intruderCourts = new Set();

// Simpan setting PIR tersimpan dari database untuk Lapangan A ({ 1: true/false })
// agar tidak tertimpa oleh state sementara saat lapangan sedang dipakai sewa.
const savedPirSettings = { 1: true };

const INTRUDER_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" aria-hidden="true" style="flex-shrink:0"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>`;
const PIR_PAUSE_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2" aria-hidden="true" style="flex-shrink:0"><path stroke-linecap="round" stroke-linejoin="round" d="M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`;
const PIR_SHIELD_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.3" aria-hidden="true" style="flex-shrink:0"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/></svg>`;
const PIR_OFF_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2" aria-hidden="true" style="flex-shrink:0"><circle cx="12" cy="12" r="9"/><line x1="8" y1="12" x2="16" y2="12"/></svg>`;
const LAMP_ON_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.4" aria-hidden="true" style="flex-shrink:0"><path stroke-linecap="round" stroke-linejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>`;
const LAMP_OFF_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2" aria-hidden="true" style="flex-shrink:0"><circle cx="12" cy="12" r="8"/><line x1="9" y1="12" x2="15" y2="12"/></svg>`;
const BUZZER_ACTIVE_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.4" aria-hidden="true" style="flex-shrink:0;vertical-align:-1px;margin-right:3px"><path stroke-linecap="round" stroke-linejoin="round" d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"/></svg>`;
const BUZZER_MUTE_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2" aria-hidden="true" style="flex-shrink:0;vertical-align:-1px;margin-right:3px"><path stroke-linecap="round" stroke-linejoin="round" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"/><line x1="17" y1="9" x2="22" y2="14"/><line x1="22" y1="9" x2="17" y2="14"/></svg>`;

/**
 * Cek apakah sebuah lapangan sedang dipakai (sewa berjalan) berdasarkan data real-time terakhir.
 * @param {number} courtId
 * @returns {boolean}
 */
function isCourtCurrentlyInUse(courtId) {
  const court = courts.find(c => Number(c.id || c.id_lapangan) === Number(courtId));
  return Boolean(court && court.status_realtime === 'terpakai');
}

/**
 * Render tampilan "Status Gerak", switch "Sensor Anti-Penyusup", dan sublabel-nya
 * untuk satu lapangan berdasarkan:
 *  1. Apakah lapangan sedang dipakai (`isCourtCurrentlyInUse(courtId)`).
 *  2. Apakah lapangan sedang berstatus intrusi (`intruderCourts.has(courtId)`).
 *  3. Setting PIR admin yang tersimpan (`savedPirSettings[courtId]`).
 * Tidak mengubah database dan tidak mengirim MQTT.
 * @param {number} courtId
 * @param {boolean} [forceOccupied] - Opsional: override status terpakai.
 */
function renderCourtPirUI(courtId, forceOccupied) {
  const id         = Number(courtId);
  const isOccupied = forceOccupied !== undefined ? forceOccupied : isCourtCurrentlyInUse(id);
  const toggle     = document.getElementById(`pir-toggle-${id}`);
  const label      = document.getElementById(`pir-label-${id}`);
  const pirEl      = document.getElementById(`iot-pir-${id}`);
  const card       = document.getElementById(`court-iot-card-${id}`);

  // 1. Jika lapangan sedang dipakai: kunci switch ke OFF, tampilkan "Nonaktif (Sewa Berjalan)"
  //    dan pastikan tidak ada highlight merah intrusi pada lapangan ini.
  if (isOccupied) {
    if (intruderCourts.has(id)) {
      intruderCourts.delete(id);
    }
    if (card) card.classList.remove('court-intruder');

    if (toggle) {
      toggle.checked  = false;
      toggle.disabled = true;
    }
    if (label) {
      label.innerHTML = `${PIR_PAUSE_ICON_SVG} <span>Nonaktif (Sewa Berjalan)</span>`;
    }
    if (pirEl) {
      pirEl.className         = 'status-pill status-pill-session';
      pirEl.style.background  = '';
      pirEl.style.borderColor = '';
      pirEl.style.color       = '';
      pirEl.innerHTML         = `${PIR_PAUSE_ICON_SVG}<span>Nonaktif (Sewa Berjalan)</span>`;
    }
    return;
  }

  // 2. Lapangan tidak sedang dipakai → pulihkan switch sesuai setting admin yang tersimpan
  const isSavedOn = savedPirSettings[id] !== false;
  if (toggle) {
    toggle.disabled = false;
    toggle.checked  = isSavedOn;
  }
  if (label) {
    label.innerHTML = isSavedOn
      ? `${PIR_SHIELD_ICON_SVG} <span>Siaga (Anti-Penyusup)</span>`
      : `${PIR_OFF_ICON_SVG} <span>Nonaktif</span>`;
  }

  // Jika lapangan ini sedang ditandai intrusi, pertahankan badge solid merah "PENYUSUP TERDETEKSI"
  if (intruderCourts.has(id)) {
    if (card) card.classList.add('court-intruder');
    if (pirEl) {
      pirEl.className         = 'status-pill occupied status-pill-alert';
      pirEl.style.background  = '';
      pirEl.style.borderColor = '';
      pirEl.style.color       = '';
      pirEl.innerHTML         = `${INTRUDER_ICON_SVG}<span>PENYUSUP TERDETEKSI</span>`;
    }
    return;
  }

  if (pirEl) {
    if (!isSavedOn) {
      pirEl.className         = 'status-pill status-pill-muted';
      pirEl.style.background  = '';
      pirEl.style.borderColor = '';
      pirEl.style.color       = '';
      pirEl.innerHTML         = `${PIR_OFF_ICON_SVG}<span>Nonaktif</span>`;
    } else {
      pirEl.style.background  = '';
      pirEl.style.borderColor = '';
      pirEl.style.color       = '';
      pirEl.className         = 'status-pill ready';
      pirEl.innerHTML         = `${PIR_SHIELD_ICON_SVG}<span class="status-pill-dot" aria-hidden="true"></span><span>Siaga (Anti-Penyusup)</span>`;
    }
  }
}

/**
 * Tandai satu atau lebih kartu lapangan sebagai status intrusi.
 * Lapangan yang sedang dipakai (sewa berjalan) diabaikan agar tidak pernah menampilkan intrusi.
 * @param {number[]} lapanganIds - Array id_lapangan yang harus di-highlight.
 */
function markIntruderCourts(lapanganIds) {
  lapanganIds.forEach(rawId => {
    const id = Number(rawId);
    if (isCourtCurrentlyInUse(id)) return;
    intruderCourts.add(id);
    renderCourtPirUI(id, false);
  });
}

/**
 * Hapus highlight intrusi dari semua atau subset kartu lapangan.
 * Pulihkan teks PIR status sesuai state toggle masing-masing lapangan.
 * @param {number[]} [lapanganIds] - Kosongkan untuk bersihkan semua.
 */
function clearIntruderCourts(lapanganIds) {
  const ids = lapanganIds || [...intruderCourts];
  ids.forEach(rawId => {
    const id = Number(rawId);
    intruderCourts.delete(id);
    const card = document.getElementById(`court-iot-card-${id}`);
    if (card) card.classList.remove('court-intruder');
    renderCourtPirUI(id);
  });
}

/**
 * Perbarui tampilan kartu IoT admin berdasarkan data lapangan dan mode PIR.
 * Dipanggil setiap kali data lapangan di-poll.
 */
function syncAdminRelayCount(lapanganData) {
  const data = lapanganData || courts;
  let relayOn = 0;

  data.forEach((court, idx) => {
    const i = Number(court.id || court.id_lapangan || (idx + 1));
    const isOccupied = court.status_realtime === 'terpakai';

    const statusEl = document.getElementById(`iot-status-${i}`);
    if (statusEl) {
      statusEl.className = `status-pill ${isOccupied ? 'occupied' : 'ready'}`;
      statusEl.innerHTML = `${isOccupied ? STATUS_ICON_OCCUPIED : STATUS_ICON_READY}<span class="status-pill-dot" aria-hidden="true"></span><span>${isOccupied ? 'Dipakai' : 'Tersedia'}</span>`;
    }

    const lampEl = document.getElementById(`iot-relay-${i}`);
    if (lampEl) {
      lampEl.className = `status-pill ${isOccupied ? 'ready' : 'status-pill-muted'}`;
      lampEl.innerHTML = `${isOccupied ? LAMP_ON_ICON_SVG : LAMP_OFF_ICON_SVG}<span class="status-pill-dot" aria-hidden="true"></span><span>${isOccupied ? 'ON' : 'OFF'}</span>`;
    }

    renderCourtPirUI(i, isOccupied);

    if (isOccupied) relayOn++;
  });

  // Jika setelah sinkronisasi tidak ada lagi lapangan yang berstatus intrusi, sembunyikan banner
  if (intruderCourts.size === 0) {
    const banner = document.getElementById('intrusion-alert-banner');
    if (banner && !banner.classList.contains('hidden')) {
      banner.classList.add('hidden');
      banner.style.display = 'none';
    }
  }

  const relayCount = document.getElementById('admin-relay-count');
  if (relayCount) relayCount.textContent = relayOn;
}

/**
 * Muat state PIR tersimpan dari backend dan sinkronisasi ke toggle switch.
 * Dipanggil saat halaman admin pertama kali dimuat dan secara berkala.
 */
async function loadPirState() {
  try {
    const response = await fetch('/api/admin/pir');
    const json = await response.json();
    if (!json.success) return;
    json.data.forEach(row => {
      const id = Number(row.id_lapangan);
      savedPirSettings[id] = row.mode === 'ENABLED';
      renderCourtPirUI(id);
    });
  } catch (err) {
    console.error('[PIR] Gagal memuat state PIR:', err.message);
  }
}

/**
 * Handle perubahan toggle PIR switch oleh admin.
 * Mengirim perubahan ke backend → backend simpan ke DB dan publish MQTT ke ESP32.
 * @param {number} courtId
 * @param {boolean} isChecked
 */
window.handlePirToggle = function(courtId, isChecked) {
  const id = Number(courtId);
  // Abaikan jika lapangan sedang dipakai (seharusnya switch sudah disabled)
  if (isCourtCurrentlyInUse(id)) {
    renderCourtPirUI(id, true);
    return;
  }

  const mode = isChecked ? 'ENABLED' : 'DISABLED';
  savedPirSettings[id] = Boolean(isChecked);
  renderCourtPirUI(id, false);

  // Kirim ke backend (non-blocking — toggle sudah berubah di UI)
  const user = getUser();
  if (!user) return;
  fetch('/api/admin/pir', {
    method : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body   : JSON.stringify({ id_lapangan: courtId, mode, id_user: user.id_user }),
  })
    .then(r => r.json())
    .then(json => {
      if (!json.success) {
        showToast('warning', json.message || 'Mode PIR diubah tapi perintah MQTT belum terkirim.');
      }
    })
    .catch(err => {
      console.error('[PIR Toggle] Error:', err.message);
      showToast('error', 'Gagal mengirim perubahan mode PIR ke server.');
    });
};

/**
 * Perbarui UI switch alarm buzzer untuk satu lapangan.
 * @param {number} courtId - ID Lapangan (1..4)
 * @param {boolean} isActive - True jika alarm aktif/berbunyi, false jika diam.
 */
function updateCourtBuzzerUI(courtId, isActive) {
  const toggle = document.getElementById(`buzzer-toggle-${courtId}`);
  const label  = document.getElementById(`buzzer-label-${courtId}`);
  const box    = document.getElementById(`buzzer-box-${courtId}`);

  if (toggle) {
    toggle.checked = Boolean(isActive);
    // Ketika tidak ada alarm aktif, sakelar di-disable
    toggle.disabled = !isActive;
  }

  if (label) {
    label.innerHTML = isActive
      ? `${BUZZER_ACTIVE_ICON_SVG}<span>Bunyi (Aktif)</span>`
      : `${BUZZER_MUTE_ICON_SVG}<span>Diam</span>`;
  }

  if (box) {
    if (isActive) {
      box.classList.add('buzzer-active');
    } else {
      box.classList.remove('buzzer-active');
    }
  }
}

/**
 * Polling status alarm buzzer dari backend setiap 5 detik.
 * Menjaga state switch buzzer tetap sinkron jika alarm aktif dari PIR atau auto-expire.
 */
async function pollAlarmState() {
  try {
    const response = await fetch('/api/admin/alarm');
    const json = await response.json();
    if (!json.success || !Array.isArray(json.data)) return;

    json.data.forEach(court => {
      updateCourtBuzzerUI(court.id_lapangan, court.alarm_active);
    });
  } catch (err) {
    console.error('[Alarm Poll] Error:', err.message);
  }
}

/**
 * Perbarui dua indikator koneksi MQTT di dashboard admin:
 *  - KPI "Status Koneksi MQTT"  (#mqtt-kpi-value + #mqtt-kpi-note)
 *  - Pill sidebar "Broker MQTT" (#mqtt-sidebar-pill, #mqtt-sidebar-icon, #mqtt-sidebar-text)
 * @param {'connected'|'disconnected'} state
 * @param {string} [note] - Catatan singkat di bawah KPI (mis. server tidak terjangkau).
 */
const MQTT_ICON_OK = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>';
const MQTT_ICON_OFF = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 18L18 6M6 6l12 12"/></svg>';

function updateMqttIndicators(state, note) {
  const kpi     = document.getElementById('mqtt-kpi-value');
  const kpiNote = document.getElementById('mqtt-kpi-note');
  const pill    = document.getElementById('mqtt-sidebar-pill');
  const icon    = document.getElementById('mqtt-sidebar-icon');
  const text    = document.getElementById('mqtt-sidebar-text');

  const connected = state === 'connected';

  if (kpi) {
    kpi.className = `kpi-num kpi-status-value ${connected ? 'ready' : 'occupied'}`;
    kpi.innerHTML = `${connected ? MQTT_ICON_OK : MQTT_ICON_OFF}<span>${connected ? 'TERHUBUNG' : 'TERPUTUS'}</span>`;
  }
  if (kpiNote) {
    kpiNote.textContent = connected ? '' : (note || 'Backend tidak terhubung ke broker');
  }
  if (pill) {
    pill.classList.remove('is-checking');
    pill.classList.toggle('is-offline', !connected);
  }
  if (icon) {
    icon.classList.add('has-icon');
    icon.innerHTML = connected ? MQTT_ICON_OK : MQTT_ICON_OFF;
  }
  if (text) {
    text.textContent = connected ? 'Broker MQTT Terhubung' : 'Broker MQTT Terputus';
  }
}

/**
 * Polling status koneksi MQTT backend (GET /api/admin/status) setiap 5 detik.
 * Jika request gagal / timeout (server tidak terjangkau) → tampil TERPUTUS.
 */
async function pollMqttStatus() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch('/api/admin/status', { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = await response.json();
    updateMqttIndicators(json.mqtt_connected === true ? 'connected' : 'disconnected');
  } catch (err) {
    console.error('[MQTT Status Poll] Error:', err.message);
    updateMqttIndicators('disconnected', 'Server tidak terjangkau');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Perbarui pill "Gateway Lapangan" di sidebar halaman pelanggan
 * (#gateway-pill, #gateway-icon, #gateway-text).
 * @param {'connected'|'disconnected'} state
 */
function updateCustomerGatewayPill(state) {
  const pill = document.getElementById('gateway-pill');
  const icon = document.getElementById('gateway-icon');
  const text = document.getElementById('gateway-text');

  const connected = state === 'connected';

  if (pill) {
    pill.classList.remove('is-checking');
    pill.classList.toggle('is-offline', !connected);
  }
  if (icon) {
    icon.classList.add('has-icon');
    icon.innerHTML = connected ? MQTT_ICON_OK : MQTT_ICON_OFF;
  }
  if (text) {
    text.textContent = connected ? 'Gateway Lapangan Aktif' : 'Gateway Terputus';
  }
}

/**
 * Polling status gateway pelanggan (GET /api/status) setiap 5 detik.
 * Jika tidak terhubung atau server tidak terjangkau → tampil "Gateway Terputus".
 */
async function pollCustomerGatewayStatus() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch('/api/status', { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = await response.json();
    updateCustomerGatewayPill(json.mqtt_connected === true ? 'connected' : 'disconnected');
  } catch (err) {
    console.error('[Customer Gateway Poll] Error:', err.message);
    updateCustomerGatewayPill('disconnected');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Handle perubahan toggle sakelar Buzzer oleh admin (hanya bisa diubah dari ON ke OFF).
 * @param {number} courtId
 * @param {boolean} isChecked
 */
window.handleBuzzerToggle = function(courtId, isChecked) {
  // Hanya proses jika sakelar dimatikan (ON -> OFF)
  if (isChecked) {
    updateCourtBuzzerUI(courtId, true);
    return;
  }

  const user = getUser();
  if (!user) {
    showToast('error', 'Sesi login tidak valid. Silakan login kembali.');
    updateCourtBuzzerUI(courtId, true);
    return;
  }

  // Tampilkan feedback loading/transisi sementara
  const toggle = document.getElementById(`buzzer-toggle-${courtId}`);
  if (toggle) toggle.disabled = true;

  fetch('/api/admin/buzzer', {
    method : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body   : JSON.stringify({
      id_user    : user.id_user,
      id_lapangan: courtId,
      state      : 'OFF',
    }),
  })
    .then(r => r.json())
    .then(json => {
      if (json.success) {
        // Matikan buzzer UI
        updateCourtBuzzerUI(courtId, false);
        // Hapus highlight merah lapangan jika ada
        clearIntruderCourts([courtId]);

        // Sembunyikan banner jika tidak ada penyusup lain
        if (intruderCourts.size === 0) {
          const banner = document.getElementById('intrusion-alert-banner');
          if (banner) {
            banner.classList.add('hidden');
            banner.style.display = 'none';
          }
        }

        showToast('success', json.message || 'Alarm buzzer berhasil dimatikan.');
      } else {
        // Revert switch ke ON dan aktifkan kembali
        updateCourtBuzzerUI(courtId, true);
        showToast('error', json.message || 'Gagal mematikan alarm buzzer.');
      }
    })
    .catch(err => {
      console.error('[Buzzer Toggle] Error:', err.message);
      // Revert switch ke ON jika request gagal
      updateCourtBuzzerUI(courtId, true);
      showToast('error', 'Gagal mematikan alarm buzzer. Periksa koneksi backend.');
    });
};

/**
 * Poll alert intrusi dari backend setiap 5 detik.
 * Jika ada alert baru yang belum di-dismiss, tampilkan banner.
 */
async function pollIntrusionAlerts() {
  try {
    const response = await fetch('/api/admin/intrusion-alerts');
    const json = await response.json();
    if (!json.success) return;

    // Abaikan alert pada lapangan yang saat ini sedang dipakai (sewa berjalan)
    const alerts = (json.data || []).filter(a => !isCourtCurrentlyInUse(a.id_lapangan));
    if (alerts.length === 0) return;

    // Simpan ID alert aktif agar dismiss bisa melapor ke backend
    activeIntrusionAlertIds = alerts.map(a => a.id);

    // Highlight semua kartu lapangan yang terdampak
    const alertLapanganIds = alerts.map(a => a.id_lapangan);
    markIntruderCourts(alertLapanganIds);

    // Tampilkan pesan dari alert terbaru di banner
    const latest = alerts[0];
    const desc = document.getElementById('intrusion-alert-desc') || document.getElementById('alert-detail');
    if (desc) {
      desc.innerHTML = `Sensor PIR mendeteksi pergerakan pada <strong>${escapeAdminHtml(latest.nama_lapangan)}</strong> di luar jadwal booking resmi. Lampu lapangan terkunci OFF, status keamanan dinaikkan ke level kritis.`;
    }

    const banner = document.getElementById('intrusion-alert-banner');
    if (banner) {
      banner.classList.remove('hidden');
      banner.style.display = '';
      banner.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  } catch (err) {
    console.error('[Intrusion Poll] Error:', err.message);
  }
}

/**
 * Tutup banner peringatan intrusi dan dismiss semua alert aktif ke backend.
 */
window.dismissIntrusionAlert = function() {
  const banner = document.getElementById('intrusion-alert-banner');
  if (banner) {
    banner.classList.add('hidden');
    banner.style.display = 'none';
  }

  // Hapus highlight dari semua kartu lapangan
  clearIntruderCourts();

  // Dismiss semua alert aktif ke backend
  activeIntrusionAlertIds.forEach(id => {
    fetch(`/api/admin/intrusion-alerts/${id}/dismiss`, { method: 'POST' })
      .catch(err => console.error('[Dismiss Alert] Error:', err.message));
  });
  activeIntrusionAlertIds = [];
};

function escapeAdminHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}

function formatAdminDate(value) {
  if (!value) return '-';
  const normalized = String(value).replace('T', ' ').slice(0, 16);
  return normalized;
}

async function loadAdminReservations() {
  const tbody = document.getElementById('tabel-admin-riwayat');
  if (!tbody) return;
  const scrollContainer = tbody.closest('.table-responsive');
  const prevScrollTop   = scrollContainer ? scrollContainer.scrollTop : 0;
  try {
    const response = await fetch('/api/admin/reservasi');
    const json = await response.json();
    if (!response.ok || !json.success) throw new Error(json.message || 'Gagal memuat transaksi.');
    const rows = json.data || [];
    const countBadge = document.getElementById('admin-history-count');
    if (countBadge) countBadge.textContent = `${rows.length} Transaksi`;

    tbody.innerHTML = rows.length ? rows.map(row => {
      const sesi = row.status_sesi || (row.status_reservasi === 'aktif' ? 'berjalan' : 'selesai');
      const isRunning  = sesi === 'berjalan';
      const isUpcoming = sesi === 'terjadwal';

      let pillClass = 'status-pill ready';
      let pillIcon  = STATUS_ICON_READY;
      let pillText  = 'Selesai';

      if (isRunning) {
        pillClass = 'status-pill occupied';
        pillIcon  = STATUS_ICON_OCCUPIED;
        pillText  = 'Sedang Berjalan';
      } else if (isUpcoming) {
        pillClass = 'status-pill status-pill-session';
        pillIcon  = STATUS_ICON_OCCUPIED;
        pillText  = 'Terjadwal';
      }

      const actionCell = isRunning
        ? `<button type="button" class="btn-admin-stop admin-stop-btn" data-booking-id="${escapeAdminHtml(row.id_booking)}">Stop Sesi</button>`
        : isUpcoming
          ? `<span class="text-xs text-muted">Belum Mulai</span>`
          : `<span class="text-muted">-</span>`;

      return `<tr>
        <td class="cell-booking-id">${escapeAdminHtml(row.id_booking)}</td>
        <td class="font-bold text-foreground">${escapeAdminHtml(row.nama_lengkap)}</td>
        <td>${escapeAdminHtml(row.nama_lapangan)}</td>
        <td class="font-mono text-xs">${escapeAdminHtml(formatAdminDate(row.waktu_mulai))}</td>
        <td>${escapeAdminHtml(row.durasi_jam)} jam</td>
        <td>
          <span class="${pillClass}">
            ${pillIcon}
            <span class="status-pill-dot" aria-hidden="true"></span>
            <span>${pillText}</span>
          </span>
        </td>
        <td>${actionCell}</td>
      </tr>`;
    }).join('') : `<tr id="admin-empty-row"><td colspan="7" class="empty-state-cell"><p class="font-bold text-foreground">Belum ada transaksi reservasi</p><p class="text-xs text-muted">Data transaksi dari pelanggan akan tampil di sini.</p></td></tr>`;
    if (scrollContainer) {
      scrollContainer.scrollTop = prevScrollTop;
    }
  } catch (error) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state-cell text-error">${escapeAdminHtml(error.message)}</td></tr>`;
  }
}

async function stopAdminReservation(idBooking, button) {
  showConfirmDialog(
    `Akhiri Sesi Booking`,
    `Akhiri booking ${idBooking} dan reset perangkat lapangan? Tindakan ini tidak dapat dibatalkan.`,
    async () => {
      button.disabled = true;
      try {
        const response = await fetch(`/api/admin/reservasi/${encodeURIComponent(idBooking)}/stop`, { method: 'POST' });
        const json = await response.json();
        if (!response.ok && response.status !== 202) throw new Error(json.message || 'Gagal menghentikan booking.');
        if (response.status === 202) showToast('warning', json.message);
        else showToast('success', json.message || 'Sesi berhasil diakhiri.');
        await loadAdminReservations();
        await loadLapangan();
      } catch (error) {
        showToast('error', error.message);
        button.disabled = false;
      }
    }
  );
}

document.addEventListener('click', event => {
  const button = event.target.closest('.admin-stop-btn');
  if (button) stopAdminReservation(button.dataset.bookingId, button);
});

// ─── PAGE INIT (DOMContentLoaded) ────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  const path = window.location.pathname;

  // ── /login ───────────────────────────────────────────────
  if (path === '/login' || path === '/login.html') {
    const user = getUser();
    if (user) {
      window.location.replace(user.role === 'admin' ? '/admin' : '/dashboard');
    }
    return;
  }

  // ── /register ────────────────────────────────────────────
  if (path === '/register' || path === '/register.html') {
    const user = getUser();
    if (user) {
      window.location.replace(user.role === 'admin' ? '/admin' : '/dashboard');
    }
    return;
  }

  // ── /dashboard (Pelanggan) ────────────────────────────────
  if (path === '/dashboard' || path === '/dashboard-user.html') {
    guardPage('user');

    const btnBayar = document.getElementById('btn-proceed-payment');
    if (btnBayar) btnBayar.addEventListener('click', proceedPayment);

    // Jalankan jam
    setInterval(updateClock, 1000);
    updateClock();

    // Tidak ada elemen 'input-tanggal-mulai' — default datetime-modal diisi di openBookingModal()

    // Modal backdrop click
    const modalOverlay = document.getElementById('modal-overlay');
    if (modalOverlay) {
      modalOverlay.addEventListener('click', function (e) {
        if (e.target === this) closeModal();
      });
    }

    // Duration buttons
    const durationGrid = document.getElementById('duration-grid');
    if (durationGrid) {
      durationGrid.addEventListener('click', e => {
        const btn = e.target.closest('.duration-btn');
        if (btn) updateDurationUI(Number(btn.dataset.val));
      });
    }

    // Search & filter
    const searchInput = document.getElementById('search-input');
    if (searchInput) searchInput.addEventListener('input', applyFilter);
    const filterKategori = document.getElementById('filter-kategori');
    if (filterKategori) filterKategori.addEventListener('change', applyFilter);

    // Backdrop click untuk menutup modal tiket
    const modalTiket = document.getElementById('modal-tiket');
    if (modalTiket) {
      modalTiket.addEventListener('click', function (e) {
        if (e.target === this) tutupModalTiket();
      });
    }

    // Polling data lapangan, jadwal aktif hari ini, & riwayat
    loadLapangan();
    loadJadwalLapangan();
    setInterval(() => {
      loadLapangan();
      loadJadwalLapangan();
    }, 15_000);
    loadRiwayatBooking();

    // Poll status gateway lapangan setiap 5 detik
    pollCustomerGatewayStatus();
    setInterval(pollCustomerGatewayStatus, 5_000);

    return;
  }

  // ── /admin (Admin) ────────────────────────────────────────
  if (path === '/admin' || path === '/dashboard-admin.html') {
    guardPage('admin');

    // Jalankan jam
    setInterval(updateClock, 1000);
    updateClock();

    // Muat state PIR dari backend dan sinkronisasi ke toggle (juga ikut di-poll)
    loadPirState();
    setInterval(loadPirState, 10_000);

    // Polling status IoT & riwayat reservasi admin
    loadLapangan();
    setInterval(loadLapangan, 10_000);
    loadAdminReservations();
    setInterval(loadAdminReservations, 15_000);

    // Poll alert intrusi setiap 5 detik
    pollIntrusionAlerts();
    setInterval(pollIntrusionAlerts, 5_000);

    // Poll state alarm buzzer setiap 5 detik
    pollAlarmState();
    setInterval(pollAlarmState, 5_000);

    // Poll status koneksi MQTT backend setiap 5 detik
    pollMqttStatus();
    setInterval(pollMqttStatus, 5_000);

    return;
  }
});
