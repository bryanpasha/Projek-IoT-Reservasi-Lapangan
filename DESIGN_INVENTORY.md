# DESIGN_INVENTORY.md — SportSync IoT Smart Court Arena

Dokumen ini menjadi daftar periksa (checklist) wajib selama dan sesudah perombakan tampilan (visual redesign). Semua halaman, komponen, aksi pengguna, serta seluruh `id`, `class`, `data-*`, dan fungsi global yang dipakai `script.js` **wajib dipertahankan 100%** tanpa mengubah perilaku bisnis, endpoint API, topik/payload MQTT, maupun kode backend.

---

## Bagian 1: Inventaris Fitur, Halaman, Komponen, dan Aksi Pengguna

### 1. Halaman Login (`login.html` / `/login`)
- **Komponen:**
  - Header merek (logo mark, judul `SPORTSYNC`, sub-label platform).
  - Judul halaman & deskripsi singkat.
  - Form Login (`#login-form`) dengan input Email (`#login-email`) dan Kata Sandi (`#login-password`).
  - Pesan error validasi per-field (`#login-email-err`, `#login-password-err`) dan pesan error dari server (`#login-server-err`).
  - Tombol submit (`#login-btn` dengan teks `#login-btn-text`).
  - Tautan menuju halaman registrasi (`/register`).
- **Aksi & Perilaku:**
  - Saat halaman dibuka: jika `sessionStorage` sudah berisi user, otomatis redirect ke `/admin` (untuk role `admin`) atau `/dashboard` (untuk role `user`).
  - Submit form (`handleLogin(event)`): validasi input kosong (menambah class `.input-error` dan menampilkan pesan error), kirim `POST /api/login`, simpan respons ke `sessionStorage`, dan redirect sesuai role.

### 2. Halaman Registrasi Pelanggan (`register.html` / `/register`)
- **Komponen:**
  - Header merek, judul halaman & deskripsi singkat.
  - Form Registrasi (`#register-form`) dengan input Nama Lengkap (`#reg-nama`), Alamat Email (`#reg-email`), dan Kata Sandi (`#reg-password`).
  - Pesan error validasi per-field (`#reg-nama-err`, `#reg-email-err`, `#reg-password-err`) dan error server (`#reg-server-err`).
  - Tombol submit (`#reg-btn` dengan teks `#reg-btn-text`).
  - Tautan kembali ke halaman login (`/login`).
- **Aksi & Perilaku:**
  - Saat halaman dibuka: jika sudah login, otomatis redirect ke `/admin` atau `/dashboard`.
  - Submit form (`handleRegister(event)`): validasi input kosong, kirim `POST /api/register`, dan redirect ke `/login` saat berhasil.

### 3. Dashboard Pelanggan (`dashboard-user.html` / `/dashboard`)
- **A. Top Bar & Sidebar Navigasi (`#app-drawer`):**
  - Tombol hamburger toggle (`.hamburger-toggle`) di top bar dan tombol tutup di dalam drawer.
  - Brand link menuju `/dashboard`.
  - Jam server lokal real-time (`#clock`, diperbarui setiap 1 detik).
  - Menu navigasi tab:
    - **Daftar Lapangan** (`data-tab="page-home"`, `onclick="switchTab(event,'page-home')"`).
    - **Riwayat Booking** (`data-tab="page-history"`, `onclick="switchTab(event,'page-history')"`).
    - **Bantuan Pengelola** (tautan eksternal WhatsApp `https://wa.me/628123456789`, `target="_blank"`).
  - Indikator **Status Gateway Lapangan** (`#gateway-pill`, `#gateway-icon`, `#gateway-text`):
    - State awal netral: `"Memeriksa..."` (`.is-checking`).
    - Polling `GET /api/status` setiap 5 detik: hijau + ikon centang `"Gateway Lapangan Aktif"` saat terhubung; merah + ikon silang `"Gateway Terputus"` (`.is-offline`) saat terputus atau server tidak terjangkau.
  - Kartu profil pengguna (`#profile-name`, `#profile-email`) dan tombol **Keluar Akun** (`onclick="handleLogout()"`).
- **B. Tab 1 — Beranda / Daftar Lapangan (`#page-home`):**
  - Hero header dengan judul dan penjelasan bahwa lampu lapangan menyala otomatis pada jam mulai yang dipesan.
  - Ringkasan KPI: jumlah **Lapangan Tersedia** (`#kpi-available`) dan **Sedang Digunakan** (`#kpi-occupied`), terhitung otomatis dari kartu lapangan yang sedang tampil.
  - Panel Pencarian & Filter:
    - Input pencarian teks nama/cabang lapangan (`#search-input`).
    - Dropdown filter kategori cabang olahraga (`#filter-kategori`: Semua, `futsal`, `basket`, `badminton`).
  - Grid Daftar Lapangan (`#court-grid`):
    - State loading (`#court-grid-loading`), state error + tombol Coba Lagi (`onclick="loadLapangan()"`).
    - 4 Kartu Lapangan (`#court-card-1` s/d `#court-card-4`) yang di-render oleh `renderCard(court)` dan di-poll setiap 15 detik (`loadLapangan()`): kode lapangan (A/B/C/D), ikon cabang olahraga SVG, nama & subjudul lapangan, jam operasional, badge status (`Tersedia` / `Sedang Dipakai`), tarif per jam (`Rp ... / jam`), dan tombol **Booking Sekarang** (`onclick="openBookingModal(id)"`) atau tombol nonaktif **Tidak Tersedia**.
  - Footer halaman.
- **C. Tab 2 — Riwayat Booking Pelanggan (`#page-history`):**
  - Header kartu data dengan judul, subjudul, dan badge penghitung jumlah transaksi (`#history-count`).
  - Tabel riwayat (`#history-tbody`) dengan 6 kolom: ID Booking, Lapangan, Jadwal Main, Durasi, Status Pembayaran, Aksi.
  - State kosong (`#history-empty-row`) dan state gagal memuat.
  - Tombol **Lihat Bukti Pembayaran** pada setiap baris (`onclick="bukaTiket(id_booking, nama_lapangan, waktu_mulai, durasi_jam)"`).
- **D. Modal 1 — Form Booking, Proses Pembayaran, & Bukti Pembayaran Sukses (`#modal-overlay` / `#modal-box`):**
  - **Step 1 (`#step-form`):**
    - Nama lapangan terpilih (`#form-court-name`).
    - Input waktu mulai (`#input-waktu-mulai`, `type="datetime-local"`).
    - Pemilih durasi 1–4 jam (`#duration-grid` berisi `.duration-btn[data-val="1..4"]`).
    - Kotak ringkasan total biaya (`#price-display`).
    - Kotak pesan error inline (`#modal-booking-error` dengan `.modal-error-text`) yang tidak mereset input saat booking ditolak.
    - Tombol Batalkan (`onclick="closeModal()"`) dan tombol **Lanjut Pembayaran →** (`#btn-proceed-payment`).
  - **Step 2 (`#step-loading`):**
    - Animasi progress bar konfirmasi pembayaran (`#loading-fill`) sebelum mengirim `POST /api/booking`.
  - **Step 3 (`#step-success` — Bukti Pembayaran Baru):**
    - Lembar struk Bukti Pembayaran: status pembayaran dengan ikon + teks (`#sukses-status`), ID Booking (`#sukses-id-booking`), Nama Pelanggan (`#sukses-nama-pelanggan`), Lapangan (`#sukses-nama-lapangan`), Cabang Olahraga (`#sukses-olahraga`), Tanggal (`#sukses-tanggal`), Jam Mulai (`#sukses-jam-mulai`), Jam Selesai (`#sukses-jam-selesai`), Durasi (`#sukses-durasi`), baris Waktu Pembayaran opsional (`#sukses-row-bayar`, `#sukses-waktu-bayar`), Total Pembayaran (`#sukses-total`), QR Code referensi (`#qr-canvas`) berlabel **Kode Booking**, dan teks kode (`#access-code`).
    - Kotak informasi otomasi lampu lapangan (`.iot-notice-box`) dan tombol Selesai & Tutup (`onclick="closeModal()"`).
- **E. Modal 2 — Bukti Pembayaran dari Riwayat (`#modal-tiket`):**
  - Lembar struk Bukti Pembayaran: status pembayaran (`#tiket-status`), ID Booking (`#tiket-id-booking`), Nama Pelanggan (`#tiket-nama-pelanggan`), Lapangan (`#tiket-nama-lapangan`), Cabang Olahraga (`#tiket-olahraga`), Tanggal (`#tiket-jadwal`), Jam Mulai (`#tiket-jam-mulai`), Jam Selesai (`#tiket-jam-selesai`), Durasi (`#tiket-durasi`), baris Waktu Pembayaran (`#tiket-row-bayar`, `#tiket-waktu-bayar`), Total Pembayaran (`#tiket-total`), QR Code referensi (`#qrcode-tiket`) berlabel **Kode Booking**, dan teks kode (`#tiket-kode-booking`).
  - Tombol tutup (`onclick="tutupModalTiket()"`), klik backdrop untuk tutup.
- **F. Toast Container (`#toast-container`).**

### 4. Dashboard Admin (`dashboard-admin.html` / `/admin`)
- **A. Top Bar & Sidebar Navigasi (`#app-drawer`):**
  - Hamburger toggle (`.hamburger-toggle`), brand link `/admin`, jam server (`#clock`).
  - Menu navigasi tab:
    - **Monitor IoT Lapangan** (`data-tab="page-admin"`, `onclick="switchTab(event,'page-admin')"`).
    - **Semua Transaksi** (`data-tab="page-admin-history"`, `onclick="switchTab(event,'page-admin-history')"`).
  - Pill sidebar **Status Broker MQTT** (`#mqtt-sidebar-pill`, `#mqtt-sidebar-icon`, `#mqtt-sidebar-text`):
    - State awal netral `"Memeriksa broker MQTT..."` (`.is-checking`), di-poll setiap 5 detik ke `GET /api/admin/status`.
    - Terhubung: hijau + ikon centang `"Broker MQTT Terhubung"`.
    - Terputus: merah + ikon silang `"Broker MQTT Terputus"` (`.is-offline`).
  - Profil admin (`#profile-name`, `#profile-email`) dan tombol **Keluar Admin** (`onclick="handleLogout()"`).
- **B. Tab 1 — Monitor IoT Lapangan (`#page-admin`):**
  - **Banner Peringatan Intrusi (`#intrusion-alert-banner`):**
    - Tampil otomatis saat `pollIntrusionAlerts()` menemukan alert belum di-dismiss atau saat tombol demo diklik.
    - Menampilkan deskripsi detail lapangan (`#intrusion-alert-desc`) dan tombol **Abaikan / Tutup** (`onclick="dismissIntrusionAlert()"`).
  - **Hero Header Admin.**
  - **Kartu KPI Admin:**
    - **Status Koneksi MQTT**: nilai utama (`#mqtt-kpi-value`, awal `"Memeriksa..."`, lalu `"TERHUBUNG"` hijau + ikon centang atau `"TERPUTUS"` merah + ikon silang) dan catatan subteks (`#mqtt-kpi-note`, mis. `"Server tidak terjangkau"`).
    - **Total Lampu Lapangan ON**: angka jumlah relay aktif (`#admin-relay-count`).
  - **Header Panel Kontrol & Tombol Demo:**
    - Tombol **Uji Simulasi Peringatan Intrusi** (`onclick="triggerIntrusionSimulasi()"`): merotasi simulasi intrusi A→B→C→D (melewati lapangan yang sedang dipakai) secara visual di browser tanpa mengirim pesan MQTT ke perangkat.
  - **4 Kartu Kontrol IoT Lapangan (`#court-iot-card-1` s/d `#court-iot-card-4`):**
    - Nama lapangan & subjudul kategori.
    - Badge Status Lapangan (`#iot-status-1..4`: `Tersedia` / `Dipakai`).
    - Badge Status Relay Lampu (`#iot-relay-1..4`: `OFF` / `ON`).
    - Badge Status Gerak PIR (`#iot-pir-1..4`):
      - Saat lapangan tersedia & PIR ON: `"Siaga (Anti-Penyusup)"` (hijau).
      - Saat lapangan tersedia & PIR dimatikan manual oleh admin: `"Nonaktif"` (netral).
      - Saat lapangan sedang dipakai sewa: `"Nonaktif (Sewa Berjalan)"` (netral + ikon pause, tidak menulis ke DB/MQTT).
      - Saat penyusup terdeteksi (dan lapangan tidak dipakai): `"PENYUSUP TERDETEKSI"` (merah + ikon peringatan) disertai highlight merah pada kartu (`.court-intruder`).
    - Sakelar **Sensor Anti-Penyusup (PIR)** (`#pir-toggle-1..4`, `onchange="handlePirToggle(1..4, this.checked)"`, sublabel `#pir-label-1..4`):
      - Mengirim `POST /api/admin/pir` saat diubah oleh admin.
      - Saat lapangan sedang dipakai sewa: otomatis tampil OFF dan `disabled` dengan sublabel `"Nonaktif (Sewa Berjalan)"`, lalu kembali ke pengaturan tersimpan admin setelah sesi berakhir.
    - Sakelar **Alarm Buzzer** (`#buzzer-box-1..4`, `#buzzer-toggle-1..4`, `onchange="handleBuzzerToggle(1..4, this.checked)"`, sublabel `#buzzer-label-1..4`):
      - Di-poll setiap 5 detik dari `GET /api/admin/alarm`.
      - Saat tidak ada alarm aktif: posisi OFF, `disabled`, sublabel `"Diam"`.
      - Saat alarm aktif: kotak memiliki class `.buzzer-active`, posisi ON, `enabled`, sublabel `"Bunyi (Aktif)"`.
      - Saat digeser dari ON ke OFF oleh admin: memanggil `POST /api/admin/buzzer`, mematikan highlight merah lapangan, menampilkan toast sukses (atau mengembalikan sakelar ke ON + toast error bila gagal).
- **C. Tab 2 — Semua Transaksi Reservasi (`#page-admin-history`):**
  - Header kartu dengan judul dan badge total transaksi (`#admin-history-count`).
  - Tabel transaksi (`#tabel-admin-riwayat`, baris kosong `#admin-empty-row`) dengan 7 kolom: ID Booking, Nama Pemesan, Lapangan, Waktu Mulai, Durasi, Status (`Aktif` / `Selesai`), dan Aksi Kontrol.
  - Tombol **Stop Sesi** (`.admin-stop-btn[data-booking-id="..."]`) pada reservasi yang masih aktif.
- **D. Dialog Konfirmasi In-Page (`#confirm-dialog-overlay`):**
  - Judul (`#confirm-dialog-title`), isi pesan (`#confirm-dialog-body`), tombol Batalkan (`#confirm-dialog-cancel`), dan tombol Ya, Lanjutkan (`#confirm-dialog-confirm`). Mendukung tombol `Escape`.
- **E. Sistem Toast Notifikasi (`#toast-container`):**
  - Mendukung tipe `success`, `error`, `warning`, dan `info`, lengkap dengan ikon SVG, label tipe, pesan, tombol tutup (`.toast-dismiss`), dan keyboard `Escape`.

---

## Bagian 2: Daftar Hook DOM yang Wajib Dipertahankan untuk `script.js`

### A. Element IDs (`id="..."`)

1. **Umum (Pelanggan & Admin):**
   - `clock`, `app-drawer`, `app-view`, `profile-name`, `profile-email`, `toast-container`
2. **Halaman Login (`login.html`):**
   - `login-form`, `login-email`, `login-password`, `login-email-err`, `login-password-err`, `login-server-err`, `login-btn`, `login-btn-text`
3. **Halaman Registrasi (`register.html`):**
   - `register-form`, `reg-nama`, `reg-email`, `reg-password`, `reg-nama-err`, `reg-email-err`, `reg-password-err`, `reg-server-err`, `reg-btn`, `reg-btn-text`
4. **Dashboard Pelanggan (`dashboard-user.html`):**
   - Navigasi & Status Gateway: `page-home`, `page-history`, `gateway-pill`, `gateway-icon`, `gateway-text`
   - Katalog & Filter: `kpi-available`, `kpi-occupied`, `search-input`, `filter-kategori`, `court-grid`, `court-grid-loading`, `court-card-1`, `court-card-2`, `court-card-3`, `court-card-4`
   - Riwayat Pelanggan: `history-count`, `history-tbody`, `history-empty-row`
   - Modal Booking & Pembayaran: `modal-overlay`, `modal-box`, `modal-booking-title`, `step-form`, `step-loading`, `step-success`, `form-court-name`, `input-waktu-mulai`, `duration-grid`, `price-display`, `modal-booking-error`, `btn-proceed-payment`, `loading-fill`
   - Struk Bukti Pembayaran (Step Sukses): `sukses-status`, `sukses-id-booking`, `sukses-nama-pelanggan`, `sukses-nama-lapangan`, `sukses-olahraga`, `sukses-tanggal`, `sukses-jam-mulai`, `sukses-jam-selesai`, `sukses-durasi`, `sukses-row-bayar`, `sukses-waktu-bayar`, `sukses-total`, `qr-canvas`, `access-code`
   - Modal Bukti Pembayaran (Dari Riwayat): `modal-tiket`, `modal-ticket-title`, `tiket-status`, `tiket-id-booking`, `tiket-nama-pelanggan`, `tiket-nama-lapangan`, `tiket-olahraga`, `tiket-jadwal`, `tiket-jam-mulai`, `tiket-jam-selesai`, `tiket-durasi`, `tiket-row-bayar`, `tiket-waktu-bayar`, `tiket-total`, `qrcode-tiket`, `tiket-kode-booking`
5. **Dashboard Admin (`dashboard-admin.html`):**
   - Navigasi & Status MQTT: `page-admin`, `page-admin-history`, `mqtt-sidebar-pill`, `mqtt-sidebar-icon`, `mqtt-sidebar-text`, `mqtt-kpi-value`, `mqtt-kpi-note`, `admin-relay-count`
   - Banner Intrusi: `intrusion-alert-banner`, `intrusion-alert-desc` (opsional fallback `alert-detail`)
   - Kartu Kontrol Lapangan (untuk `i = 1, 2, 3, 4`):
     - `court-iot-card-1` .. `court-iot-card-4`
     - `iot-status-1` .. `iot-status-4`
     - `iot-relay-1` .. `iot-relay-4`
     - `iot-pir-1` .. `iot-pir-4`
     - `pir-label-1` .. `pir-label-4`
     - `pir-toggle-1` .. `pir-toggle-4`
     - `buzzer-box-1` .. `buzzer-box-4`
     - `buzzer-label-1` .. `buzzer-label-4`
     - `buzzer-toggle-1` .. `buzzer-toggle-4`
   - Tabel Transaksi Admin: `admin-history-count`, `tabel-admin-riwayat`, `admin-empty-row`
   - Dialog Konfirmasi: `confirm-dialog-overlay`, `confirm-dialog-title`, `confirm-dialog-body`, `confirm-dialog-cancel`, `confirm-dialog-confirm`

### B. Classes yang Diandalkan `script.js` (Selector & State Toggle)
- Visibility & Layout State: `hidden`, `active`, `sidebar-collapsed`
- Navigasi & Tab: `tab-page`, `sidebar-link`, `hamburger-toggle`
- Form & Modal Error: `input-error`, `modal-error-text`, `duration-btn`
- Katalog Lapangan: `court-card`, `available`, `occupied`
- Status & Indikator: `status-pill`, `status-pill-dot`, `ready`, `occupied`, `neutral`, `kpi-num`, `kpi-status-value`, `is-checking`, `is-offline`, `has-icon`, `pending`
- Kontrol Admin: `court-intruder`, `buzzer-active`, `admin-stop-btn`, `btn-admin-stop`
- Toast: `toast`, `toast-success`, `toast-error`, `toast-warning`, `toast-info`, `toast-closing`, `toast-icon`, `toast-body`, `toast-label`, `toast-message`, `toast-dismiss`

### C. Data Attributes (`data-*`) & Inline Event Handlers
- `data-tab="page-home"`, `data-tab="page-history"`, `data-tab="page-admin"`, `data-tab="page-admin-history"` pada `.sidebar-link`
- `data-val="1"`, `data-val="2"`, `data-val="3"`, `data-val="4"` pada `.duration-btn`
- `data-status`, `data-nama`, `data-kategori` pada `.court-card` (di-set oleh `renderCard`)
- `data-booking-id` pada `.admin-stop-btn` (di-set oleh `loadAdminReservations`)
- Handler global di HTML: `handleLogin(event)`, `handleRegister(event)`, `handleLogout()`, `switchTab(event, tabId)`, `openBookingModal(courtId)`, `closeModal()`, `bukaTiket(...)`, `tutupModalTiket()`, `handlePirToggle(courtId, this.checked)`, `handleBuzzerToggle(courtId, this.checked)`, `triggerIntrusionSimulasi()`, `dismissIntrusionAlert()`
