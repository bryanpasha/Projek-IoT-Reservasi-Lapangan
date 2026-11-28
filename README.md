# SportSync Arena — Platform Reservasi Lapangan Olahraga Cerdas Berbasis IoT

SportSync Arena adalah platform reservasi lapangan olahraga modern yang terintegrasi langsung dengan perangkat Internet of Things (IoT) berbasis ESP32. Sistem ini mengotomatiskan aktivasi fasilitas lapangan (seperti lampu lapangan) sesuai jadwal sewa pelanggan, serta dilengkapi fitur keamanan telemetri real-time dengan sensor anti-penyusup (PIR) dan kontrol alarm/buzzer saat lapangan berada di luar jam operasional.

---

## Fitur Utama

- **Reservasi Lapangan & Bukti Pembayaran**: Pelanggan dapat memesan jadwal lapangan, memilih slot waktu, melakukan pembayaran, dan memperoleh bukti pembayaran resmi.
- **Otomasi Lampu Lapangan**: Backend memantau jadwal sewa dan menyalakan/mematikan lampu lapangan secara otomatis via protokol MQTT.
- **Monitoring & Keamanan Anti-Penyusup**: Sensor PIR mendeteksi pergerakan ilegal di lapangan saat tidak disewa, mengirim peringatan intrusi ke dashboard admin, dan dapat membunyikan alarm/buzzer lapangan.
- **Dashboard Admin & Pelanggan**: Tampilan antarmuka yang responsif untuk mengontrol status lapangan, memantau telemetri perangkat IoT, dan mengelola transaksi sewa.

---

## Persyaratan Sistem

- [Node.js](https://nodejs.org/) (versi 18 ke atas)
- [XAMPP](https://www.apachefriends.org/) (untuk menjalankan service MySQL/MariaDB)
- [Arduino IDE](https://www.arduino.cc/en/software) (untuk kompilasi dan upload firmware ke board ESP32)
- Koneksi internet (untuk akses ke MQTT Broker publik HiveMQ)

---

## Panduan Instalasi & Menjalankan Backend

### 1. Persiapan Database (MySQL / XAMPP)
1. Buka **XAMPP Control Panel** dan aktifkan service **MySQL** (dan Apache jika diperlukan).
2. Buat database baru bernama `reservasi_lapangan_iot` (dapat dibuat manual lewat phpMyAdmin di `http://localhost/phpmyadmin` atau menggunakan script otomatis pada langkah 4).

### 2. Salin Konfigurasi Environment
Salin file template `.env.example` menjadi `.env`:
```bash
cp .env.example .env
```
Sesuaikan konfigurasi pada file `.env` dengan kredensial MySQL lokal Anda (misalnya `DB_HOST`, `DB_USER`, `DB_PASSWORD`, dan `DB_NAME`).

### 3. Instalasi Dependensi Node.js
Jalankan perintah berikut di direktori root proyek:
```bash
npm install
```

### 4. Eksekusi Skrip Migrasi Database
Jalankan skrip berikut secara berurutan untuk membuat database, tabel, kolom, data bawaan (seed), dan skema IoT:
```bash
# (Opsional) Membuat database otomatis jika belum dibuat di phpMyAdmin:
node src/backend/config/setup-db.js

# Membuat tabel dasar, skema reservasi, dan seed data bawaan:
node src/backend/config/migrate.js

# Membuat tabel mode sensor PIR dan log peringatan intrusi:
node src/backend/config/migrate-iot.js
```

### 5. Menjalankan Server Aplikasi
Jalankan server aplikasi:
```bash
node src/backend/server.js
```
Aplikasi akan aktif pada port yang ditentukan (default: `http://localhost:3000`).
- **Halaman Pelanggan / Login**: `http://localhost:3000/login`
- **Dashboard Pelanggan**: `http://localhost:3000/` (setelah masuk sebagai pelanggan)
- **Dashboard Admin**: `http://localhost:3000/admin` (setelah masuk sebagai admin)

---

## Konfigurasi MQTT Broker & Topik

Sistem menggunakan MQTT broker untuk komunikasi dua arah antara backend dan ESP32 di lapangan:

- **Broker Default**: `broker.hivemq.com` (Port: `1883`)
- **Topic Prefix**: Dapat dikonfigurasi melalui variabel `MQTT_TOPIC_PREFIX` di file `.env` (misalnya `kelompok43/` atau `kelompokXX/`) untuk mengisolasi topik agar tidak bertabrakan dengan pengguna lain pada broker publik.

Topik MQTT yang digunakan oleh sistem meliputi:
- `<MQTT_TOPIC_PREFIX>futsal/iot/court/control` : Perintah kontrol perangkat (lampu on/off, alarm on/off)
- `<MQTT_TOPIC_PREFIX>futsal/iot/pir/motion` : Laporan deteksi pergerakan dari sensor PIR
- `<MQTT_TOPIC_PREFIX>futsal/iot/pir/command` : Perintah perubahan mode sensor PIR (ENABLED/DISABLED)
- `<MQTT_TOPIC_PREFIX>futsal/iot/qr/request` & `response` : Komunikasi verifikasi token lapangan

---

## Panduan Setup Firmware ESP32

Folder penyimpanan sketch firmware:
```
firmware/esp32_lapangan/
```
Letakkan file sketch Arduino (`.ino`) Anda di dalam folder tersebut.

### Library Arduino yang Dibutuhkan
Buka **Arduino IDE** -> **Sketch** -> **Include Library** -> **Manage Libraries...**, lalu cari dan instal:
1. **PubSubClient** (oleh Nick O'Leary)
   - Digunakan untuk koneksi MQTT.
   - *Tips:* Jika payload MQTT berukuran besar, ubah definisi `#define MQTT_MAX_PACKET_SIZE` di file `PubSubClient.h` menjadi minimal `512`.
2. **ArduinoJson** (versi 7 oleh Benoît Blanchon)
   - Digunakan untuk serialisasi dan deserialisasi data format JSON.

### Konfigurasi pada Sketch ESP32
Sebelum mengunggah sketch ke ESP32:
1. Masukkan SSID dan Password jaringan Wi-Fi lokal yang digunakan.
2. Pastikan `mqtt_server` mengarah ke broker yang sama dengan backend (`broker.hivemq.com`).
3. Pastikan topic subscribe dan publish sesuai dengan prefix yang telah diatur pada file `.env` backend.
4. Hubungkan pin GPIO ESP32 ke modul relay lampu, sensor PIR, dan buzzer sesuai konfigurasi pinout hardware.

> **Peringatan Keamanan**: Jangan pernah melakukan commit atau mengunggah kode firmware yang berisi kredensial Wi-Fi atau password pribadi ke GitHub / repositori publik.
