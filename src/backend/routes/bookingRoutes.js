'use strict';

/**
 * @file src/routes/bookingRoutes.js
 * @description Definisi route HTTP untuk endpoint Booking.
 *
 * Base path: /api/bookings (didefinisikan di app.js)
 *
 * Endpoint yang tersedia:
 *  GET  /api/bookings/availability  → Cek ketersediaan slot
 *  GET  /api/bookings/slots         → Daftar slot terpesan
 *  POST /api/bookings               → Buat booking baru
 */

const { Router } = require('express');
const bookingController = require('../controllers/BookingController');

const router = Router();

// ── GET /api/bookings/availability ───────────────────────────
// Mengecek apakah sebuah slot masih tersedia.
// Query: ?fieldId=1&bookingDate=2024-12-25&startTime=09:00&endTime=10:00
router.get(
  '/availability',
  (req, res) => bookingController.checkAvailability(req, res)
);

// ── GET /api/bookings/slots ───────────────────────────────────
// Mengambil semua slot yang terpesan pada lapangan dan tanggal tertentu.
// Query: ?fieldId=1&bookingDate=2024-12-25
router.get(
  '/slots',
  (req, res) => bookingController.getBookedSlots(req, res)
);

// ── POST /api/bookings ────────────────────────────────────────
// Membuat booking baru.
// Body: { fieldId, userId, bookingDate, startTime, endTime }
router.post(
  '/',
  (req, res) => bookingController.createBooking(req, res)
);

module.exports = router;
