'use strict';

/**
 * @file src/config/mqtt.js
 * @description Konfigurasi klien MQTT untuk berkomunikasi dengan broker
 * publik HiveMQ dan perangkat IoT (ESP32).
 *
 * Alur komunikasi:
 *  ESP32  ──publish──►  broker  ──subscribe──►  Backend (file ini)
 *  Backend ──publish──►  broker  ──subscribe──►  ESP32
 *
 * Semua topic menggunakan prefix yang bisa dikonfigurasi via env var
 * MQTT_TOPIC_PREFIX (default: "kelompok43/").
 * Contoh topic lengkap: kelompok43/futsal/iot/qr/request
 */

const mqtt = require('mqtt');

// ── Opsi koneksi ke broker MQTT ───────────────────────────────
// Default: broker publik HiveMQ (tidak perlu instalasi lokal)
const BROKER_URL = `mqtt://${process.env.MQTT_HOST || 'broker.hivemq.com'}:${
  process.env.MQTT_PORT || 1883
}`;

const CLIENT_OPTIONS = {
  clientId: process.env.MQTT_CLIENT_ID || `backend-kelompok43-${Date.now()}`,
  // Kosongkan jika broker tidak memerlukan autentikasi (HiveMQ publik tidak perlu)
  username: process.env.MQTT_USERNAME || undefined,
  password: process.env.MQTT_PASSWORD || undefined,
  // Lakukan reconnect otomatis jika koneksi terputus
  reconnectPeriod: 5000, // milidetik
  // Timeout percobaan koneksi awal
  connectTimeout: 10_000,
  clean: true,
};

// ── Prefix topic — satu tempat untuk mengubah semua topic ─────
// Ubah MQTT_TOPIC_PREFIX di file .env jika ingin pakai prefix lain.
const PREFIX = (process.env.MQTT_TOPIC_PREFIX || 'kelompok43/');

// ── Nama-nama topic MQTT (semua sudah menyertakan prefix) ─────
const TOPICS = {
  /** Backend subscribe: ESP32 mengirim token QR untuk divalidasi */
  QR_REQUEST: process.env.MQTT_TOPIC_QR_REQUEST || `${PREFIX}futsal/iot/qr/request`,

  /** Backend publish: hasil validasi dikirim kembali ke ESP32 */
  QR_RESPONSE: process.env.MQTT_TOPIC_QR_RESPONSE || `${PREFIX}futsal/iot/qr/response`,

  /** Backend publish: perintah lampu/reset ke ESP32 (sesi stop atau expire) */
  COURT_CONTROL: process.env.MQTT_TOPIC_COURT_CONTROL || `${PREFIX}futsal/iot/court/control`,

  /** Backend subscribe: ESP32 melaporkan deteksi gerakan PIR */
  PIR_MOTION: process.env.MQTT_TOPIC_PIR_MOTION || `${PREFIX}futsal/iot/pir/motion`,

  /** Backend publish: perintah on/off sensor PIR ke ESP32 */
  PIR_COMMAND: process.env.MQTT_TOPIC_PIR_COMMAND || `${PREFIX}futsal/iot/pir/command`,
};

// ── Inisialisasi klien ────────────────────────────────────────

/** @type {mqtt.MqttClient} */
let client = null;

/**
 * Menginisialisasi dan menghubungkan klien MQTT ke broker.
 * Harus dipanggil satu kali saat startup server.
 *
 * @returns {mqtt.MqttClient} Instance klien MQTT yang sudah terhubung.
 */
const connectMQTT = () => {
  client = mqtt.connect(BROKER_URL, CLIENT_OPTIONS);

  // ── Event Handlers ────────────────────────────────────────
  client.on('connect', (connack) => {
    console.log(`[MQTT] ✅ Terhubung ke broker: ${BROKER_URL} (sessionPresent=${connack.sessionPresent})`);
  });

  client.on('reconnect', () => {
    console.warn('[MQTT] 🔄 Mencoba reconnect ke broker...');
  });

  client.on('error', (error) => {
    console.error('[MQTT] ❌ Error koneksi:', error.message);
  });

  client.on('close', () => {
    console.warn('[MQTT] 🔌 Koneksi ke broker ditutup (close event).');
  });

  client.on('offline', () => {
    console.warn('[MQTT] ⚠️  Klien MQTT offline (tidak ada jaringan atau broker tidak dapat dijangkau).');
  });

  // Log SETIAP pesan masuk di level terendah, sebelum handler apapun memprosesnya.
  // Ini mendeteksi apakah broker benar-benar mengirimkan pesan ke klien ini.
  client.on('message', (topic, rawMessage) => {
    console.log(`[MQTT] 📨 Pesan masuk — topic: "${topic}" | payload: ${rawMessage.toString()}`);
  });

  return client;
};

/**
 * Mengembalikan instance klien MQTT yang sudah diinisialisasi.
 * Melempar error jika connectMQTT() belum dipanggil sebelumnya.
 *
 * @returns {mqtt.MqttClient}
 */
const getMQTTClient = () => {
  if (!client) {
    throw new Error(
      '[MQTT] Klien belum diinisialisasi. Panggil connectMQTT() terlebih dahulu.'
    );
  }
  return client;
};

/**
 * Mempublikasikan pesan ke sebuah topic MQTT.
 *
 * @param {string} topic  - Nama topic tujuan.
 * @param {object|string} payload - Data yang akan dikirim (otomatis di-stringify jika object).
 * @param {mqtt.IClientPublishOptions} [options] - Opsi tambahan (qos, retain, dll).
 * @returns {Promise<void>}
 */
const publishMessage = (topic, payload, options = { qos: 1 }) => {
  return new Promise((resolve, reject) => {
    const message =
      typeof payload === 'object' ? JSON.stringify(payload) : payload;

    getMQTTClient().publish(topic, message, options, (error) => {
      if (error) {
        console.error(`[MQTT] ❌ Gagal publish ke topic "${topic}":`, error.message);
        return reject(error);
      }
      console.log(`[MQTT] 📤 Pesan terkirim ke topic "${topic}":`, message);
      resolve();
    });
  });
};

module.exports = { connectMQTT, getMQTTClient, publishMessage, TOPICS };
