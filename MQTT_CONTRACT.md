# MQTT Contract — SportSync IoT Arena (Kelompok 42)

> Dokumen ini mendeskripsikan **kontrak MQTT yang berlaku saat ini** berdasarkan kode nyata.
> Simpan dan bagikan ke teman yang mengerjakan firmware ESP32.

---

## Broker & Koneksi

| Parameter | Nilai |
|-----------|-------|
| **Host** | `broker.hivemq.com` |
| **Port** | `1883` (TCP, tanpa TLS) |
| **Username** | Tidak diperlukan |
| **Password** | Tidak diperlukan |
| **Client ID Backend** | `backend-kelompok42-<timestamp>` (otomatis) |
| **Client ID ESP32** | Bebas, contoh: `esp32-kelompok42-1` |

Untuk mengubah host/port tanpa ubah kode, edit file `.env`:
```
MQTT_HOST=broker.hivemq.com
MQTT_PORT=1883
MQTT_TOPIC_PREFIX=kelompok42/
```

---

## Daftar Topic Lengkap

Semua topic menggunakan prefix `kelompok42/` (dikonfigurasi via `MQTT_TOPIC_PREFIX`).

| Nama Internal | Topic Lengkap | Arah |
|--------------|---------------|------|
| `QR_REQUEST` | `kelompok42/futsal/iot/qr/request` | ESP32 → Backend |
| `QR_RESPONSE` | `kelompok42/futsal/iot/qr/response` | Backend → ESP32 |
| `COURT_CONTROL` | `kelompok42/futsal/iot/court/control` | Backend → ESP32 |
| `PIR_MOTION` | `kelompok42/futsal/iot/pir/motion` | ESP32 → Backend |
| `PIR_COMMAND` | `kelompok42/futsal/iot/pir/command` | Backend → ESP32 |

---

## Payload Lengkap Per Topic

---

### 1. `kelompok42/futsal/iot/qr/request` — ESP32 → Backend

Dikirim ESP32 saat tombol hijau (GPIO 5) ditekan, sebagai pengganti scan QR.

```json
{
  "qrToken": "abc123def456...",
  "deviceId": "esp32-kelompok42-1"
}
```

| Field | Tipe | Keterangan |
|-------|------|------------|
| `qrToken` | string | Token QR dari tiket booking. Ambil dari kolom `qr_token` di tabel `reservasi`. Simpan sebagai konstanta di atas sketch, bisa diubah via Serial Monitor. |
| `deviceId` | string | ID bebas untuk identifikasi di log backend. |

---

### 2. `kelompok42/futsal/iot/qr/response` — Backend → ESP32

Dikirim backend sesaat setelah menerima `qr/request`.

#### Jika QR valid → akses diizinkan:
```json
{
  "deviceId": "esp32-kelompok42-1",
  "action": "COURT_START",
  "id_lapangan": 1,
  "id_booking": "BK-1731234567890",
  "duration_sec": 3600,
  "relay": "ON",
  "led": "RED",
  "pir_mode": "DISABLED",
  "message": "QR Code valid. Lapangan diaktifkan.",
  "booking": {
    "id_booking": "BK-1731234567890",
    "id_lapangan": 1,
    "waktu_mulai": "2025-11-12 16:00:00",
    "waktu_selesai": "2025-11-12 17:00:00",
    "durasi_jam": 1
  }
}
```

#### Jika QR tidak valid → akses ditolak:
```json
{
  "deviceId": "esp32-kelompok42-1",
  "action": "DENY_ACCESS",
  "message": "Token QR Code tidak dikenali.",
  "booking": null
}
```

**Pemetaan ke hardware:**

| Field | Nilai | Yang Dilakukan ESP32 |
|-------|-------|----------------------|
| `action` | `"COURT_START"` | Nyalakan LED merah (GPIO 18 HIGH), matikan buzzer, nonaktifkan proses interrupt PIR |
| `action` | `"DENY_ACCESS"` | Bunyikan buzzer (GPIO 12) singkat 1–2 detik, jangan ubah LED |
| `duration_sec` | angka (misal 3600) | **Gunakan nilai ini** untuk countdown timer internal ESP32. Jangan hardcode durasi. |
| `relay` | `"ON"` | LED merah GPIO 18 = HIGH |
| `pir_mode` | `"DISABLED"` | Hentikan pemrosesan interrupt PIR (sensor tetap bisa mendeteksi secara fisik, tapi ESP32 abaikan) |

---

### 3. `kelompok42/futsal/iot/court/control` — Backend → ESP32

Dikirim dalam dua kondisi:
- **Manual oleh admin** (klik "Stop Sesi" di dashboard) → `action: "STOP"`
- **Otomatis oleh cron** (saat waktu sewa habis, setiap 10 detik) → `action: "COURT_EXPIRED"`

```json
{
  "action": "COURT_EXPIRED",
  "id_booking": "BK-1731234567890",
  "id_lapangan": 1,
  "relay": "OFF",
  "led": "OFF",
  "buzzer": true,
  "pir_mode": "ENABLED"
}
```

Untuk pesan manual (Stop Sesi oleh admin), payload berbeda sedikit:
```json
{
  "action": "STOP",
  "id_booking": "BK-1731234567890",
  "id_lapangan": 1
}
```

**Pemetaan ke hardware (berlaku untuk kedua `action`):**

| Field | Nilai | Yang Dilakukan ESP32 |
|-------|-------|----------------------|
| `action` | `"STOP"` atau `"COURT_EXPIRED"` | Perlakukan sama: akhiri sesi |
| `relay` / `led` | `"OFF"` | Matikan LED merah (GPIO 18 = LOW) |
| `buzzer` | `true` | Bunyikan buzzer (GPIO 12) singkat sebagai tanda sesi selesai |
| `pir_mode` | `"ENABLED"` | Aktifkan kembali pemrosesan interrupt PIR |

---

### 4. `kelompok42/futsal/iot/pir/motion` — ESP32 → Backend

Dikirim ESP32 saat sensor PIR (GPIO 19) mendeteksi gerakan **dan** mode PIR sedang aktif.

```json
{
  "deviceId": "esp32-kelompok42-1",
  "id_lapangan": 1,
  "motion_detected": true,
  "timestamp": "2025-11-12T16:30:00"
}
```

| Field | Tipe | Keterangan |
|-------|------|------------|
| `deviceId` | string | ID perangkat |
| `id_lapangan` | number | **Wajib.** ID lapangan (1–4) sesuai tabel `lapangan` di database |
| `motion_detected` | boolean | Harus `true` agar diproses backend |
| `timestamp` | string | Waktu deteksi, format ISO 8601. Bisa pakai `millis()` dikonversi atau string tetap jika ESP32 tidak punya RTC. |

**Catatan backend:**
- Jika lapangan sedang ada booking aktif → diabaikan.
- Jika mode PIR `DISABLED` → diabaikan.
- Cooldown 30 detik per lapangan (spam dicegah di backend).
- Jika lolos semua cek → disimpan ke tabel `intrusion_alerts` → dashboard admin menampilkan banner merah dalam 5 detik berikutnya.

---

### 5. `kelompok42/futsal/iot/pir/command` — Backend → ESP32

Dikirim backend saat admin menggeser toggle PIR di dashboard.

```json
{
  "id_lapangan": 1,
  "pir_mode": "ENABLED"
}
```

| Field | Nilai | Yang Dilakukan ESP32 |
|-------|-------|----------------------|
| `pir_mode` | `"ENABLED"` | Aktifkan pemrosesan interrupt PIR (GPIO 19). Jika ada gerakan → publish ke `pir/motion` + bunyikan buzzer |
| `pir_mode` | `"DISABLED"` | Matikan pemrosesan interrupt PIR. Buzzer tidak berbunyi. |

**Topic ini di-publish dengan `retain: true`** — artinya ESP32 yang baru reconnect langsung menerima state terbaru tanpa harus menunggu perubahan berikutnya.

---

## Checklist Firmware untuk Teman (ESP32)

### Pin yang Digunakan
```
GPIO 18 → LED merah (lampu lapangan)
GPIO 19 → Sensor PIR
GPIO 12 → Buzzer
GPIO 5  → Tombol hijau (pengganti QR scanner)
```

### Konstanta yang Perlu Diubah di Sketch

Taruh di bagian atas sketch agar mudah diubah:
```cpp
// ── Konfigurasi MQTT ──────────────────────────────────────
const char* MQTT_BROKER   = "broker.hivemq.com";
const int   MQTT_PORT     = 1883;
const char* MQTT_CLIENT_ID = "esp32-kelompok42-1"; // harus unik

// ── Topics ────────────────────────────────────────────────
const char* TOPIC_QR_REQUEST    = "kelompok42/futsal/iot/qr/request";
const char* TOPIC_QR_RESPONSE   = "kelompok42/futsal/iot/qr/response";
const char* TOPIC_COURT_CONTROL = "kelompok42/futsal/iot/court/control";
const char* TOPIC_PIR_MOTION    = "kelompok42/futsal/iot/pir/motion";
const char* TOPIC_PIR_COMMAND   = "kelompok42/futsal/iot/pir/command";

// ── QR Token ──────────────────────────────────────────────
// Salin nilai kolom qr_token dari database untuk booking yang ingin diuji.
// Bisa juga diubah via Serial Monitor saat runtime.
String QR_TOKEN = "GANTI_DENGAN_TOKEN_DARI_DATABASE";

// ── ID Lapangan ───────────────────────────────────────────
const int ID_LAPANGAN = 1; // Sesuaikan dengan lapangan yang digunakan
```

### Alur yang Harus Diimplementasi

**Saat tombol hijau (GPIO 5) ditekan:**
1. Publish ke `kelompok42/futsal/iot/qr/request`:
   ```json
   {"qrToken": "<QR_TOKEN>", "deviceId": "<MQTT_CLIENT_ID>"}
   ```

**Saat menerima pesan di `kelompok42/futsal/iot/qr/response`:**
- Cek field `action`:
  - `"COURT_START"` → GPIO 18 HIGH (LED ON), matikan interrupt PIR, mulai countdown dari `duration_sec`
  - `"DENY_ACCESS"` → Bunyikan buzzer (GPIO 12) 1–2 detik

**Saat countdown habis (duration_sec = 0) ATAU saat terima pesan di `kelompok42/futsal/iot/court/control`:**
- `action == "STOP"` atau `"COURT_EXPIRED"` → GPIO 18 LOW (LED OFF), bunyikan buzzer singkat, aktifkan interrupt PIR

**Saat sensor PIR (GPIO 19) mendeteksi gerakan DAN mode PIR = ENABLED:**
1. Bunyikan buzzer (GPIO 12)
2. Publish ke `kelompok42/futsal/iot/pir/motion`:
   ```json
   {"deviceId": "<MQTT_CLIENT_ID>", "id_lapangan": <ID_LAPANGAN>, "motion_detected": true, "timestamp": "2025-01-01T00:00:00"}
   ```

**Saat menerima pesan di `kelompok42/futsal/iot/pir/command`:**
- `pir_mode == "ENABLED"` → aktifkan interrupt PIR
- `pir_mode == "DISABLED"` → matikan interrupt PIR

**Subscribe yang diperlukan saat startup:**
```cpp
mqttClient.subscribe(TOPIC_QR_RESPONSE);
mqttClient.subscribe(TOPIC_COURT_CONTROL);
mqttClient.subscribe(TOPIC_PIR_COMMAND);
```

---

## Cara Test dengan MQTT Explorer

1. Buka MQTT Explorer
2. Sambungkan ke `broker.hivemq.com` port `1883` (tanpa username/password)
3. Subscribe ke `kelompok42/#` (wildcard — semua topic dengan prefix kelompok42)
4. Jalankan server: `node src/backend/server.js`
5. Lihat [Server] menampilkan: `✅ Terhubung ke broker: mqtt://broker.hivemq.com:1883`

---

*Dibuat berdasarkan kode aktual pada 2026-11-12.*
*File yang diaudit: `src/backend/config/mqtt.js`, `src/backend/controllers/IoTController.js`, `src/backend/server.js`, `src/backend/app.js`*
