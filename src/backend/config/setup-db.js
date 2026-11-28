'use strict';

/**
 * @file src/config/setup-db.js
 * @description Script sekali-jalan untuk membuat database `reservasi_futsal_iot`
 * secara otomatis jika belum ada.
 *
 * Cara menjalankan:
 *   node src/config/setup-db.js
 *
 * Script ini TIDAK menggunakan pool dari database.js karena pool tersebut
 * sudah menyertakan nama database (`database` option). Koneksi di sini
 * dibuat tanpa memilih database terlebih dahulu (tanpa option `database`),
 * sehingga query CREATE DATABASE bisa dieksekusi dengan aman.
 *
 * Setelah database berhasil dibuat, koneksi ditutup dan proses selesai.
 */

const mysql = require('mysql2/promise');

// Nama database yang akan dibuat
const DB_NAME = 'reservasi_lapangan_iot';

/**
 * Membuat database jika belum ada, lalu menutup koneksi.
 *
 * @returns {Promise<void>}
 */
const setupDatabase = async () => {
  let connection;

  try {
    console.log('[setup-db] Menghubungkan ke MySQL server...');

    // Buat koneksi langsung (bukan pool) tanpa memilih database,
    // agar bisa menjalankan CREATE DATABASE.
    connection = await mysql.createConnection({
      host: 'localhost',
      port: 3306,
      user: 'root',
      password: '', // tanpa password
    });

    console.log('[setup-db] ✅ Koneksi ke MySQL berhasil.');

    // Buat database jika belum ada — aman dijalankan berkali-kali
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
    );

    console.log(`[setup-db] ✅ Database "${DB_NAME}" siap digunakan.`);
  } catch (error) {
    console.error('[setup-db] ❌ Gagal membuat database:', error.message);
    process.exitCode = 1; // Tandai proses gagal tanpa melempar
  } finally {
    // Selalu tutup koneksi meski terjadi error
    if (connection) {
      await connection.end();
      console.log('[setup-db] Koneksi ditutup.');
    }
  }
};

setupDatabase();
