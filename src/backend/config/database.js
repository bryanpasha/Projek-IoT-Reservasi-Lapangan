'use strict';

/**
 * @file src/config/database.js
 * @description Konfigurasi koneksi pool MySQL menggunakan mysql2/promise.
 * Menggunakan connection pool agar koneksi dapat digunakan ulang secara
 * efisien tanpa membuka/menutup koneksi setiap request.
 */

const mysql = require('mysql2/promise');

/**
 * Membuat dan mengekspor satu instance pool MySQL yang digunakan
 * di seluruh aplikasi (Singleton Pattern).
 *
 * Opsi konfigurasi diambil dari environment variable (.env) sehingga
 * credential tidak pernah ter-hardcode di dalam source code.
 */
// Gunakan 127.0.0.1 agar mysql2 terhubung via TCP di Windows
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  database: process.env.DB_NAME || 'reservasi_lapangan_iot',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',

  // Jumlah maksimum koneksi yang diizinkan dalam pool
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,

  // Kembalikan nilai tanggal/waktu sebagai objek Date JavaScript
  dateStrings: true,
  // mysql2 menerima offset pada opsi timezone. Asia/Jakarta tidak memakai DST.
  timezone: '+07:00',

  // Otomatis menunggu jika semua koneksi sedang digunakan
  waitForConnections: true,

  // Antrian tunggu koneksi (0 = unlimited)
  queueLimit: 0,
});

// Pastikan fungsi SQL seperti NOW()/CURRENT_TIMESTAMP berjalan dalam WIB.
pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+07:00'");
});

/**
 * Melakukan tes koneksi ke database saat aplikasi pertama kali berjalan.
 * Jika koneksi gagal, proses akan dihentikan karena aplikasi tidak dapat
 * berfungsi tanpa database.
 *
 * @returns {Promise<void>}
 */
const testConnection = async () => {
  try {
    const connection = await pool.getConnection();
    console.log('[Database] ✅ Koneksi MySQL berhasil.');
    // Kembalikan koneksi ke pool setelah tes
    connection.release();
  } catch (error) {
    console.error('[Database] ❌ Gagal terhubung ke MySQL:', error.message);
    process.exit(1); // Hentikan server jika database tidak tersedia
  }
};

module.exports = { pool, testConnection };
