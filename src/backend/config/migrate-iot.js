'use strict';

/**
 * @file src/backend/config/migrate-iot.js
 * @description Migrasi incremental untuk fitur IoT lanjutan:
 *   1. Tabel `pir_mode`         — menyimpan mode PIR per lapangan (ENABLED/DISABLED).
 *   2. Tabel `intrusion_alerts` — log peringatan intrusi dari sensor PIR.
 *
 * Aman dijalankan berulang kali (IF NOT EXISTS).
 * Cara menjalankan: node src/backend/config/migrate-iot.js
 */

require('dotenv').config();

const mysql = require('mysql2/promise');

const DB_CONFIG = {
  host    : process.env.DB_HOST     || '127.0.0.1',
  port    : Number(process.env.DB_PORT) || 3306,
  user    : process.env.DB_USER     || 'root',
  password: process.env.DB_PASSWORD || '',
  database: 'reservasi_lapangan_iot',
  multipleStatements: false,
};

const CREATE_PIR_MODE = `
  CREATE TABLE IF NOT EXISTS pir_mode (
    id_lapangan   INT         NOT NULL,
    mode          ENUM('ENABLED','DISABLED') NOT NULL DEFAULT 'ENABLED',
    updated_at    TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id_lapangan),
    CONSTRAINT fk_pir_lapangan
      FOREIGN KEY (id_lapangan) REFERENCES lapangan(id_lapangan)
        ON DELETE CASCADE ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

const CREATE_INTRUSION_ALERTS = `
  CREATE TABLE IF NOT EXISTS intrusion_alerts (
    id            INT          NOT NULL AUTO_INCREMENT,
    id_lapangan   INT          NOT NULL,
    device_id     VARCHAR(100) NOT NULL DEFAULT 'unknown',
    detected_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    dismissed     TINYINT(1)   NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    CONSTRAINT fk_alert_lapangan
      FOREIGN KEY (id_lapangan) REFERENCES lapangan(id_lapangan)
        ON DELETE CASCADE ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

const ALTER_RESERVASI_ADD_IOT_STARTED = `
  ALTER TABLE reservasi
    ADD COLUMN IF NOT EXISTS iot_started TINYINT NOT NULL DEFAULT 0;
`;

const CREATE_COURT_ALARM_STATE = `
  CREATE TABLE IF NOT EXISTS court_alarm_state (
    id_lapangan   INT         NOT NULL,
    alarm_active  TINYINT(1)  NOT NULL DEFAULT 0,
    updated_at    TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id_lapangan),
    CONSTRAINT fk_alarm_lapangan
      FOREIGN KEY (id_lapangan) REFERENCES lapangan(id_lapangan)
        ON DELETE CASCADE ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

const migrate = async () => {
  let connection;
  try {
    console.log('\n[migrate-iot] ⏳ Menghubungkan ke MySQL...');
    connection = await mysql.createConnection(DB_CONFIG);
    console.log('[migrate-iot] ✅ Koneksi berhasil.');

    await connection.query("SET time_zone = '+07:00'");

    console.log('[migrate-iot] ⏳ Membuat tabel pir_mode...');
    await connection.query(CREATE_PIR_MODE);
    console.log('[migrate-iot] ✅ Tabel pir_mode siap.');

    // Seed baris default untuk tiap lapangan yang sudah ada
    await connection.query(`
      INSERT IGNORE INTO pir_mode (id_lapangan, mode)
      SELECT id_lapangan, 'ENABLED' FROM lapangan
    `);
    console.log('[migrate-iot] ✅ Data default pir_mode di-seed untuk semua lapangan.');

    console.log('[migrate-iot] ⏳ Membuat tabel intrusion_alerts...');
    await connection.query(CREATE_INTRUSION_ALERTS);
    console.log('[migrate-iot] ✅ Tabel intrusion_alerts siap.');

    console.log('[migrate-iot] ⏳ Menambahkan kolom iot_started ke tabel reservasi...');
    await connection.query(ALTER_RESERVASI_ADD_IOT_STARTED);
    console.log('[migrate-iot] ✅ Kolom iot_started siap.');

    console.log('[migrate-iot] ⏳ Membuat tabel court_alarm_state...');
    await connection.query(CREATE_COURT_ALARM_STATE);
    console.log('[migrate-iot] ✅ Tabel court_alarm_state siap.');

    // Seed baris default alarm untuk tiap lapangan
    await connection.query(`
      INSERT IGNORE INTO court_alarm_state (id_lapangan, alarm_active)
      SELECT id_lapangan, 0 FROM lapangan
    `);
    console.log('[migrate-iot] ✅ Data default court_alarm_state di-seed.');

    console.log('\n[migrate-iot] 🎉 Migrasi IoT selesai.\n');
  } catch (err) {
    console.error('\n[migrate-iot] ❌ Migrasi gagal:', err.message);
    process.exit(1);
  } finally {
    if (connection) await connection.end();
  }
  process.exit(0);
};

migrate();
