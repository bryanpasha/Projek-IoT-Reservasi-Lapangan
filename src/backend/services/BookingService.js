'use strict';

/**
 * @file src/services/BookingService.js
 * @description Service layer untuk logika bisnis Booking.
 *
 * Tanggung jawab layer ini:
 *  - Mengorkestrasi alur bisnis: validasi, cek ketersediaan, pembuatan booking.
 *  - Memanggil BookingRepository untuk operasi database.
 *  - TIDAK boleh tahu detail query SQL — itu urusan Repository.
 *  - TIDAK boleh tahu detail HTTP request/response — itu urusan Controller.
 */

const crypto = require('crypto');
const bookingRepository = require('../repositories/BookingRepository');

// ── Custom Error Classes ──────────────────────────────────────

/**
 * Error yang dilempar ketika slot waktu yang diminta sudah terisi.
 * Memudahkan Controller membedakan jenis error dan mengembalikan HTTP status yang tepat.
 */
class SlotUnavailableError extends Error {
  constructor(message = 'Slot waktu yang dipilih sudah tidak tersedia.') {
    super(message);
    this.name = 'SlotUnavailableError';
    this.statusCode = 409; // HTTP 409 Conflict
  }
}

/**
 * Error yang dilempar ketika data booking tidak ditemukan.
 */
class BookingNotFoundError extends Error {
  constructor(message = 'Booking tidak ditemukan.') {
    super(message);
    this.name = 'BookingNotFoundError';
    this.statusCode = 404;
  }
}

/**
 * Error yang dilempar ketika token QR Code tidak valid atau sudah kedaluwarsa.
 */
class InvalidQrTokenError extends Error {
  constructor(message = 'Token QR Code tidak valid atau sudah digunakan.') {
    super(message);
    this.name = 'InvalidQrTokenError';
    this.statusCode = 422;
  }
}

// ── Service Class ─────────────────────────────────────────────

class BookingService {
  // ── Pengecekan Ketersediaan ─────────────────────────────────

  /**
   * Mengecek apakah sebuah slot tersedia untuk dipesan.
   *
   * @param {object} params
   * @param {number} params.fieldId     - ID lapangan.
   * @param {string} params.bookingDate - Tanggal (YYYY-MM-DD).
   * @param {string} params.startTime   - Jam mulai (HH:MM).
   * @param {string} params.endTime     - Jam selesai (HH:MM).
   * @returns {Promise<{available: boolean, message: string}>}
   */
  async checkAvailability({ fieldId, bookingDate, startTime, endTime }) {
    this.#validateTimeRange(startTime, endTime);

    const isTaken = await bookingRepository.isSlotTaken({
      fieldId,
      bookingDate,
      startTime,
      endTime,
    });

    return {
      available: !isTaken,
      message: isTaken
        ? 'Slot waktu tersebut sudah terpesan.'
        : 'Slot waktu tersedia.',
    };
  }

  /**
   * Mengambil daftar slot yang sudah terpesan pada lapangan dan tanggal tertentu.
   * Berguna untuk merender tampilan kalender pemilihan jadwal.
   *
   * @param {number} fieldId     - ID lapangan.
   * @param {string} bookingDate - Tanggal (YYYY-MM-DD).
   * @returns {Promise<Array>} Daftar slot yang sudah terisi.
   */
  async getBookedSlots(fieldId, bookingDate) {
    return bookingRepository.findBookedSlotsByFieldAndDate(fieldId, bookingDate);
  }

  // ── Pembuatan Booking ───────────────────────────────────────

  /**
   * Membuat booking baru setelah memvalidasi ketersediaan slot.
   * Method ini memastikan race condition diminimalkan dengan urutan:
   *   1. Cek validasi input.
   *   2. Cek ketersediaan slot di database.
   *   3. Jika tersedia, buat booking dan generate QR token.
   *
   * @param {object} bookingData
   * @param {number} bookingData.fieldId     - ID lapangan.
   * @param {number} bookingData.userId      - ID pengguna.
   * @param {string} bookingData.bookingDate - Tanggal (YYYY-MM-DD).
   * @param {string} bookingData.startTime   - Jam mulai (HH:MM).
   * @param {string} bookingData.endTime     - Jam selesai (HH:MM).
   * @returns {Promise<{id: number, qrToken: string}>} ID booking baru dan token QR.
   * @throws {SlotUnavailableError} Jika slot sudah terisi.
   */
  async createBooking({ fieldId, userId, bookingDate, startTime, endTime }) {
    // 1. Validasi rentang waktu
    this.#validateTimeRange(startTime, endTime);

    // 2. Cek ketersediaan slot
    const isTaken = await bookingRepository.isSlotTaken({
      fieldId,
      bookingDate,
      startTime,
      endTime,
    });

    if (isTaken) {
      throw new SlotUnavailableError(
        `Slot ${startTime}–${endTime} pada ${bookingDate} sudah terpesan.`
      );
    }

    // 3. Generate QR token unik (32 byte hex = 64 karakter)
    const qrToken = this.#generateQrToken();

    // 4. Simpan ke database
    const result = await bookingRepository.create({
      fieldId,
      userId,
      bookingDate,
      startTime,
      endTime,
      qrToken,
    });

    return {
      id: result.insertId,
      qrToken,
    };
  }

  // ── Validasi QR Code (digunakan oleh IoT) ──────────────────

  /**
   * Memvalidasi token QR Code yang dikirimkan oleh perangkat ESP32.
   *
   * Aturan validasi:
   *  1. Token QR harus ditemukan di tabel `reservasi` (mencocokkan qr_token atau id_booking).
   *  2. Status pembayaran harus 'success' (menolak pembayaran belum lunas).
   *  3. Status reservasi harus 'aktif'.
   *  4. Waktu sekarang harus sesuai jadwal (menolak scan terlalu awal atau sudah lewat).
   *  5. Menghitung sisa durasi (duration_sec) secara dinamis dari waktu_selesai.
   *
   * @param {string} qrToken - Token QR hasil scan ESP32.
   * @returns {Promise<{valid: boolean, duration_sec: number, booking: object}>}
   * @throws {InvalidQrTokenError}
   */
  async validateQrToken(qrToken) {
    if (!qrToken || typeof qrToken !== 'string') {
      throw new InvalidQrTokenError('Format token QR Code tidak valid.');
    }

    const token = qrToken.trim();

    // 1. Cari data reservasi di database
    const booking = await bookingRepository.findByQrToken(token);

    if (!booking) {
      throw new InvalidQrTokenError('Token QR Code tidak dikenali.');
    }

    // 2. Validasi status pembayaran
    if (booking.status_pembayaran !== 'success') {
      throw new InvalidQrTokenError(
        `Akses ditolak. Pembayaran belum lunas/terkonfirmasi (status: ${booking.status_pembayaran}).`
      );
    }

    // 3. Validasi status reservasi
    if (booking.status_reservasi !== 'aktif') {
      throw new InvalidQrTokenError(
        'Akses ditolak. Sesi reservasi sudah selesai atau telah dibatalkan.'
      );
    }

    // 4. Validasi jadwal sewa (waktu_mulai s/d waktu_selesai)
    const parseDate = (d) => {
      if (d instanceof Date) return d;
      if (typeof d === 'string') {
        return new Date(d.replace(' ', 'T'));
      }
      return new Date(d);
    };

    const now = new Date();
    const startTime = parseDate(booking.waktu_mulai);
    const endTime = parseDate(booking.waktu_selesai);

    // Toleransi scan awal maksimal 5 menit sebelum waktu sewa dimulai
    const EARLY_TOLERANCE_MS = 5 * 60 * 1000;
    if (now.getTime() < (startTime.getTime() - EARLY_TOLERANCE_MS)) {
      throw new InvalidQrTokenError(
        `Akses ditolak. Sesi belum dimulai. Jadwal mulai: ${booking.waktu_mulai}.`
      );
    }

    // Tolak scan jika waktu sewa sudah berakhir
    if (now.getTime() > endTime.getTime()) {
      throw new InvalidQrTokenError(
        `Akses ditolak. Waktu sewa telah berakhir pada ${booking.waktu_selesai}.`
      );
    }

    // 5. Hitung sisa durasi aktif lapangan dalam detik secara dinamis
    const remainingMs = endTime.getTime() - now.getTime();
    const duration_sec = Math.max(1, Math.round(remainingMs / 1000));

    // 6. Tandai bahwa IoT sudah dimulai agar cron auto-start tidak memulai ulang (tidak start 2 kali)
    if (!booking.iot_started) {
      await bookingRepository.markIotStarted(booking.id_booking);
    }

    return {
      valid: true,
      duration_sec,
      booking: {
        id_booking: booking.id_booking,
        id_lapangan: booking.id_lapangan,
        nama_lapangan: booking.nama_lapangan,
        id_user: booking.id_user,
        waktu_mulai: booking.waktu_mulai,
        waktu_selesai: booking.waktu_selesai,
        durasi_jam: booking.durasi_jam,
        total_harga: booking.total_harga,
        status_pembayaran: booking.status_pembayaran,
        status_reservasi: booking.status_reservasi,
        qr_token: booking.qr_token,
        iot_started: 1,
      },
    };
  }

  // ── Private Helpers ─────────────────────────────────────────

  /**
   * Memvalidasi bahwa startTime lebih awal dari endTime.
   *
   * @param {string} startTime - Format 'HH:MM'.
   * @param {string} endTime   - Format 'HH:MM'.
   * @throws {Error} Jika rentang waktu tidak valid.
   * @private
   */
  #validateTimeRange(startTime, endTime) {
    if (startTime >= endTime) {
      const error = new Error(
        'Jam mulai harus lebih awal dari jam selesai.'
      );
      error.statusCode = 400;
      throw error;
    }
  }

  /**
   * Menghasilkan token QR Code yang unik secara kriptografis.
   *
   * @returns {string} Token 64-karakter hexadecimal.
   * @private
   */
  #generateQrToken() {
    return crypto.randomBytes(32).toString('hex');
  }
}

// Ekspor instance Singleton agar state tidak terduplikasi
module.exports = new BookingService();

// Ekspor class error agar bisa digunakan oleh Controller
module.exports.SlotUnavailableError = SlotUnavailableError;
module.exports.BookingNotFoundError = BookingNotFoundError;
module.exports.InvalidQrTokenError = InvalidQrTokenError;
