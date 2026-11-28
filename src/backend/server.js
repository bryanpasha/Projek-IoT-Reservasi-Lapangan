'use strict';

/**
 * @file src/backend/server.js
 * @description Entry point utama aplikasi.
 *
 * Urutan startup:
 *  1. Muat environment variable dari file .env
 *  2. Tes koneksi ke database MySQL
 *  3. Hubungkan ke broker MQTT
 *  4. Daftarkan MQTT handler untuk IoT (subscribe topic)
 *  5. Mulai HTTP server
 *
 * Endpoint auth (POST /api/register, POST /api/login) didefinisikan
 * di src/app.js agar posisinya benar sebelum middleware 404 handler.
 */

// Harus dipanggil paling awal agar env variable tersedia di seluruh modul
require('dotenv').config();
process.env.TZ = 'Asia/Jakarta';

const app                         = require('./app');
const { testConnection }          = require('./config/database');
const { connectMQTT, publishMessage, TOPICS } = require('./config/mqtt');
const iotController               = require('./controllers/IoTController');
const mysql                       = require('mysql2/promise');

// ── Pool untuk cron job (terpisah agar tidak konflik dengan authPool di app.js) ──
const cronPool = mysql.createPool({
  host            : process.env.DB_HOST     || '127.0.0.1',
  port            : Number(process.env.DB_PORT) || 3306,
  user            : process.env.DB_USER     || 'root',
  password        : process.env.DB_PASSWORD || '',
  database        : 'reservasi_lapangan_iot',
  timezone        : '+07:00',
  dateStrings     : true,
  connectionLimit : 2,
  waitForConnections: true,
});
cronPool.on('connection', (connection) => {
  connection.query("SET time_zone = '+07:00'");
});

const parseDate = (d) => {
  if (!d) return new Date();
  if (d instanceof Date) return d;
  if (typeof d === 'string') return new Date(d.replace(' ', 'T'));
  return new Date(d);
};

const PORT = process.env.PORT || 3000;

/**
 * Fungsi startup asinkron yang mengorkestrasi semua inisialisasi
 * sebelum HTTP server mulai menerima request.
 */
const startServer = async () => {
  try {
    // ── 1. Tes koneksi MySQL ─────────────────────────────────
    await testConnection();

    // ── 2. Hubungkan ke broker MQTT ──────────────────────────
    connectMQTT();

    // ── 3. Daftarkan handler MQTT untuk validasi QR dari ESP32 ──
    // Diberi sedikit delay agar koneksi MQTT sempat establish
    // sebelum langsung subscribe ke topic.
    setTimeout(() => {
      iotController.registerMqttHandler();
    }, 1000);

    // ── 3b. Sinkronisasi state awal alarm buzzer ──────────────
    try {
      await cronPool.query(`
        INSERT IGNORE INTO court_alarm_state (id_lapangan, alarm_active)
        SELECT id_lapangan, 0 FROM lapangan
      `);
      // Rebuild alarm aktif dari alert intrusi yang belum di-dismiss
      await cronPool.query(`
        UPDATE court_alarm_state
        SET alarm_active = 1
        WHERE id_lapangan IN (SELECT DISTINCT id_lapangan FROM intrusion_alerts WHERE dismissed = 0)
      `);
      console.log('[Server] 🔔 State alarm buzzer lapangan berhasil disinkronisasi.');
    } catch (alarmInitErr) {
      console.error('[Server] ⚠️  Gagal sinkronisasi state alarm:', alarmInitErr.message);
    }

    // ── 4. Cron Job — Auto-start & Auto-expire booking setiap 10 detik ────
    /**
     * Dua tugas otomatis setiap 10 detik:
     *  1. Auto-Start: Secara otomatis mengirimkan sinyal COURT_START ke ESP32
     *     ketika reservasi yang sudah lunas (status_pembayaran = 'success')
     *     mencapai waktu_mulai (waktu_mulai <= NOW() < waktu_selesai) dan
     *     belum pernah dikirimkan sinyal start (iot_started = 0).
     *
     *  2. Auto-Expire: Secara otomatis menandai booking sebagai 'selesai' dan
     *     mengirimkan sinyal COURT_EXPIRED ke ESP32 apabila waktu_selesai sudah
     *     terlewati (waktu_selesai <= NOW()) tetapi status_reservasi masih 'aktif'.
     */
    const CRON_INTERVAL_MS = 10_000; // 10 detik
    setInterval(async () => {
      // ── 4a. Auto-Start: Mulai lapangan otomatis saat jadwal tiba ──
      try {
        const [autoStartRows] = await cronPool.execute(
          `SELECT
             r.id_booking,
             r.id_lapangan,
             r.id_user,
             r.waktu_mulai,
             r.waktu_selesai,
             r.durasi_jam,
             r.total_harga,
             r.status_pembayaran,
             r.status_reservasi,
             r.qr_token,
             l.nama_lapangan
           FROM reservasi r
           JOIN lapangan l ON r.id_lapangan = l.id_lapangan
           WHERE r.status_pembayaran = 'success'
             AND r.status_reservasi = 'aktif'
             AND r.waktu_mulai <= NOW()
             AND NOW() < r.waktu_selesai
             AND r.iot_started = 0`
        );

        const deviceId = process.env.MQTT_DEVICE_ID || 'esp32-gate-1';

        for (const row of autoStartRows) {
          const now = new Date();
          const endTime = parseDate(row.waktu_selesai);
          const remainingMs = endTime.getTime() - now.getTime();
          const duration_sec = Math.max(1, Math.round(remainingMs / 1000));

          const payload = {
            deviceId,
            action      : 'COURT_START',
            id_lapangan : row.id_lapangan,
            id_booking  : row.id_booking,
            duration_sec,
            relay       : 'ON',
            led         : 'RED',
            pir_mode    : 'DISABLED',
            message     : 'Auto-start: jadwal sewa dimulai. Akses lapangan dibuka.',
            booking     : {
              id_booking   : row.id_booking,
              id_lapangan  : row.id_lapangan,
              nama_lapangan: row.nama_lapangan,
              id_user      : row.id_user,
              waktu_mulai  : row.waktu_mulai,
              waktu_selesai: row.waktu_selesai,
              durasi_jam   : row.durasi_jam,
            },
          };

          try {
            await publishMessage(TOPICS.QR_RESPONSE, payload, { qos: 1, retain: false });

            // Tandai iot_started = 1 HANYA setelah publish berhasil
            await cronPool.execute(
              `UPDATE reservasi
                  SET iot_started = 1,
                      status_reservasi = 'aktif'
                WHERE id_booking = ?`,
              [row.id_booking]
            );

            console.log(
              `[Cron] 🟢 [AUTO-START] COURT_START terkirim ke MQTT untuk booking ${row.id_booking} ` +
              `(Lapangan ${row.id_lapangan}, durasi: ${duration_sec}s, device: "${deviceId}")`
            );
          } catch (mqttErr) {
            console.error(
              `[Cron] ⚠️  [AUTO-START] Gagal publish COURT_START untuk booking ${row.id_booking}: ${mqttErr.message}. ` +
              `Akan dicoba kembali pada tick cron berikutnya.`
            );
            // iot_started tetap 0, akan dicoba lagi pada tick cron berikutnya selama jadwal aktif
          }
        }
      } catch (err) {
        console.error('[Cron] ❌ Auto-start error:', err.message);
      }

      // ── 4b. Auto-Expire: Akhiri sesi saat waktu_selesai terlewati ──
      try {
        const [expiredRows] = await cronPool.execute(
          `SELECT id_booking, id_lapangan
           FROM   reservasi
           WHERE  status_reservasi = 'aktif'
             AND  waktu_selesai <= NOW()`
        );

        if (expiredRows.length > 0) {
          // Update status di database
          const [result] = await cronPool.execute(
            `UPDATE reservasi
               SET status_reservasi = 'selesai'
             WHERE status_reservasi = 'aktif'
               AND waktu_selesai <= NOW()`
          );

          console.log(`[Cron] ⏰ Auto-expire: ${result.affectedRows} booking diakhiri otomatis.`);

          // Publish COURT_EXPIRED per booking ke ESP32 via MQTT.
          for (const row of expiredRows) {
            try {
              await publishMessage(
                TOPICS.COURT_CONTROL,
                {
                  action    : 'COURT_EXPIRED',
                  id_booking: row.id_booking,
                  id_lapangan: row.id_lapangan,
                  relay     : 'OFF',
                  led       : 'OFF',
                  buzzer    : true,
                  pir_mode  : 'ENABLED',
                },
                { qos: 1, retain: false }
              );

              // Aktifkan state alarm buzzer untuk lapangan ini
              await cronPool.execute(
                `INSERT INTO court_alarm_state (id_lapangan, alarm_active)
                 VALUES (?, 1)
                 ON DUPLICATE KEY UPDATE alarm_active = 1`,
                [row.id_lapangan]
              );
            } catch (mqttErr) {
              console.error(
                `[Cron] ⚠️  MQTT COURT_EXPIRED gagal untuk booking ${row.id_booking}:`,
                mqttErr.message
              );
            }
          }
        }
      } catch (err) {
        console.error('[Cron] ❌ Auto-expire error:', err.message);
      }
    }, CRON_INTERVAL_MS);

    console.log(`[Server] ⏰ Cron job aktif: auto-start & auto-expire setiap ${CRON_INTERVAL_MS / 1000}s`);

    // ── 5. Mulai HTTP server ──────────────────────────────────
    app.listen(PORT, '0.0.0.0' ,() => {
      console.log(`\n[Server] 🚀 Server berjalan di http://localhost:${PORT}`);
      console.log(`[Server] 📋 Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log('[Server] ──────────────────────────────────────────');
      console.log('[Server] Endpoint tersedia:');
      console.log(`[Server]   GET  /api/health`);
      console.log(`[Server]   POST /api/register`);
      console.log(`[Server]   POST /api/login`);
      console.log(`[Server]   GET  /api/lapangan          ← status real-time`);
      console.log(`[Server]   POST /api/booking           ← DATE_ADD timezone-safe`);
      console.log(`[Server]   POST /api/booking/selesai   ← akhiri sesi manual`);
      console.log(`[Server]   GET  /api/admin/reservasi   ← semua transaksi + JOIN`);
      console.log(`[Server]   GET  /api/history/:id_user`);
      console.log(`[Server]   GET  /api/bookings/availability`);
      console.log(`[Server]   POST /api/iot/validate-qr`);
      console.log('[Server] ──────────────────────────────────────────\n');
    });
  } catch (error) {
    console.error('[Server] ❌ Gagal memulai server:', error.message);
    process.exit(1);
  }
};

// ── Graceful Shutdown ─────────────────────────────────────────
process.on('SIGTERM', () => {
  console.log('[Server] 🛑 SIGTERM diterima. Menghentikan server...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('\n[Server] 🛑 SIGINT diterima. Menghentikan server...');
  process.exit(0);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Server] ⚠️  Unhandled Promise Rejection:', reason);
});

startServer();
