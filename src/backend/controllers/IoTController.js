'use strict';

/**
 * @file src/controllers/IoTController.js
 * @description Controller layer untuk komunikasi dengan perangkat IoT (ESP32).
 *
 * Mendukung DUA jalur komunikasi:
 *
 *  1. HTTP REST API  → ESP32 mengirim POST request ke endpoint /api/iot/validate-qr
 *     Cocok untuk validasi synchronous yang membutuhkan respons langsung.
 *
 *  2. MQTT Subscriber → Backend mendengarkan topic QR request dan PIR motion dari ESP32.
 *     Cocok untuk komunikasi lightweight pada jaringan terbatas.
 *
 * Kedua jalur ini berbagi logika validasi yang sama melalui BookingService.
 */

const bookingService = require('../services/BookingService');
const { InvalidQrTokenError } = require('../services/BookingService');
const { getMQTTClient, publishMessage, TOPICS } = require('../config/mqtt');
const mysql = require('mysql2/promise');

// Pool terpisah untuk IoTController agar tidak konflik dengan authPool di app.js
const iotPool = mysql.createPool({
  host            : process.env.DB_HOST     || '127.0.0.1',
  port            : Number(process.env.DB_PORT) || 3306,
  user            : process.env.DB_USER     || 'root',
  password        : process.env.DB_PASSWORD || '',
  database        : 'reservasi_lapangan_iot',
  timezone        : '+07:00',
  dateStrings     : true,
  connectionLimit : 3,
  waitForConnections: true,
});
iotPool.on('connection', (conn) => conn.query("SET time_zone = '+07:00'"));

// Cooldown per lapangan: catat kapan terakhir kali intrusion dicatat (ms)
// Mencegah spam alert jika PIR terus-menerus mendeteksi gerakan.
const INTRUSION_COOLDOWN_MS = 30_000; // 30 detik
const lastIntrusionTime = {}; // { id_lapangan: timestamp_ms }

/**
 * Format respons JSON yang konsisten.
 * @param {boolean} success
 * @param {string} message
 * @param {*} [data]
 */
const buildResponse = (success, message, data = null) => ({
  success,
  message,
  data,
});

class IoTController {
  // ── Jalur 1: HTTP REST API ────────────────────────────────────

  /**
   * POST /api/iot/validate-qr
   * Menerima token QR Code dari ESP32 via HTTP dan memvalidasinya.
   *
   * Request body JSON:
   * {
   *   "qrToken": "a3f9...",      // Token QR hasil scan kamera ESP32
   *   "deviceId": "esp32-gate-1" // ID unik perangkat ESP32 (opsional, untuk logging)
   * }
   *
   * Response sukses (200):
   * {
   *   "success": true,
   *   "message": "QR Code valid. Silakan masuk.",
   *   "data": { "action": "OPEN_GATE", "booking": { ... } }
   * }
   *
   * Response gagal (422):
   * {
   *   "success": false,
   *   "message": "Token QR Code tidak valid atau sudah digunakan.",
   *   "data": { "action": "DENY_ACCESS" }
   * }
   *
   * @param {import('express').Request}  req
   * @param {import('express').Response} res
   */
  async validateQrViaHttp(req, res) {
    const { qrToken, deviceId = 'unknown' } = req.body;

    // Validasi input dasar
    if (!qrToken) {
      return res.status(400).json(
        buildResponse(false, 'Field qrToken wajib diisi.', { action: 'DENY_ACCESS' })
      );
    }

    try {
      console.log(`[IoTController] 📡 Validasi QR dari device "${deviceId}": ${qrToken}`);

      const result = await bookingService.validateQrToken(qrToken);

      console.log(`[IoTController] ✅ QR valid. Booking ID: ${result.booking.id_booking}, Lapangan: ${result.booking.id_lapangan}, Durasi: ${result.duration_sec}s`);

      return res.status(200).json(
        buildResponse(true, 'QR Code valid. Akses lapangan dibuka.', {
          action: 'COURT_START',
          id_lapangan: result.booking.id_lapangan,
          id_booking: result.booking.id_booking,
          duration_sec: result.duration_sec,
          relay: 'ON',
          led: 'RED',
          pir_mode: 'DISABLED',
          booking: result.booking,
        })
      );
    } catch (error) {
      // Token tidak valid, sudah digunakan, atau di luar jam booking
      if (error instanceof InvalidQrTokenError) {
        console.warn(
          `[IoTController] ⚠️  QR ditolak dari device "${deviceId}": ${error.message}`
        );
        return res.status(error.statusCode).json(
          buildResponse(false, error.message, { action: 'DENY_ACCESS' })
        );
      }

      // Error tak terduga
      console.error('[IoTController] validateQrViaHttp error:', error);
      return res.status(500).json(
        buildResponse(false, 'Terjadi kesalahan internal server.', {
          action: 'DENY_ACCESS',
        })
      );
    }
  }

  // ── Jalur 2: MQTT Subscriber ──────────────────────────────────

  /**
   * Mendaftarkan listener MQTT untuk menangani request validasi QR dari ESP32.
   * Method ini dipanggil SATU KALI saat startup server, bukan sebagai route handler.
   *
   * Alur:
   *  1. Subscribe ke topic QR_REQUEST.
   *  2. Saat pesan masuk, parse JSON payload dari ESP32.
   *  3. Validasi token via BookingService.
   *  4. Publish hasil validasi ke topic QR_RESPONSE.
   *
   * Format pesan ESP32 (publish ke QR_REQUEST topic):
   * {
   *   "qrToken": "a3f9...",
   *   "deviceId": "esp32-gate-1"
   * }
   *
   * Format respons backend (publish ke QR_RESPONSE topic):
   * {
   *   "deviceId": "esp32-gate-1",
   *   "action": "OPEN_GATE" | "DENY_ACCESS",
   *   "message": "...",
   *   "booking": { ... } | null
   * }
   */
  registerMqttHandler() {
    const mqttClient = getMQTTClient();

    // Log topic constant values saat startup agar mudah dibandingkan dengan MQTT Explorer
    console.log(`[IoTController] 🔑 TOPICS.QR_REQUEST  = "${TOPICS.QR_REQUEST}"`);
    console.log(`[IoTController] 🔑 TOPICS.PIR_MOTION  = "${TOPICS.PIR_MOTION}"`);

    // Subscribe ke topic QR request dari ESP32
    mqttClient.subscribe(TOPICS.QR_REQUEST, { qos: 1 }, (error, granted) => {
      if (error) {
        console.error(`[IoTController] ❌ Gagal subscribe ke "${TOPICS.QR_REQUEST}":`, error.message);
        return;
      }
      const qos = granted && granted[0] ? granted[0].qos : '?';
      console.log(`[IoTController] 📥 Subscribe OK — topic: "${TOPICS.QR_REQUEST}", granted QoS: ${qos}`);
    });

    // Subscribe ke topic PIR motion dari ESP32
    mqttClient.subscribe(TOPICS.PIR_MOTION, { qos: 1 }, (error, granted) => {
      if (error) {
        console.error(`[IoTController] ❌ Gagal subscribe ke "${TOPICS.PIR_MOTION}":`, error.message);
        return;
      }
      const qos = granted && granted[0] ? granted[0].qos : '?';
      console.log(`[IoTController] 📥 Subscribe OK — topic: "${TOPICS.PIR_MOTION}", granted QoS: ${qos}`);
    });

    // Handler tunggal untuk semua topic yang masuk.
    // Catatan: [MQTT] 📨 di mqtt.js juga mencatat SETIAP pesan sebelum handler ini berjalan.
    mqttClient.on('message', async (topic, rawMessage) => {
      const rawStr = rawMessage.toString();

      let payload;
      try {
        payload = JSON.parse(rawStr);
      } catch {
        console.error(`[IoTController] ❌ Payload bukan JSON valid — topic: "${topic}" | raw: ${rawStr}`);
        return;
      }

      // Tampilkan topic mana yang dicocokkan (bantu debug jika ada typo topic)
      console.log(`[IoTController] 🔍 Routing topic: "${topic}" | match QR_REQUEST=${topic === TOPICS.QR_REQUEST} | match PIR_MOTION=${topic === TOPICS.PIR_MOTION}`);

      // ── Handler QR Request ──────────────────────────────────
      if (topic === TOPICS.QR_REQUEST) {
        const { qrToken, deviceId = 'unknown' } = payload;
        if (!qrToken) {
          console.warn('[IoTController] ⚠️  Payload QR tidak mengandung qrToken.');
          return;
        }
        console.log(`[IoTController] 📡 MQTT QR request dari device "${deviceId}": ${qrToken}`);
        try {
          const result = await bookingService.validateQrToken(qrToken);
          await publishMessage(TOPICS.QR_RESPONSE, {
            deviceId,
            action      : 'COURT_START',
            id_lapangan : result.booking.id_lapangan,
            id_booking  : result.booking.id_booking,
            duration_sec: result.duration_sec,
            relay       : 'ON',
            led         : 'RED',
            pir_mode    : 'DISABLED',
            message     : 'QR Code valid. Lapangan diaktifkan.',
            booking     : result.booking,
          });
          console.log(`[IoTController] ✅ MQTT: QR valid (Lapangan ${result.booking.id_lapangan}, ${result.duration_sec}s).`);
        } catch (error) {
          const message = error instanceof InvalidQrTokenError
            ? error.message
            : 'Terjadi kesalahan saat memvalidasi token.';
          await publishMessage(TOPICS.QR_RESPONSE, {
            deviceId, action: 'DENY_ACCESS', message, booking: null,
          }).catch((e) => console.error('[IoTController] ❌ Gagal publish QR deny:', e.message));
          console.warn(`[IoTController] ⚠️  MQTT: QR ditolak (${message})`);
        }
        return;
      }

      // ── Handler PIR Motion ──────────────────────────────────
      if (topic === TOPICS.PIR_MOTION) {
        const { deviceId = 'unknown', id_lapangan, motion_detected } = payload;
        if (!id_lapangan) {
          console.warn(`[IoTController] ⚠️  PIR payload tidak mengandung id_lapangan — diabaikan. Payload: ${rawStr}`);
          return;
        }
        if (!motion_detected) {
          console.log(`[IoTController] ℹ️  PIR motion_detected=false atau tidak ada — diabaikan. Payload: ${rawStr}`);
          return;
        }

        const lapanganId = Number(id_lapangan);
        console.log(`[IoTController] 🚨 PIR motion dari "${deviceId}", lapangan ${lapanganId}`);

        try {
          // 1. Cek mode PIR untuk lapangan ini
          const [pirRows] = await iotPool.execute(
            'SELECT mode FROM pir_mode WHERE id_lapangan = ? LIMIT 1',
            [lapanganId]
          );
          const pirMode = pirRows.length > 0 ? pirRows[0].mode : 'ENABLED';
          if (pirMode === 'DISABLED') {
            console.log(`[IoTController] PIR lapangan ${lapanganId} DISABLED — gerakan diabaikan.`);
            return;
          }

          // 2. Cek apakah ada booking aktif di lapangan ini
          const [bookingRows] = await iotPool.execute(
            `SELECT id_booking FROM reservasi
             WHERE  id_lapangan = ?
               AND  status_reservasi = 'aktif'
               AND  NOW() BETWEEN waktu_mulai AND waktu_selesai
             LIMIT 1`,
            [lapanganId]
          );
          if (bookingRows.length > 0) {
            console.log(`[IoTController] Lapangan ${lapanganId} sedang aktif — intrusi diabaikan.`);
            return;
          }

          // 3. Cek cooldown 30 detik per lapangan
          const now = Date.now();
          const lastTime = lastIntrusionTime[lapanganId] || 0;
          if (now - lastTime < INTRUSION_COOLDOWN_MS) {
            console.log(`[IoTController] Cooldown aktif untuk lapangan ${lapanganId} — skip.`);
            return;
          }
          lastIntrusionTime[lapanganId] = now;

          // 4. Simpan ke tabel intrusion_alerts & aktifkan status alarm buzzer lapangan
          await iotPool.execute(
            `INSERT INTO intrusion_alerts (id_lapangan, device_id, detected_at)
             VALUES (?, ?, NOW())`,
            [lapanganId, deviceId]
          );

          await iotPool.execute(
            `INSERT INTO court_alarm_state (id_lapangan, alarm_active)
             VALUES (?, 1)
             ON DUPLICATE KEY UPDATE alarm_active = 1`,
            [lapanganId]
          );

          console.log(`[IoTController] 🚨 INTRUSI tercatat — lapangan ${lapanganId}, device "${deviceId}" (Buzzer alarm aktif)`);

        } catch (err) {
          console.error('[IoTController] ❌ Intrusion engine error:', err.message);
        }
        return;
      }
    });
  }
}

module.exports = new IoTController();
