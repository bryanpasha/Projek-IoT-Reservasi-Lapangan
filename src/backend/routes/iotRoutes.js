'use strict';

/**
 * @file src/routes/iotRoutes.js
 * @description Definisi route HTTP untuk endpoint IoT (ESP32).
 *
 * Base path: /api/iot (didefinisikan di app.js)
 *
 * Endpoint yang tersedia:
 *  POST /api/iot/validate-qr → Validasi token QR Code dari ESP32 via HTTP
 */

const { Router } = require('express');
const iotController = require('../controllers/IoTController');

const router = Router();

// ── POST /api/iot/validate-qr ─────────────────────────────────
// ESP32 mengirim token QR yang di-scan, backend memvalidasi dan
// mengembalikan instruksi (OPEN_GATE / DENY_ACCESS).
// Body: { "qrToken": "...", "deviceId": "esp32-gate-1" }
router.post(
  '/validate-qr',
  (req, res) => iotController.validateQrViaHttp(req, res)
);

module.exports = router;
