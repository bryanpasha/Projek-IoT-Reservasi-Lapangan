'use strict';

/**
 * @file src/controllers/BookingController.js
 * @description Controller layer untuk endpoint HTTP terkait Booking.
 *
 * Tanggung jawab layer ini:
 *  - Menerima HTTP request dari client (mobile app / web).
 *  - Mengekstrak dan memvalidasi input dari request body/params/query.
 *  - Mendelegasikan logika bisnis ke BookingService.
 *  - Mengembalikan respons HTTP yang terstruktur (JSON).
 */

const bookingService = require('../services/BookingService');
const {
  SlotUnavailableError,
  InvalidQrTokenError,
} = require('../services/BookingService');

/**
 * Format respons JSON yang konsisten di seluruh API.
 *
 * @param {boolean} success    - Status keberhasilan request.
 * @param {string}  message    - Pesan singkat untuk client.
 * @param {*}       [data]     - Data payload (opsional).
 * @returns {object}
 */
const buildResponse = (success, message, data = null) => ({
  success,
  message,
  data,
});

class BookingController {
  /**
   * GET /api/bookings/availability
   * Mengecek apakah sebuah slot pada lapangan tertentu masih tersedia.
   *
   * Query params yang dibutuhkan:
   *  - fieldId     {number}
   *  - bookingDate {string} YYYY-MM-DD
   *  - startTime   {string} HH:MM
   *  - endTime     {string} HH:MM
   *
   * @param {import('express').Request}  req
   * @param {import('express').Response} res
   */
  async checkAvailability(req, res) {
    try {
      const { fieldId, bookingDate, startTime, endTime } = req.query;

      // Validasi kehadiran parameter wajib
      if (!fieldId || !bookingDate || !startTime || !endTime) {
        return res.status(400).json(
          buildResponse(false, 'Parameter fieldId, bookingDate, startTime, dan endTime wajib diisi.')
        );
      }

      const result = await bookingService.checkAvailability({
        fieldId: Number(fieldId),
        bookingDate,
        startTime,
        endTime,
      });

      return res.status(200).json(buildResponse(true, result.message, result));
    } catch (error) {
      const statusCode = error.statusCode || 500;
      const message =
        statusCode === 500
          ? 'Terjadi kesalahan internal server.'
          : error.message;

      console.error('[BookingController] checkAvailability error:', error.message);
      return res.status(statusCode).json(buildResponse(false, message));
    }
  }

  /**
   * GET /api/bookings/slots
   * Mengambil semua slot yang sudah terpesan pada lapangan dan tanggal tertentu.
   *
   * Query params:
   *  - fieldId     {number}
   *  - bookingDate {string} YYYY-MM-DD
   *
   * @param {import('express').Request}  req
   * @param {import('express').Response} res
   */
  async getBookedSlots(req, res) {
    try {
      const { fieldId, bookingDate } = req.query;

      if (!fieldId || !bookingDate) {
        return res.status(400).json(
          buildResponse(false, 'Parameter fieldId dan bookingDate wajib diisi.')
        );
      }

      const slots = await bookingService.getBookedSlots(
        Number(fieldId),
        bookingDate
      );

      return res.status(200).json(
        buildResponse(true, 'Daftar slot berhasil diambil.', { slots })
      );
    } catch (error) {
      console.error('[BookingController] getBookedSlots error:', error.message);
      return res.status(500).json(
        buildResponse(false, 'Terjadi kesalahan internal server.')
      );
    }
  }

  /**
   * POST /api/bookings
   * Membuat booking baru.
   *
   * Body JSON yang dibutuhkan:
   *  - fieldId     {number}
   *  - userId      {number}
   *  - bookingDate {string} YYYY-MM-DD
   *  - startTime   {string} HH:MM
   *  - endTime     {string} HH:MM
   *
   * @param {import('express').Request}  req
   * @param {import('express').Response} res
   */
  async createBooking(req, res) {
    try {
      const { fieldId, userId, bookingDate, startTime, endTime } = req.body;

      // Validasi semua field wajib
      if (!fieldId || !userId || !bookingDate || !startTime || !endTime) {
        return res.status(400).json(
          buildResponse(false, 'Field fieldId, userId, bookingDate, startTime, dan endTime wajib diisi.')
        );
      }

      const booking = await bookingService.createBooking({
        fieldId: Number(fieldId),
        userId: Number(userId),
        bookingDate,
        startTime,
        endTime,
      });

      return res.status(201).json(
        buildResponse(true, 'Booking berhasil dibuat.', booking)
      );
    } catch (error) {
      // Bedakan error slot sudah terisi (409) vs error lainnya
      if (error instanceof SlotUnavailableError) {
        return res.status(error.statusCode).json(
          buildResponse(false, error.message)
        );
      }

      const statusCode = error.statusCode || 500;
      const message =
        statusCode === 500 ? 'Terjadi kesalahan internal server.' : error.message;

      console.error('[BookingController] createBooking error:', error.message);
      return res.status(statusCode).json(buildResponse(false, message));
    }
  }
}

module.exports = new BookingController();
