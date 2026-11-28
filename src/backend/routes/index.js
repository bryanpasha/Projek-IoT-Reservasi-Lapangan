'use strict';

/**
 * @file src/routes/index.js
 * @description Aggregator semua router — mendaftarkan semua sub-router
 * ke dalam satu Express Router utama.
 *
 * Dengan pola ini, app.js hanya perlu melakukan satu import:
 *   app.use('/api', require('./routes'));
 */

const { Router } = require('express');
const bookingRoutes = require('./bookingRoutes');
const iotRoutes     = require('./iotRoutes');

const router = Router();

// ── Mount sub-routes ──────────────────────────────────────────
router.use('/bookings', bookingRoutes); // /api/bookings/*
router.use('/iot',      iotRoutes);     // /api/iot/*

// ── Health-check endpoint (berguna untuk monitoring) ──────────
router.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    service: 'platform-reservasi-iot',
  });
});

module.exports = router;
