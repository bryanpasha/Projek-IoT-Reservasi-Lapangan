'use strict';

/**
 * @file src/app.js
 * @description Inisialisasi aplikasi Express.js.
 *
 * URUTAN MIDDLEWARE (urutan ini kritis — jangan diubah):
 *  1. express.json() + express.urlencoded()  — parser body
 *  2. Logger (development only)
 *  3. POST /api/register                     — auth: registrasi
 *  4. POST /api/login                        — auth: login
 *  5. app.use('/api', routes)                — semua API lainnya
 *  6. express.static + GET '/'               — file statis frontend
 *  7. 404 handler                            — harus paling terakhir
 *  8. Global error handler
 *
 * Auth route HARUS berada di atas express.static dan 404 handler
 * agar tidak tertangkap lebih dahulu oleh middleware tersebut.
 */

const path   = require('path');
const express = require('express');
const mysql   = require('mysql2/promise');
const bcrypt  = require('bcrypt');
const routes  = require('./routes');

const app = express();

// ── 1. Body Parser Middleware ─────────────────────────────────
// Wajib ada sebelum route manapun agar req.body terisi dari JSON payload.
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── 2. Request Logger (development only) ─────────────────────
if (process.env.NODE_ENV !== 'production') {
  app.use((req, _res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
    next();
  });
}

// ── Auth DB Pool ──────────────────────────────────────────────
// Pool terpisah khusus autentikasi menggunakan database reservasi_lapangan_iot.
// Gunakan 127.0.0.1 agar mysql2 terhubung via TCP di Windows
const authPool = mysql.createPool({
  host             : process.env.DB_HOST     || '127.0.0.1',
  port             : Number(process.env.DB_PORT) || 3306,
  user             : process.env.DB_USER     || 'root',
  password         : process.env.DB_PASSWORD || '',
  database         : 'reservasi_lapangan_iot',
  timezone         : '+07:00',
  dateStrings      : true,
  connectionLimit  : 5,
  waitForConnections: true,
});
authPool.on('connection', (connection) => {
  connection.query("SET time_zone = '+07:00'");
});

// Helper format respons JSON yang konsisten
const ok   = (data, message = 'Berhasil.')   => ({ success: true,  message, data });
const fail = (message = 'Terjadi kesalahan.') => ({ success: false, message, data: null });

// ── 3. POST /api/register ─────────────────────────────────────
/**
 * Mendaftarkan pelanggan baru.
 * Body JSON: { nama_lengkap, email, password }
 * - Validasi kelengkapan field
 * - Cek duplikasi email
 * - Hash password dengan bcrypt (cost 10)
 * - INSERT ke tabel pengguna (role = 'pelanggan')
 */
app.post('/api/register', async (req, res) => {
  const { nama_lengkap, email, password } = req.body;

  if (!nama_lengkap || !email || !password) {
    return res.status(400).json(fail('nama_lengkap, email, dan password wajib diisi.'));
  }

  try {
    // Cek duplikasi email
    const [existing] = await authPool.execute(
      'SELECT id_user FROM pengguna WHERE email = ? LIMIT 1',
      [email]
    );
    if (existing.length > 0) {
      return res.status(409).json(fail('Email sudah terdaftar. Gunakan email lain.'));
    }

    // Hash password sebelum disimpan
    const hashedPassword = await bcrypt.hash(password, 10);

    // Insert ke tabel pengguna
    const [result] = await authPool.execute(
      `INSERT INTO pengguna (nama_lengkap, email, password, role, no_whatsapp)
       VALUES (?, ?, ?, 'pelanggan', '')`,
      [nama_lengkap, email, hashedPassword]
    );

    console.log(`[Auth] ✅ Pengguna baru terdaftar: ${email} (id=${result.insertId})`);

    return res.status(201).json(ok(
      { id_user: result.insertId, nama_lengkap, email, role: 'pelanggan' },
      'Registrasi berhasil. Silakan login.'
    ));
  } catch (error) {
    console.error('[Auth] ❌ Register error:', error.message);
    return res.status(500).json(fail('Terjadi kesalahan saat registrasi.'));
  }
});

// ── 4. POST /api/login ────────────────────────────────────────
/**
 * Login pengguna.
 * Body JSON: { email, password }
 * - Cari user by email
 * - bcrypt.compare untuk validasi password
 * - Kembalikan { id_user, nama_lengkap, email, role } tanpa password
 */
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json(fail('Email dan password wajib diisi.'));
  }

  try {
    const [rows] = await authPool.execute(
      'SELECT id_user, nama_lengkap, email, password, role FROM pengguna WHERE email = ? LIMIT 1',
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json(fail('Email atau password salah.'));
    }

    const user    = rows[0];
    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      return res.status(401).json(fail('Email atau password salah.'));
    }

    console.log(`[Auth] ✅ Login berhasil: ${email} (role=${user.role})`);

    return res.status(200).json(ok({
      id_user      : user.id_user,
      nama_lengkap : user.nama_lengkap,
      email        : user.email,
      role         : user.role,
    }, 'Login berhasil.'));
  } catch (error) {
    console.error('[Auth] ❌ Login error:', error.message);
    return res.status(500).json(fail('Terjadi kesalahan saat login.'));
  }
});

// ── 5a. GET /api/lapangan ─────────────────────────────────────
/**
 * Mengambil semua lapangan beserta status real-time dari tabel reservasi.
 *
 * Status lapangan dihitung secara dinamis:
 *   - 'terpakai'  → ada booking aktif (status_reservasi='aktif') dimana
 *                   NOW() berada di antara waktu_mulai dan waktu_selesai.
 *   - 'tersedia'  → tidak ada booking aktif yang sedang berjalan.
 *
 * Subquery EXISTS lebih efisien dibandingkan LEFT JOIN untuk pengecekan boolean.
 */
app.get('/api/lapangan', async (_req, res) => {
  try {
    const [rows] = await authPool.execute(`
      SELECT
        l.*,
        CASE
          WHEN EXISTS (
            SELECT 1 FROM reservasi r
            WHERE r.id_lapangan    = l.id_lapangan
              AND r.status_reservasi = 'aktif'
              AND NOW() BETWEEN r.waktu_mulai AND r.waktu_selesai
          ) THEN 'terpakai'
          ELSE 'tersedia'
        END AS status_realtime
      FROM lapangan l
      WHERE l.id_lapangan = 1
      ORDER BY l.id_lapangan ASC
    `);
    return res.status(200).json(ok(rows, 'Data lapangan berhasil diambil.'));
  } catch (error) {
    console.error('[API] ❌ GET /api/lapangan error:', error.message);
    return res.status(500).json(fail('Gagal mengambil data lapangan.'));
  }
});

// ── 5a-extra. GET /api/jadwal-aktif ──────────────────────────
/**
 * Mengambil daftar jadwal terpesan pada Lapangan A untuk hari ini
 * serta sesi aktif yang akan datang, tanpa mengekspos data pribadi pemesan.
 */
app.get('/api/jadwal-aktif', async (_req, res) => {
  try {
    const [rows] = await authPool.execute(`
      SELECT
        r.id_booking,
        r.id_lapangan,
        r.waktu_mulai,
        r.waktu_selesai,
        r.durasi_jam,
        r.status_reservasi,
        CASE
          WHEN r.status_reservasi = 'aktif' AND NOW() BETWEEN r.waktu_mulai AND r.waktu_selesai THEN 'berjalan'
          WHEN r.status_reservasi = 'aktif' AND r.waktu_mulai > NOW() THEN 'terjadwal'
          ELSE 'selesai'
        END AS status_sesi
      FROM reservasi r
      WHERE r.id_lapangan = 1
        AND (
          DATE(r.waktu_mulai) = CURDATE()
          OR (r.status_reservasi = 'aktif' AND r.waktu_selesai >= NOW())
        )
      ORDER BY r.waktu_mulai ASC
      LIMIT 12
    `);
    return res.status(200).json(ok(rows, 'Jadwal lapangan hari ini berhasil diambil.'));
  } catch (error) {
    console.error('[API] ❌ GET /api/jadwal-aktif error:', error.message);
    return res.status(500).json(fail('Gagal mengambil jadwal lapangan.'));
  }
});

// ── 5b. POST /api/booking ─────────────────────────────────────
/**
 * Membuat reservasi baru.
 * Body JSON: { id_user, id_lapangan, waktu_mulai, durasi_jam }
 *
 * waktu_mulai dikirim dari frontend sebagai string "YYYY-MM-DDTHH:mm" (datetime-local).
 * waktu_selesai dihitung menggunakan fungsi SQL DATE_ADD agar bebas dari
 * selisih timezone JavaScript — MySQL menyimpan dan menghitung dengan tz server.
 *
 * INSERT menggunakan: waktu_selesai = DATE_ADD(waktu_mulai, INTERVAL durasi_jam HOUR)
 */
app.post('/api/booking', async (req, res) => {
  const { id_user, id_lapangan, waktu_mulai, durasi_jam } = req.body;

  if (!id_user || !id_lapangan || !waktu_mulai || !durasi_jam) {
    return res.status(400).json(fail('id_user, id_lapangan, waktu_mulai, dan durasi_jam wajib diisi.'));
  }

  // Tolak booking di masa lalu dengan grace period 2 menit.
  // Input datetime-local hanya presisi menit ("YYYY-MM-DDTHH:mm"), sehingga
  // menit yang sama dengan sekarang bisa sudah berselang ~59 detik saat dikirim.
  // Grace period 2 menit mencegah false-rejection untuk waktu saat ini.
  const mulaiDate = new Date(String(waktu_mulai).replace(' ', 'T'));
  if (isNaN(mulaiDate.getTime())) {
    return res.status(400).json(fail('Format waktu_mulai tidak valid.'));
  }

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const mulaiDayStart = new Date(mulaiDate.getFullYear(), mulaiDate.getMonth(), mulaiDate.getDate());

  // 1. Validasi tanggal sudah lewat (misal hari ini tgl 26, pesan tgl 25)
  if (mulaiDayStart < todayStart) {
    return res.status(400).json(fail('Tanggal pemesanan sudah terlewat. Silakan pilih tanggal hari ini atau tanggal berikutnya.'));
  }

  // 2. Validasi jam mundur pada hari yang sama (misal sekarang 14.00, pesan 13.00)
  const gracePeriodMs = 2 * 60 * 1000; // 2 menit dalam milidetik
  if (mulaiDate < new Date(now.getTime() - gracePeriodMs)) {
    return res.status(400).json(fail('Waktu mulai tidak boleh mundur atau sudah terlewat. Silakan pilih jam yang akan datang.'));
  }

  // 3. Validasi jam operasional lapangan (08.00 - 22.00 WIB)
  const durasiNum = Number(durasi_jam);
  if (!Number.isFinite(durasiNum) || durasiNum <= 0) {
    return res.status(400).json(fail('Durasi sewa tidak valid.'));
  }

  // Catatan: sistem demo saat ini menyimpan durasi dalam satuan menit di DATE_ADD(..., INTERVAL ? MINUTE),
  // namun baik bila durasi dihitung jam maupun menit, jam mulai dan jam selesai wajib berada di rentang 08.00 - 22.00.
  const startMinutesOfDay = mulaiDate.getHours() * 60 + mulaiDate.getMinutes();
  const OPEN_MINUTES  = 8 * 60;  // 08:00 (480 menit)
  const CLOSE_MINUTES = 22 * 60; // 22:00 (1320 menit)

  if (startMinutesOfDay < OPEN_MINUTES || startMinutesOfDay >= CLOSE_MINUTES) {
    return res.status(400).json(
      fail('Di luar jam operasional. Pemesanan Lapangan A hanya dibuka pukul 08.00 hingga 22.00 WIB.')
    );
  }

  // Cek apakah waktu selesai (dalam satuan menit sesuai konfigurasi demo) melewati jam tutup 22.00 WIB
  const endMinutesOfDay = startMinutesOfDay + durasiNum;

  if (endMinutesOfDay > CLOSE_MINUTES) {
    return res.status(400).json(
      fail('Waktu selesai sewa melewati jam tutup operasional (22.00 WIB). Silakan pilih jam mulai lebih awal atau kurangi durasi.')
    );
  }

  try {
    // Ambil harga lapangan untuk kalkulasi total_harga
    const [lapangan] = await authPool.execute(
      'SELECT harga_per_jam FROM lapangan WHERE id_lapangan = ? LIMIT 1',
      [id_lapangan]
    );
    if (lapangan.length === 0) {
      return res.status(404).json(fail('Lapangan tidak ditemukan.'));
    }

    const harga_per_jam = Number(lapangan[0].harga_per_jam);
    const total_harga   = harga_per_jam * Number(durasi_jam);
    const id_booking    = `BK-${Date.now()}`;
    const qr_token      = `QR-${id_booking}`;
    const durasiInt     = Number(durasi_jam);

    // Gunakan DATE_ADD MySQL untuk menghitung waktu_selesai secara server-side.
    // Ini menghindari selisih UTC vs WIB yang terjadi jika dihitung di JS.
    // waktu_mulai dari frontend berformat "YYYY-MM-DDTHH:mm" — MySQL menerimanya.
    await authPool.execute(
      `INSERT INTO reservasi
         (id_booking, id_user, id_lapangan, waktu_mulai, durasi_jam,
          waktu_selesai, status_pembayaran, status_reservasi, total_harga, qr_token)
       VALUES (?, ?, ?, ?, ?, DATE_ADD(?, INTERVAL ? MINUTE), 'success', 'aktif', ?, ?)`,
      [
        id_booking,
        Number(id_user),
        Number(id_lapangan),
        waktu_mulai,   // string "YYYY-MM-DDTHH:mm" atau "YYYY-MM-DD HH:MM"
        durasiInt,
        waktu_mulai,   // DATE_ADD source (same value)
        durasiInt,     // INTERVAL hours
        total_harga,
        qr_token,
      ]
    );

    // Ambil baris yang baru saja di-INSERT untuk mendapatkan nilai MySQL-computed
    const [inserted] = await authPool.execute(
      'SELECT waktu_mulai, waktu_selesai FROM reservasi WHERE id_booking = ? LIMIT 1',
      [id_booking]
    );

    const row = inserted[0];
    // Konversi Date object MySQL ke string "YYYY-MM-DD HH:MM:SS"
    const fmtDate = (d) => {
      if (!d) return null;
      if (typeof d === 'string') return d;
      return d.toISOString().replace('T', ' ').slice(0, 19);
    };

    console.log(`[API] ✅ Booking baru: ${id_booking} (user=${id_user}, lapangan=${id_lapangan}, mulai=${fmtDate(row.waktu_mulai)})`);

    return res.status(201).json(ok({
      id_booking,
      id_user      : Number(id_user),
      id_lapangan  : Number(id_lapangan),
      waktu_mulai  : fmtDate(row.waktu_mulai),
      waktu_selesai: fmtDate(row.waktu_selesai),
      durasi_jam   : durasiInt,
      total_harga,
      qr_token,
      status_pembayaran: 'success',
      status_reservasi : 'aktif',
    }, 'Booking berhasil dibuat.'));
  } catch (error) {
    console.error('[API] ❌ POST /api/booking error:', error.message);
    return res.status(500).json(fail('Gagal membuat booking.'));
  }
});

// ── 5c. POST /api/booking/selesai ────────────────────────────
/**
 * Mengakhiri sesi aktif sebuah lapangan secara manual.
 * Digunakan oleh tombol "Simulasi Waktu Habis" di frontend.
 *
 * Body JSON: { id_lapangan }
 * Query: UPDATE reservasi SET status_reservasi = 'selesai'
 *        WHERE id_lapangan = ? AND status_reservasi = 'aktif'
 */
app.post('/api/booking/selesai', async (req, res) => {
  const { id_lapangan, id_user } = req.body;

  if (!id_lapangan) {
    return res.status(400).json(fail('id_lapangan wajib diisi.'));
  }

  // Verifikasi role admin via DB lookup menggunakan id_user yang dikirim di body.
  // Catatan: sistem ini belum menggunakan JWT/session — role diverifikasi
  // dengan query ke tabel pengguna agar tidak bisa dipalsukan hanya dari body string.
  if (!id_user) {
    return res.status(403).json(fail('Akses ditolak. id_user wajib disertakan.'));
  }
  try {
    const [userRows] = await authPool.execute(
      'SELECT role FROM pengguna WHERE id_user = ? LIMIT 1',
      [Number(id_user)]
    );
    if (userRows.length === 0 || userRows[0].role !== 'admin') {
      return res.status(403).json(fail('Akses ditolak. Hanya admin yang dapat mengakhiri sesi.'));
    }
  } catch (authErr) {
    console.error('[API] ❌ Role check gagal:', authErr.message);
    return res.status(500).json(fail('Gagal memverifikasi akses pengguna.'));
  }

  try {
    const [result] = await authPool.execute(
      `UPDATE reservasi
         SET status_reservasi = 'selesai'
       WHERE id_lapangan = ? AND status_reservasi = 'aktif'`,
      [id_lapangan]
    );

    const affected = result.affectedRows;
    console.log(`[API] ✅ Sesi diakhiri: lapangan ${id_lapangan} (${affected} booking diupdate)`);

    return res.status(200).json(ok(
      { id_lapangan, affected },
      affected > 0
        ? 'Sesi lapangan berhasil diakhiri.'
        : 'Tidak ada sesi aktif untuk lapangan ini.'
    ));
  } catch (error) {
    console.error('[API] ❌ POST /api/booking/selesai error:', error.message);
    return res.status(500).json(fail('Gagal mengakhiri sesi lapangan.'));
  }
});

// Stop satu reservasi dari dashboard admin. ESP32 harus subscribe ke topic
// COURT_CONTROL dan menangani action=STOP (matikan relay + reset indikator).
app.post('/api/admin/reservasi/:id_booking/stop', async (req, res) => {
  const { id_booking } = req.params;
  try {
    const [result] = await authPool.execute(
      `UPDATE reservasi SET status_reservasi = 'selesai'
       WHERE id_booking = ? AND status_reservasi = 'aktif'`,
      [id_booking]
    );
    if (!result.affectedRows) {
      return res.status(409).json(fail('Booking tidak ditemukan atau sudah selesai.'));
    }

    const [rows] = await authPool.execute(
      'SELECT id_lapangan FROM reservasi WHERE id_booking = ? LIMIT 1', [id_booking]
    );
    const { publishMessage, TOPICS } = require('./config/mqtt');
    try {
      await publishMessage(TOPICS.COURT_CONTROL, {
        action: 'STOP', id_booking, id_lapangan: rows[0].id_lapangan,
      }, { qos: 1, retain: false });
    } catch (mqttError) {
      console.error('[API] Status booking selesai, tetapi perintah MQTT gagal:', mqttError.message);
      return res.status(202).json(ok({ id_booking, hardware_command: 'pending' },
        'Booking selesai; perintah reset perangkat belum terkirim.'));
    }
    return res.json(ok({ id_booking, hardware_command: 'sent' }, 'Booking selesai dan perintah reset terkirim.'));
  } catch (error) {
    console.error('[API] POST /api/admin/reservasi/:id_booking/stop error:', error.message);
    return res.status(500).json(fail('Gagal menghentikan booking.'));
  }
});

// ── 5e-extra. PIR Mode endpoints ─────────────────────────────
/**
 * GET /api/admin/pir
 * Mengembalikan mode PIR saat ini untuk semua lapangan.
 * Tidak membutuhkan autentikasi tambahan (halaman admin sudah guard di frontend).
 */
app.get('/api/admin/pir', async (_req, res) => {
  try {
    const [rows] = await authPool.execute(
      `SELECT p.id_lapangan, p.mode, l.nama_lapangan
       FROM   pir_mode p
       JOIN   lapangan l ON l.id_lapangan = p.id_lapangan
       WHERE  p.id_lapangan = 1
       ORDER  BY p.id_lapangan ASC`
    );
    return res.status(200).json(ok(rows, 'Mode PIR berhasil diambil.'));
  } catch (error) {
    console.error('[API] ❌ GET /api/admin/pir error:', error.message);
    return res.status(500).json(fail('Gagal mengambil mode PIR.'));
  }
});

/**
 * POST /api/admin/pir
 * Body: { id_lapangan, mode: 'ENABLED'|'DISABLED', id_user }
 * Menyimpan mode PIR ke DB dan mempublish perintah PIR_COMMAND ke ESP32.
 * Hanya admin (diverifikasi via DB lookup id_user).
 */
app.post('/api/admin/pir', async (req, res) => {
  const { id_lapangan, mode, id_user } = req.body;

  if (!id_lapangan || !mode || !id_user) {
    return res.status(400).json(fail('id_lapangan, mode, dan id_user wajib diisi.'));
  }
  if (!['ENABLED', 'DISABLED'].includes(mode)) {
    return res.status(400).json(fail('mode harus ENABLED atau DISABLED.'));
  }

  // Verifikasi admin (sama dengan pola di /api/booking/selesai)
  try {
    const [userRows] = await authPool.execute(
      'SELECT role FROM pengguna WHERE id_user = ? LIMIT 1',
      [Number(id_user)]
    );
    if (userRows.length === 0 || userRows[0].role !== 'admin') {
      return res.status(403).json(fail('Akses ditolak. Hanya admin yang dapat mengubah mode PIR.'));
    }
  } catch (authErr) {
    console.error('[API] ❌ Role check PIR gagal:', authErr.message);
    return res.status(500).json(fail('Gagal memverifikasi akses pengguna.'));
  }

  try {
    // Upsert mode PIR ke tabel pir_mode
    await authPool.execute(
      `INSERT INTO pir_mode (id_lapangan, mode)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE mode = VALUES(mode)`,
      [Number(id_lapangan), mode]
    );

    // Publish perintah PIR_COMMAND ke ESP32
    const { publishMessage, TOPICS } = require('./config/mqtt');
    try {
      await publishMessage(
        TOPICS.PIR_COMMAND,
        { id_lapangan: Number(id_lapangan), pir_mode: mode },
        { qos: 1, retain: true } // retain=true agar ESP32 dapat state terbaru saat reconnect
      );
    } catch (mqttErr) {
      console.error('[API] ⚠️  PIR_COMMAND MQTT gagal:', mqttErr.message);
      // DB sudah terupdate — kembalikan sukses dengan catatan
      return res.status(202).json(ok(
        { id_lapangan, mode },
        'Mode PIR disimpan; perintah ke perangkat belum terkirim (MQTT offline).'
      ));
    }

    console.log(`[API] ✅ PIR mode lapangan ${id_lapangan} diubah ke ${mode}`);
    return res.status(200).json(ok({ id_lapangan, mode }, `Mode PIR berhasil diubah ke ${mode}.`));
  } catch (error) {
    console.error('[API] ❌ POST /api/admin/pir error:', error.message);
    return res.status(500).json(fail('Gagal mengubah mode PIR.'));
  }
});

/**
 * GET /api/admin/intrusion-alerts
 * Mengembalikan alert intrusi yang belum di-dismiss (dismissed = 0).
 * Digunakan oleh polling dashboard admin setiap 5 detik.
 */
app.get('/api/admin/intrusion-alerts', async (_req, res) => {
  try {
    const [rows] = await authPool.execute(
      `SELECT ia.id, ia.id_lapangan, ia.device_id, ia.detected_at, l.nama_lapangan
       FROM   intrusion_alerts ia
       JOIN   lapangan l ON l.id_lapangan = ia.id_lapangan
       WHERE  ia.dismissed = 0
       ORDER  BY ia.detected_at DESC`
    );
    return res.status(200).json(ok(rows, 'Intrusion alerts berhasil diambil.'));
  } catch (error) {
    console.error('[API] ❌ GET /api/admin/intrusion-alerts error:', error.message);
    return res.status(500).json(fail('Gagal mengambil intrusion alerts.'));
  }
});

/**
 * POST /api/admin/intrusion-alerts/:id/dismiss
 * Menandai satu alert sebagai sudah ditangani (dismissed = 1).
 */
app.post('/api/admin/intrusion-alerts/:id/dismiss', async (req, res) => {
  const { id } = req.params;
  try {
    await authPool.execute(
      'UPDATE intrusion_alerts SET dismissed = 1 WHERE id = ?',
      [Number(id)]
    );
    return res.status(200).json(ok({ id }, 'Alert berhasil di-dismiss.'));
  } catch (error) {
    console.error('[API] ❌ dismiss alert error:', error.message);
    return res.status(500).json(fail('Gagal dismiss alert.'));
  }
});

// ── 5e-extra1b. Status koneksi MQTT backend ───────────────────
/**
 * GET /api/admin/status
 * Mengembalikan status koneksi nyata klien MQTT backend ke broker.
 * Memakai properti `client.connected` dari library mqtt (true hanya saat
 * koneksi ke broker benar-benar aktif; false saat offline/reconnecting).
 * Pola proteksi sama dengan GET admin lain (guard halaman di frontend).
 */
app.get('/api/admin/status', (_req, res) => {
  let mqttConnected = false;
  try {
    const { getMQTTClient } = require('./config/mqtt');
    mqttConnected = Boolean(getMQTTClient().connected);
  } catch (_err) {
    // Klien belum diinisialisasi → anggap terputus
    mqttConnected = false;
  }
  return res.status(200).json({ mqtt_connected: mqttConnected });
});

/**
 * GET /api/status
 * Versi publik read-only untuk halaman pelanggan (indikator "Gateway Lapangan").
 * Hanya mengembalikan { mqtt_connected } — tanpa data sensitif.
 */
app.get('/api/status', (_req, res) => {
  let mqttConnected = false;
  try {
    const { getMQTTClient } = require('./config/mqtt');
    mqttConnected = Boolean(getMQTTClient().connected);
  } catch (_err) {
    mqttConnected = false;
  }
  res.set('Cache-Control', 'no-store');
  return res.status(200).json({ mqtt_connected: mqttConnected });
});

// ── 5e-extra2. Buzzer Alarm endpoints ─────────────────────────
/**
 * GET /api/admin/alarm
 * Mengembalikan state alarm buzzer untuk setiap lapangan.
 */
app.get('/api/admin/alarm', async (_req, res) => {
  try {
    const [rows] = await authPool.execute(
      `SELECT cas.id_lapangan, cas.alarm_active, l.nama_lapangan
       FROM   court_alarm_state cas
       JOIN   lapangan l ON l.id_lapangan = cas.id_lapangan
       WHERE  cas.id_lapangan = 1
       ORDER  BY cas.id_lapangan ASC`
    );
    const data = rows.map((r) => ({
      id_lapangan  : r.id_lapangan,
      nama_lapangan: r.nama_lapangan,
      alarm_active : Boolean(r.alarm_active),
    }));
    return res.status(200).json(ok(data, 'Status alarm buzzer berhasil diambil.'));
  } catch (error) {
    console.error('[API] ❌ GET /api/admin/alarm error:', error.message);
    return res.status(500).json(fail('Gagal mengambil status alarm buzzer.'));
  }
});

/**
 * POST /api/admin/buzzer
 * Body: { id_user, id_lapangan, state: "OFF" }
 * Mematikan alarm buzzer lapangan dan mengirim perintah ALARM_OFF ke ESP32 via MQTT.
 * Hanya admin yang diizinkan (role check di database).
 */
app.post('/api/admin/buzzer', async (req, res) => {
  const { id_user, id_lapangan, state } = req.body;

  if (!id_user || !id_lapangan || state !== 'OFF') {
    return res.status(400).json(fail('id_user, id_lapangan, dan state "OFF" wajib diisi.'));
  }

  // Verifikasi role admin
  try {
    const [userRows] = await authPool.execute(
      'SELECT role FROM pengguna WHERE id_user = ? LIMIT 1',
      [Number(id_user)]
    );
    if (userRows.length === 0 || userRows[0].role !== 'admin') {
      return res.status(403).json(fail('Akses ditolak. Hanya admin yang dapat mengatur alarm buzzer.'));
    }
  } catch (authErr) {
    console.error('[API] ❌ Role check buzzer gagal:', authErr.message);
    return res.status(500).json(fail('Gagal memverifikasi akses pengguna.'));
  }

  const courtId = Number(id_lapangan);

  // Publish ke MQTT topic TOPICS.COURT_CONTROL
  // Jika MQTT offline, jangan ubah status di DB dan kembalikan error yang jelas
  const { publishMessage, TOPICS } = require('./config/mqtt');
  try {
    await publishMessage(
      TOPICS.COURT_CONTROL,
      {
        action     : 'ALARM_OFF',
        id_lapangan: courtId,
      },
      { qos: 1, retain: false }
    );
  } catch (mqttErr) {
    console.error('[API] ❌ ALARM_OFF MQTT gagal:', mqttErr.message);
    return res.status(503).json(fail(`Gagal mengirim sinyal ke perangkat: MQTT offline (${mqttErr.message}). Status alarm tidak diubah.`));
  }

  // Update DB hanya jika MQTT berhasil
  try {
    await authPool.execute(
      `INSERT INTO court_alarm_state (id_lapangan, alarm_active)
       VALUES (?, 0)
       ON DUPLICATE KEY UPDATE alarm_active = 0`,
      [courtId]
    );

    // Tandai juga alert intrusi aktif lapangan ini sebagai dismissed
    await authPool.execute(
      'UPDATE intrusion_alerts SET dismissed = 1 WHERE id_lapangan = ? AND dismissed = 0',
      [courtId]
    );

    console.log(`[API] 🔕 Buzzer alarm lapangan ${courtId} berhasil dimatikan oleh admin (ID: ${id_user})`);
    return res.status(200).json(ok({ id_lapangan: courtId, alarm_active: false }, 'Alarm buzzer berhasil dimatikan.'));
  } catch (dbErr) {
    console.error('[API] ❌ Update status alarm buzzer gagal:', dbErr.message);
    return res.status(500).json(fail('Gagal memperbarui status alarm di database.'));
  }
});

// ── 5e. GET /api/admin/reservasi ─────────────────────────────
/**
 * Mengambil semua transaksi reservasi untuk ditampilkan di dashboard admin.
 * JOIN dengan tabel lapangan (nama_lapangan) dan pengguna (nama_lengkap pemesan).
 * Diurutkan dari jadwal terbaru ke terlama.
 */
app.get('/api/admin/reservasi', async (_req, res) => {
  try {
    const [rows] = await authPool.execute(
      `SELECT
         r.*,
         l.nama_lapangan,
         p.nama_lengkap,
         CASE
           WHEN r.status_reservasi = 'aktif' AND NOW() BETWEEN r.waktu_mulai AND r.waktu_selesai THEN 'berjalan'
           WHEN r.status_reservasi = 'aktif' AND r.waktu_mulai > NOW() THEN 'terjadwal'
           ELSE 'selesai'
         END AS status_sesi
       FROM   reservasi r
       JOIN   lapangan  l ON r.id_lapangan = l.id_lapangan
       JOIN   pengguna  p ON r.id_user     = p.id_user
       WHERE  r.id_lapangan = 1
       ORDER  BY r.waktu_mulai DESC`
    );
    return res.status(200).json(ok(rows, 'Data reservasi berhasil diambil.'));
  } catch (error) {
    console.error('[API] ❌ GET /api/admin/reservasi error:', error.message);
    return res.status(500).json(fail('Gagal mengambil data reservasi.'));
  }
});

// ── 5d. GET /api/history/:id_user ─────────────────────────────
/**
 * Mengambil riwayat reservasi milik user tertentu.
 * Menggabungkan data dari tabel reservasi dan lapangan via JOIN.
 * Diurutkan dari jadwal terbaru ke terlama.
 */
app.get('/api/history/:id_user', async (req, res) => {
  const { id_user } = req.params;

  try {
    const [rows] = await authPool.execute(
      `SELECT r.*, l.nama_lapangan, l.kategori
       FROM reservasi r
       JOIN lapangan l ON r.id_lapangan = l.id_lapangan
       WHERE r.id_user = ?
       ORDER BY r.waktu_mulai DESC`,
      [id_user]
    );
    return res.status(200).json(ok(rows, 'Riwayat booking berhasil diambil.'));
  } catch (error) {
    console.error('[API] ❌ GET /api/history error:', error.message);
    return res.status(500).json(fail('Gagal mengambil riwayat booking.'));
  }
});

// ── 5. API Routes ─────────────────────────────────────────────
app.use('/api', routes);

// ── 6. Root Redirect ──────────────────────────────────────────
// HARUS sebelum express.static agar GET / tidak tertangkap oleh index.html statis.
app.get('/', (_req, res) => res.redirect('/login'));

// ── 7. Static Files ───────────────────────────────────────────
// express.static melayani CSS, JS, gambar dari folder public/.
// index:false mencegah express.static melayani index.html untuk GET /
// sehingga redirect di atas tetap berlaku.
app.use(express.static(path.join(__dirname, '../frontend/public'), { index: false }));

// ── 8. MPA Page Routes ────────────────────────────────────────
// URL bersih tanpa ekstensi .html.

app.get('/login', (_req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/public', 'login.html'));
});

app.get('/register', (_req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/public', 'register.html'));
});

app.get('/dashboard', (_req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/public', 'dashboard-user.html'));
});

app.get('/admin', (_req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/public', 'dashboard-admin.html'));
});

// ── 9. 404 Handler ────────────────────────────────────────────
// Menangani request ke endpoint yang tidak terdaftar.
// HARUS menjadi middleware terakhir (setelah semua route).
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: 'Endpoint tidak ditemukan.',
  });
});

// ── 10. Global Error Handler ──────────────────────────────────
// Express mengenali middleware 4-parameter sebagai error handler.
// eslint-disable-next-line no-unused-vars
app.use((error, _req, res, _next) => {
  console.error('[App] Unhandled error:', error);
  const statusCode = error.statusCode || 500;
  res.status(statusCode).json({
    success: false,
    message:
      statusCode === 500
        ? 'Terjadi kesalahan internal server.'
        : error.message,
  });
});

module.exports = app;
