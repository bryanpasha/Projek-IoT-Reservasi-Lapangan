'use strict';

/**
 * @file src/backend/repositories/BookingRepository.js
 * @description Repository layer untuk entitas Reservasi Lapangan.
 * Terintegrasi langsung dengan tabel `reservasi` dan `lapangan` di MySQL.
 */

const { pool } = require('../config/database');

class BookingRepository {
  /**
   * Mengecek apakah rentang waktu tertentu pada lapangan tertentu bentrok dengan jadwal aktif lain.
   *
   * @param {object} params
   * @param {number} params.fieldId
   * @param {string|Date} params.startTime
   * @param {string|Date} params.endTime
   * @returns {Promise<boolean>}
   */
  async isSlotTaken({ fieldId, startTime, endTime }) {
    const sql = `
      SELECT COUNT(*) AS conflict_count
      FROM reservasi
      WHERE id_lapangan = ?
        AND status_reservasi = 'aktif'
        AND waktu_mulai < ?
        AND waktu_selesai > ?
    `;

    const [rows] = await pool.execute(sql, [
      fieldId,
      endTime,
      startTime,
    ]);

    return rows[0].conflict_count > 0;
  }

  /**
   * Mengambil semua jadwal sewa aktif pada lapangan dan tanggal tertentu.
   *
   * @param {number} fieldId
   * @param {string} bookingDate - Format YYYY-MM-DD
   * @returns {Promise<Array>}
   */
  async findBookedSlotsByFieldAndDate(fieldId, bookingDate) {
    const sql = `
      SELECT id_booking, waktu_mulai, waktu_selesai, status_reservasi
      FROM reservasi
      WHERE id_lapangan = ?
        AND DATE(waktu_mulai) = ?
        AND status_reservasi = 'aktif'
      ORDER BY waktu_mulai ASC
    `;

    const [rows] = await pool.execute(sql, [fieldId, bookingDate]);
    return rows;
  }

  /**
   * Mencari satu data reservasi berdasarkan token QR (qr_token atau id_booking).
   *
   * @param {string} qrToken
   * @returns {Promise<object|null>}
   */
  async findByQrToken(qrToken) {
    const sql = `
      SELECT
        r.id_booking,
        r.id_user,
        r.id_lapangan,
        r.waktu_mulai,
        r.durasi_jam,
        r.waktu_selesai,
        r.total_harga,
        r.status_pembayaran,
        r.qr_token,
        r.status_reservasi,
        r.iot_started,
        r.created_at,
        l.nama_lapangan,
        l.kategori
      FROM reservasi r
      JOIN lapangan l ON r.id_lapangan = l.id_lapangan
      WHERE r.qr_token = ? OR r.id_booking = ?
      LIMIT 1
    `;

    const [rows] = await pool.execute(sql, [qrToken, qrToken]);
    return rows.length > 0 ? rows[0] : null;
  }

  /**
   * Mencari satu data reservasi berdasarkan id_booking.
   *
   * @param {string} idBooking
   * @returns {Promise<object|null>}
   */
  async findById(idBooking) {
    const sql = `
      SELECT r.*, l.nama_lapangan, l.kategori
      FROM reservasi r
      JOIN lapangan l ON r.id_lapangan = l.id_lapangan
      WHERE r.id_booking = ?
      LIMIT 1
    `;
    const [rows] = await pool.execute(sql, [idBooking]);
    return rows.length > 0 ? rows[0] : null;
  }

  /**
   * Memperbarui status reservasi ('aktif' | 'selesai').
   *
   * @param {string} idBooking
   * @param {'aktif'|'selesai'} newStatus
   * @returns {Promise<boolean>}
   */
  async updateStatus(idBooking, newStatus) {
    const sql = `
      UPDATE reservasi
      SET status_reservasi = ?
      WHERE id_booking = ?
    `;
    const [result] = await pool.execute(sql, [newStatus, idBooking]);
    return result.affectedRows > 0;
  }

  /**
   * Menandai bahwa sinyal start IoT (COURT_START) sudah dikirimkan untuk reservasi ini.
   *
   * @param {string} idBooking
   * @returns {Promise<boolean>}
   */
  async markIotStarted(idBooking) {
    const sql = `
      UPDATE reservasi
      SET iot_started = 1, status_reservasi = 'aktif'
      WHERE id_booking = ?
    `;
    const [result] = await pool.execute(sql, [idBooking]);
    return result.affectedRows > 0;
  }
}

module.exports = new BookingRepository();
