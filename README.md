# SportSync Arena - Platform Reservasi Lapangan & Keamanan Berbasis IoT

**SportSync Arena** adalah platform reservasi lapangan olahraga (**Lapangan A - Futsal Vinyl**) yang terintegrasi langsung dengan perangkat keras Internet of Things (IoT) berbasis **ESP32**. Sistem ini mengotomatiskan nyala/mati lampu lapangan sesuai jadwal sewa pelanggan melalui protokol **MQTT**, serta dilengkapi sensor gerak **PIR anti-penyusup** dan alarm **buzzer** saat lapangan kosong di luar jam sewa.

---

## Fitur Utama

- **Reservasi Lapangan A & Jadwal Real-Time**: Pelanggan dapat melihat daftar sesi terpesan hari ini (`Terjadwal`, `Sedang Berjalan`, `Selesai`) untuk menghindari bentrok waktu, memilih durasi sewa, dan memperoleh bukti pembayaran beserta kode booking digital.
- **Validasi Jadwal 3 Lapis**: Menolak pemesanan pada tanggal yang sudah terlewat, jam mundur pada hari yang sama, serta waktu mulai/selesai di luar jam operasional (`08.00 - 22.00 WIB`).
- **Otomasi Lampu Berbasis Cron Job (10 Detik)**: Backend Node.js memantau jadwal di MySQL setiap 10 detik untuk mengirim perintah `COURT_START` (lampu menyala & PIR nonaktif sementara) dan `COURT_EXPIRED` (lampu padam, buzzer berbunyi, & PIR aktif kembali).
- **Keamanan Anti-Penyusup & Dashboard Admin**: Sensor PIR mendeteksi gerakan ilegal saat lapangan kosong, membunyikan alarm buzzer, dan memunculkan banner peringatan darurat secara *real-time* di Dashboard Admin. Pengelola juga dapat memonitor status broker MQTT, mengontrol sakelar PIR/buzzer, serta memantau status transaksi (`Terjadwal`, `Sedang Berjalan` dengan tombol `Stop Sesi`, dan `Selesai`).

---

## Persyaratan Sistem

- [Node.js](https://nodejs.org/) (versi 18 ke atas)
- [XAMPP](https://www.apachefriends.org/) (untuk menjalankan service MySQL / MariaDB)
- [Arduino IDE](https://www.arduino.cc/en/software) (untuk kompilasi dan unggah firmware ke board ESP32)
- Koneksi internet (untuk komunikasi ke MQTT Broker publik HiveMQ dan sinkronisasi waktu NTP pada ESP32)

---

## Panduan Instalasi & Menjalankan Backend

### 1. Persiapan Database (MySQL / XAMPP)
1. Buka **XAMPP Control Panel** dan aktifkan service **MySQL** (dan **Apache** jika ingin membuka phpMyAdmin).
2. Pastikan database `reservasi_lapangan_iot` tersedia (dapat dibuat manual lewat phpMyAdmin di `http://localhost/phpmyadmin` atau dibuat otomatis oleh script pada langkah 4).

### 2. Salin & Sesuaikan Konfigurasi Environment
Salin file template `.env.example` menjadi `.env`:
```bash
cp .env.example .env
```
Sesuaikan isi `.env` dengan lingkungan lokal Anda:
- **Kredensial MySQL:** Atur `DB_HOST`, `DB_USER`, `DB_PASSWORD`, dan `DB_NAME` (default XAMPP: `DB_USER=root`, `DB_PASSWORD=` kosong).
- **Topic Prefix MQTT (Penting):** Ubah `MQTT_TOPIC_PREFIX=kelompok43/` agar cocok dengan konstanta `PREFIX` pada firmware ESP32 (`esp32_lapangan.ino`).

### 3. Instalasi Dependensi Node.js
Jalankan perintah berikut di direktori root proyek:
```bash
npm install
```

### 4. Eksekusi Skrip Migrasi Database
Jalankan skrip berikut secara berurutan untuk membuat database, tabel, kolom, data default (`Lapangan A` + akun admin bawaan), dan tabel IoT:
```bash
# 1. Membuat database otomatis jika belum ada:
node src/backend/config/setup-db.js

# 2. Membuat tabel utama, skema reservasi, akun admin, dan seed Lapangan A:
node src/backend/config/migrate.js

# 3. Membuat tabel mode sensor PIR dan log peringatan intrusi:
node src/backend/config/migrate-iot.js
```

### 5. Menjalankan Server Aplikasi
Jalankan server backend + cron job scheduler:
```bash
npm start
# atau:
node src/backend/server.js
```
Server berjalan secara default pada `http://localhost:3000`:
- **Halaman Login**: `http://localhost:3000/login` (akses `/` otomatis dialihkan ke `/login`)
- **Halaman Registrasi Pelanggan**: `http://localhost:3000/register`
- **Dashboard Pelanggan**: `http://localhost:3000/dashboard`
- **Dashboard Admin**: `http://localhost:3000/admin`

**Akun Admin Bawaan (hasil `migrate.js`):**
- **Email:** `admin@sportsync.com`
- **Password:** `admin123`

*(Untuk menguji sisi pelanggan, silakan daftar akun baru melalui `/register`).*

---

## Konfigurasi MQTT Broker & Topik

Sistem menggunakan broker MQTT untuk komunikasi dua arah antara backend Node.js dan ESP32 (`esp32-gate-1` pada Lapangan A):

- **Broker Default:** `broker.hivemq.com` (Port: `1883`, QoS 1)
- **Topic Prefix Default:** `kelompok43/` (diatur melalui `MQTT_TOPIC_PREFIX` di `.env`)

Daftar topik MQTT (detail kontrak payload dapat dilihat di [MQTT_CONTRACT.md](MQTT_CONTRACT.md)):
- `kelompok43/futsal/iot/qr/response`: Perintah `COURT_START` dari cron job backend ke ESP32 saat jadwal dimulai.
- `kelompok43/futsal/iot/court/control`: Perintah kontrol perangkat (`COURT_EXPIRED`, `STOP`, dan `ALARM_OFF`).
- `kelompok43/futsal/iot/pir/motion`: Publikasi peringatan deteksi gerakan (`motion_detected: true`) dari ESP32 ke backend saat lapangan kosong.
- `kelompok43/futsal/iot/pir/command`: Perintah perubahan mode sensor PIR (`ENABLED` / `DISABLED`) dari Dashboard Admin (retained).

---

## Panduan Setup Firmware ESP32

Kode firmware sudah tersedia di repositori pada file:
```text
firmware/esp32_lapangan/esp32_lapangan.ino
```

### Library Arduino yang Dibutuhkan
Buka **Arduino IDE** -> **Sketch** -> **Include Library** -> **Manage Libraries...**, lalu instal:
1. **PubSubClient** (oleh Nick O'Leary)
   - *Tips:* Jika pesan JSON gagal diterima karena melebihi batas buffer default, ubah `#define MQTT_MAX_PACKET_SIZE` di `PubSubClient.h` menjadi minimal `512`.
2. **ArduinoJson** (versi 7, oleh Benoît Blanchon)

### Mapping Pin Hardware (ESP32 Node #1)

| Komponen | Pin ESP32 | Mode / Keterangan |
| :--- | :--- | :--- |
| **LED Merah (Lampu Lapangan A)** | `GPIO 18` | `OUTPUT` (Active-Low: `LOW` = menyala, `HIGH` = padam) |
| **Sensor Gerak PIR (HC-SR501)** | `GPIO 19` | `INPUT` (`PIR_WARMUP` 30 detik, `PIR_COOLDOWN` 30 detik) |
| **Buzzer Alarm** | `GPIO 12` | `OUTPUT` (Bunyi pendek saat sesi habis, kontinu saat intrusi) |
| **Tombol Reset Alarm** | `GPIO 5` | `INPUT_PULLUP` (Hubungkan ke `GND` untuk mematikan alarm fisik) |

### Konfigurasi Sebelum Upload ke ESP32
Buka `firmware/esp32_lapangan/esp32_lapangan.ino` lalu sesuaikan bagian konfigurasi atas:
1. Isi `WIFI_SSID` dan `WIFI_PASS` sesuai jaringan Wi-Fi 2.4 GHz yang digunakan.
2. Pastikan `MQTT_SERVER` (`"broker.hivemq.com"`), `PREFIX` (`"kelompok43/"`), `ID_LAPANGAN` (`1`), dan `DEVICE_ID` (`"esp32-gate-1"`) sama dengan pengaturan backend di `.env`.
3. Setelah terunggah, tunggu minimal 30 detik pertama agar sensor PIR menyelesaikan fase pemanasan (`PIR_WARMUP`) dan sinkronisasi waktu NTP selesai.

> **Peringatan Keamanan:** Jangan pernah melakukan *commit* atau mengunggah file firmware yang masih berisi `WIFI_SSID` dan `WIFI_PASS` pribadi ke repositori publik.

---

## Tim Pengembang & Informasi Akademik

Proyek Akhir Mata Kuliah **Praktikum Internet of Things (IoT)** - **Kelompok 43** (**Kelas Praktikum IF-F**)  
Program Studi Informatika, Fakultas Teknik Industri, Universitas Pembangunan Nasional "Veteran" Yogyakarta (2026)

| Nama Anggota | NIM | Kelas Teori |
| :--- | :--- | :--- |
| **Muhammad Naufal Alfarisi** | `123240182` | IF-E |
| **Muhammad Bryan Nabiel Pasha** | `123240186` | IF-C |
| **Muhammad Ikhsan Firdaus S** | `123240202` | IF-E |
| **Kevin Diaz Varel** | `123240220` | IF-A |

- **Dosen Pengampu:** Dr. Awang Hendrianto Pratomo, S.T., M.T.
- **Asisten Laboratorium:** Gradiva Arya Wicaksana & Muhammad Pandito Setiawan
