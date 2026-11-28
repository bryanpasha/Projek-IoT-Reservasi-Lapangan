'use strict';

/**
 * @file src/config/migrate.js
 * @description Script migrasi database — membuat tabel dan mengisi data default.
 *
 * Urutan eksekusi:
 *  1. Koneksi ke MySQL (database: reservasi_lapangan_iot)
 *  2. Aktifkan foreign key checks
 *  3. Buat tabel pengguna
 *  4. Buat tabel lapangan
 *  5. Buat tabel reservasi (dengan FK ke pengguna & lapangan)
 *  6. Seed data default jika tabel masih kosong
 *  7. Tutup koneksi & exit
 *
 * Cara menjalankan:
 *   node src/config/migrate.js
 */

const mysql  = require('mysql2/promise');
const bcrypt = require('bcrypt');

// ── Konfigurasi koneksi ───────────────────────────────────────
// Gunakan 127.0.0.1 bukan 'localhost' agar mysql2 menggunakan TCP
// (Windows tidak punya Unix domain socket)
const DB_CONFIG = {
  host: '127.0.0.1',
  port: 3306,
  user: 'root',
  password: '',                     // tanpa password
  database: 'reservasi_lapangan_iot',
  multipleStatements: false,        // jalankan satu query per execute untuk keamanan
};

// ── Definisi DDL tabel ────────────────────────────────────────

/**
 * Tabel pengguna — menyimpan akun admin dan pelanggan.
 * Dibuat lebih dulu karena tabel reservasi merefer ke sini.
 */
const CREATE_TABLE_PENGGUNA = `
  CREATE TABLE IF NOT EXISTS pengguna (
    id_user       INT           NOT NULL AUTO_INCREMENT,
    nama_lengkap  VARCHAR(100)  NOT NULL,
    email         VARCHAR(100)  NOT NULL UNIQUE,
    password      VARCHAR(255)  NOT NULL,
    role          ENUM('admin', 'pelanggan') NOT NULL,
    no_whatsapp   VARCHAR(20)   NOT NULL,
    created_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id_user)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

/**
 * Tabel lapangan — menyimpan data tiap lapangan olahraga.
 * Dibuat lebih dulu karena tabel reservasi merefer ke sini.
 */
const CREATE_TABLE_LAPANGAN = `
  CREATE TABLE IF NOT EXISTS lapangan (
    id_lapangan     INT          NOT NULL AUTO_INCREMENT,
    nama_lapangan   VARCHAR(50)  NOT NULL,
    kategori        ENUM('futsal', 'basket', 'badminton') NOT NULL,
    status_saat_ini ENUM('tersedia', 'dipakai') NOT NULL DEFAULT 'tersedia',
    harga_per_jam   INT          NOT NULL DEFAULT 50000,
    PRIMARY KEY (id_lapangan)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

/**
 * Tabel reservasi — menyimpan data pemesanan lapangan.
 * Foreign key ke pengguna(id_user) dan lapangan(id_lapangan).
 * id_booking berupa VARCHAR agar bisa menggunakan format kustom (mis. UUID).
 */
const CREATE_TABLE_RESERVASI = `
  CREATE TABLE IF NOT EXISTS reservasi (
    id_booking          VARCHAR(50)   NOT NULL,
    id_user             INT           NOT NULL,
    id_lapangan         INT           NOT NULL,
    waktu_mulai         DATETIME      NOT NULL,
    durasi_jam          INT           NOT NULL,
    waktu_selesai       DATETIME      NOT NULL,
    total_harga         INT           NOT NULL DEFAULT 0,
    status_pembayaran   ENUM('pending', 'success') NOT NULL DEFAULT 'pending',
    qr_token            VARCHAR(100)  NULL,
    status_reservasi    ENUM('aktif', 'selesai') NOT NULL DEFAULT 'selesai',
    iot_started         TINYINT       NOT NULL DEFAULT 0,
    created_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id_booking),
    CONSTRAINT fk_reservasi_user
      FOREIGN KEY (id_user)      REFERENCES pengguna(id_user)   ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_reservasi_lapangan
      FOREIGN KEY (id_lapangan)  REFERENCES lapangan(id_lapangan) ON DELETE RESTRICT ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

/**
 * ALTER TABLE guard — menambahkan kolom baru ke tabel yang sudah ada
 * di database sebelumnya (migrasi incremental).
 * Menggunakan prosedur stored sementara agar IF NOT EXISTS bisa diterapkan
 * pada ALTER COLUMN untuk MySQL yang tidak mendukung sintaks ALTER...IF NOT EXISTS secara native.
 */
const ALTER_LAPANGAN_ADD_HARGA = `
  ALTER TABLE lapangan
    ADD COLUMN IF NOT EXISTS harga_per_jam INT NOT NULL DEFAULT 50000;
`;

const ALTER_RESERVASI_ADD_COLUMNS = `
  ALTER TABLE reservasi
    ADD COLUMN IF NOT EXISTS total_harga       INT          NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS qr_token          VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS status_reservasi  ENUM('aktif','selesai') NOT NULL DEFAULT 'selesai',
    ADD COLUMN IF NOT EXISTS iot_started       TINYINT      NOT NULL DEFAULT 0;
`;

const CREATE_TABLE_COURT_ALARM = `
  CREATE TABLE IF NOT EXISTS court_alarm_state (
    id_lapangan   INT         NOT NULL,
    alarm_active  TINYINT(1)  NOT NULL DEFAULT 0,
    updated_at    TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id_lapangan),
    CONSTRAINT fk_alarm_lapangan_main
      FOREIGN KEY (id_lapangan) REFERENCES lapangan(id_lapangan)
        ON DELETE CASCADE ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

// ── Data default (seed) ───────────────────────────────────────

/** Akun admin bawaan di-seed menggunakan query parameterized dengan hash bcrypt di migrate() */

/** Satu lapangan bawaan sistem (Lapangan A - terhubung ke prototipe ESP32). */
const SEED_LAPANGAN = `
  INSERT INTO lapangan (id_lapangan, nama_lapangan, kategori) VALUES
    (1, 'Lapangan A', 'futsal');
`;

// ── Fungsi utama ──────────────────────────────────────────────

/**
 * Menjalankan seluruh proses migrasi dan seeding secara berurutan.
 * @returns {Promise<void>}
 */
const migrate = async () => {
  let connection;

  try {
    // ── 1. Koneksi ─────────────────────────────────────────
    console.log('\n[migrate] ⏳ Menghubungkan ke MySQL...');
    connection = await mysql.createConnection(DB_CONFIG);
    console.log('[migrate] ✅ Koneksi berhasil ke database "reservasi_lapangan_iot".');

    // Aktifkan pengecekan foreign key agar constraint dipatuhi saat insert
    await connection.query('SET FOREIGN_KEY_CHECKS = 1;');

    // ── 2. Buat tabel pengguna ─────────────────────────────
    console.log('\n[migrate] ⏳ Membuat tabel pengguna...');
    await connection.query(CREATE_TABLE_PENGGUNA);
    console.log('[migrate] ✅ Tabel pengguna siap.');

    // ── 3. Buat tabel lapangan ─────────────────────────────
    console.log('\n[migrate] ⏳ Membuat tabel lapangan...');
    await connection.query(CREATE_TABLE_LAPANGAN);
    console.log('[migrate] ✅ Tabel lapangan siap.');

    // ── 4. Buat tabel reservasi ────────────────────────────
    console.log('\n[migrate] ⏳ Membuat tabel reservasi (dengan foreign key)...');
    await connection.query(CREATE_TABLE_RESERVASI);
    console.log('[migrate] ✅ Tabel reservasi siap.');

    // ── 4b. Tambahkan kolom baru jika tabel sudah ada sebelumnya ──
    // ALTER TABLE ... ADD COLUMN IF NOT EXISTS aman dijalankan berulang kali.
    console.log('\n[migrate] ⏳ Memastikan kolom terbaru ada (incremental migration)...');
    await connection.query(ALTER_LAPANGAN_ADD_HARGA);
    await connection.query(ALTER_RESERVASI_ADD_COLUMNS);
    console.log('[migrate] ✅ Kolom harga_per_jam, total_harga, qr_token, status_reservasi siap.');

    // ── 4c. Buat tabel court_alarm_state jika belum ada ────────
    await connection.query(CREATE_TABLE_COURT_ALARM);
    await connection.query(`
      INSERT IGNORE INTO court_alarm_state (id_lapangan, alarm_active)
      SELECT id_lapangan, 0 FROM lapangan
    `);

    // ── 5. Seed tabel pengguna jika masih kosong ───────────
    console.log('\n[migrate] ⏳ Mengecek data tabel pengguna...');
    const hashedAdminPassword = await bcrypt.hash('admin123', 10);
    const [penggunaRows] = await connection.query('SELECT COUNT(*) AS total FROM pengguna;');
    if (penggunaRows[0].total === 0) {
      await connection.execute(
        `INSERT INTO pengguna (nama_lengkap, email, password, role, no_whatsapp)
         VALUES ('Admin SportSync', 'admin@sportsync.com', ?, 'admin', '08123456789')`,
        [hashedAdminPassword]
      );
      console.log('[migrate] ✅ Data default pengguna (admin) berhasil ditambahkan dengan password ter-hash.');
    } else {
      // Pastikan jika akun admin sudah ada dengan password plaintext 'admin123', update ke bcrypt hash
      const [adminUser] = await connection.execute(
        'SELECT id_user, password FROM pengguna WHERE email = ? LIMIT 1',
        ['admin@sportsync.com']
      );
      if (adminUser.length > 0 && adminUser[0].password === 'admin123') {
        await connection.execute(
          'UPDATE pengguna SET password = ? WHERE id_user = ?',
          [hashedAdminPassword, adminUser[0].id_user]
        );
        console.log('[migrate] ✅ Password plaintext admin berhasil diperbarui menjadi bcrypt hash.');
      }
      console.log(`[migrate] ℹ️  Tabel pengguna sudah berisi ${penggunaRows[0].total} baris.`);
    }

    // ── 6. Seed tabel lapangan & bersihkan lapangan B-D ────
    console.log('\n[migrate] ⏳ Mengecek data tabel lapangan...');
    const [lapanganRows] = await connection.query('SELECT COUNT(*) AS total FROM lapangan;');
    if (lapanganRows[0].total === 0) {
      await connection.query(SEED_LAPANGAN);
      console.log('[migrate] ✅ Data default Lapangan A berhasil ditambahkan.');
    } else {
      // Hapus data terkait lapangan 2, 3, 4 (Lapangan B-D) agar sistem fokus 1 lapangan (Lapangan A)
      await connection.query('DELETE FROM reservasi WHERE id_lapangan > 1;');
      await connection.query('DELETE FROM lapangan WHERE id_lapangan > 1;');
      console.log('[migrate] ✅ Lapangan B-D berhasil dibersihkan. Sistem kini fokus pada Lapangan A (id_lapangan = 1).');
    }

    console.log('\n[migrate] 🎉 Migrasi selesai. Semua tabel dan data default siap.\n');
  } catch (error) {
    console.error('\n[migrate] ❌ Migrasi gagal:', error.message, error.stack);
    process.exit(1);
  } finally {
    // Selalu tutup koneksi agar proses tidak menggantung
    if (connection) {
      await connection.end();
      console.log('[migrate] Koneksi ditutup.');
    }
  }

  process.exit(0);
};

migrate();
