// =====================================================================
//  Firmware ESP32 - Platform Reservasi Lapangan IoT (Kelompok 42)
//  Mengikuti MQTT_CONTRACT.md. Butuh library: PubSubClient, ArduinoJson 7
//
//  PENTING: file ini berisi password Wi-Fi. JANGAN dibagikan atau
//  di-upload ke GitHub dengan password asli di dalamnya.
// =====================================================================
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <time.h>

// ===================== EDIT BAGIAN INI SAJA ==========================
const char* WIFI_SSID   = "";            // Wi-Fi 2.4 GHz
const char* WIFI_PASS   = "";
String      QR_TOKEN    = "ISI_QR_TOKEN_DARI_BOOKING";   // bisa diganti lewat Serial Monitor
const int   ID_LAPANGAN = 1;                             // 1 = Lapangan A
const char* DEVICE_ID   = "esp32-gate-1";
// =====================================================================

// ----- Broker & topik (harus sama dengan backend) -----
const char*    MQTT_SERVER = "broker.hivemq.com";
const uint16_t MQTT_PORT   = 1883;
const String   PREFIX      = "kelompok42/";
const String   T_QR_REQ    = PREFIX + "futsal/iot/qr/request";
const String   T_QR_RES    = PREFIX + "futsal/iot/qr/response";
const String   T_CONTROL   = PREFIX + "futsal/iot/court/control";
const String   T_PIR_MOT   = PREFIX + "futsal/iot/pir/motion";
const String   T_PIR_CMD   = PREFIX + "futsal/iot/pir/command";

// ----- Pin (sesuai rangkaian) -----
const int PIN_LAMPU  = 18;  // LED merah = lampu lapangan
const int PIN_PIR    = 19;  // sensor PIR
const int PIN_BUZZER = 12;  // buzzer
const int PIN_BAYAR  = 5;   // tombol hijau (ke GND): mematikan buzzer

// ----- Pengaturan -----
const unsigned long PIR_WARMUP     = 30000;  // pemanasan PIR
const unsigned long PIR_COOLDOWN   = 30000;  // jeda antar laporan gerakan
const unsigned long BEEP_PENDEK    = 300;
const unsigned long BEEP_PANJANG   = 2000;
const unsigned long TOLERANSI_PIR  = 5000;   // PIR diabaikan sebentar setelah sesi habis / alarm dimatikan (waktu orang keluar)

// Pengaman: kalau alarm tidak dimatikan siapa pun (misalnya Wi-Fi putus dan
// tombol tidak ditekan), buzzer berhenti sendiri setelah waktu ini.
const unsigned long ALARM_MAKS = 5UL * 60UL * 1000UL;  // 5 menit

WiFiClient   wifiClient;
PubSubClient mqtt(wifiClient);

// ----- State -----
bool          lampuOn        = false;
bool          pirAktif       = true;
bool          pirPilihanAdmin = true;   // pengaturan PIR dari dashboard (dipulihkan setelah sesi)
bool          sewaBerjalan   = false;
unsigned long sewaSelesaiAt  = 0;
unsigned long pirSiapAt      = 0;
unsigned long lastGerakKirim = 0;
bool          pernahKirim    = false;
unsigned long beepSampai     = 0;
bool          waktuSinkron   = false;
bool          pirSiapDicetak = false;
bool          alarmBuzzer    = false;  // true = buzzer bunyi terus sampai tombol ditekan
unsigned long pirDiabaikanSampai = 0;
unsigned long alarmMulai     = 0;

bool          lastBtn        = HIGH;
unsigned long lastBtnChange  = 0;
unsigned long lastInfo       = 0;

// ---------------------------------------------------------------------
void beep(unsigned long ms) {
  if (alarmBuzzer) return;  // alarm sedang bunyi, jangan ditimpa
  tone(PIN_BUZZER, 1000);
  beepSampai = millis() + ms;
}

// Alarm: buzzer bunyi TERUS sampai tombol ditekan
void nyalakanAlarm(const char* sebab) {
  alarmBuzzer = true;
  alarmMulai  = millis();
  beepSampai  = 0;
  tone(PIN_BUZZER, 1000);
  Serial.printf("[BUZZER] ALARM MENYALA (%s). Tekan tombol untuk mematikan\n", sebab);
}

void matikanAlarm(const char* alasan) {
  alarmBuzzer = false;
  beepSampai  = 0;
  noTone(PIN_BUZZER);
  Serial.printf("[BUZZER] Alarm dimatikan (%s)\n", alasan);
}

void setLampu(bool on) {
  lampuOn = on;
  digitalWrite(PIN_LAMPU, on ? LOW : HIGH);
  Serial.println(on ? "[LAMPU] ON" : "[LAMPU] OFF");
}

void mulaiSewa(int durasiDetik) {
  if (durasiDetik <= 0) {
    Serial.println("[ERROR] duration_sec tidak valid, sesi tidak dimulai");
    beep(BEEP_PENDEK);
    return;
  }
  if (alarmBuzzer) matikanAlarm("sesi baru dimulai");
  setLampu(true);
  pirAktif      = false;
  sewaBerjalan  = true;
  sewaSelesaiAt = millis() + (unsigned long)durasiDetik * 1000UL;
  Serial.printf("[SESI] Mulai, durasi %d detik. PIR dinonaktifkan\n", durasiDetik);
}

void akhiriSewa() {
  setLampu(false);
  sewaBerjalan = false;
  pirAktif     = pirPilihanAdmin;  // hormati pengaturan admin (ON atau OFF)
  pirDiabaikanSampai = millis() + TOLERANSI_PIR;
  Serial.printf("[SESI] Selesai. PIR kembali ke pengaturan admin: %s\n", pirAktif ? "AKTIF" : "NONAKTIF");
}

// ---------------------------------------------------------------------
void kirimQR() {
  if (!mqtt.connected()) {
    Serial.println("[QR] Gagal kirim: belum terhubung ke broker");
    return;
  }
  JsonDocument doc;
  doc["qrToken"]  = QR_TOKEN;
  doc["deviceId"] = DEVICE_ID;
  char buf[256];
  serializeJson(doc, buf, sizeof(buf));
  mqtt.publish(T_QR_REQ.c_str(), buf);
  Serial.printf("[MQTT] kirim %s : %s\n", T_QR_REQ.c_str(), buf);
}

void kirimGerak() {
  if (!mqtt.connected()) {
    Serial.println("[PIR] Gerakan terdeteksi tapi belum terhubung ke broker");
    return;
  }
  JsonDocument doc;
  doc["deviceId"]        = DEVICE_ID;
  doc["id_lapangan"]     = ID_LAPANGAN;
  doc["motion_detected"] = true;
  struct tm ti;
  if (getLocalTime(&ti, 0)) {
    char ts[25];
    strftime(ts, sizeof(ts), "%Y-%m-%dT%H:%M:%S", &ti);
    doc["timestamp"] = ts;
  }
  char buf[320];
  serializeJson(doc, buf, sizeof(buf));
  mqtt.publish(T_PIR_MOT.c_str(), buf);
  Serial.printf("[MQTT] kirim %s : %s\n", T_PIR_MOT.c_str(), buf);
}

// ---------------------------------------------------------------------
void onMessage(char* topic, byte* payload, unsigned int length) {
  Serial.printf("[MQTT] terima %s : ", topic);
  Serial.write(payload, length);
  Serial.println();

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload, length);
  if (err) {
    Serial.printf("[ERROR] JSON tidak valid: %s\n", err.c_str());
    return;
  }

  String t = String(topic);
  const char* action = doc["action"] | "";

  if (t == T_QR_RES) {
    const char* dev = doc["deviceId"] | "";
    if (strlen(dev) > 0 && strcmp(dev, DEVICE_ID) != 0) return;  // bukan untuk alat ini
    int idlQR = doc["id_lapangan"] | ID_LAPANGAN;
    if (idlQR != ID_LAPANGAN) return;                            // untuk lapangan lain
    if (strcmp(action, "COURT_START") == 0) {
      mulaiSewa(doc["duration_sec"] | 0);
    } else if (strcmp(action, "DENY_ACCESS") == 0) {
      Serial.println("[QR] Akses ditolak");
      beep(BEEP_PENDEK);
    }
  }
  else if (t == T_CONTROL) {
    int idl = doc["id_lapangan"] | ID_LAPANGAN;
    if (idl != ID_LAPANGAN) return;
    if (strcmp(action, "STOP") == 0 || strcmp(action, "COURT_EXPIRED") == 0) {
      bool tadiBerjalan = sewaBerjalan;
      akhiriSewa();
      if ((doc["buzzer"] | false) && tadiBerjalan) nyalakanAlarm("sesi berakhir");
    }
    else if (strcmp(action, "ALARM_OFF") == 0) {
      // Buzzer dimatikan dari switch di dashboard admin
      if (alarmBuzzer) {
        matikanAlarm("dimatikan dari web admin");
        pirDiabaikanSampai = millis() + TOLERANSI_PIR;
      } else {
        Serial.println("[BUZZER] Perintah ALARM_OFF diterima, buzzer memang sedang diam");
      }
    }
  }
  else if (t == T_PIR_CMD) {
    int idl = doc["id_lapangan"] | ID_LAPANGAN;
    if (idl != ID_LAPANGAN) return;
    const char* mode = doc["pir_mode"] | "";
    if (strcmp(mode, "ENABLED") == 0 || strcmp(mode, "DISABLED") == 0) {
      pirPilihanAdmin = (strcmp(mode, "ENABLED") == 0);
      if (!sewaBerjalan) pirAktif = pirPilihanAdmin;   // selama sewa, PIR tetap mati
      Serial.printf("[PIR] Pengaturan admin: %s%s\n", pirPilihanAdmin ? "AKTIF" : "NONAKTIF",
                    sewaBerjalan ? " (berlaku setelah sewa selesai)" : "");
    }
  }
}

// ---------------------------------------------------------------------
void pastikanKoneksi() {
  static unsigned long lastWifi = 0;
  static unsigned long lastMqtt = 0;

  if (WiFi.status() != WL_CONNECTED) {
    if (millis() - lastWifi > 10000) {
      lastWifi = millis();
      Serial.println("[WIFI] Menyambung ke Wi-Fi...");
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASS);
    }
    return;
  }

  if (!waktuSinkron) {
    configTime(7 * 3600, 0, "pool.ntp.org");  // WIB
    waktuSinkron = true;
    Serial.print("[WIFI] Terhubung. IP: ");
    Serial.println(WiFi.localIP());
  }

  if (!mqtt.connected() && millis() - lastMqtt > 5000) {
    lastMqtt = millis();
    String cid = "kelompok42-esp32-" + String((uint32_t)ESP.getEfuseMac(), HEX);
    Serial.println("[MQTT] Menyambung ke broker...");
    if (mqtt.connect(cid.c_str())) {
      Serial.println("[MQTT] Terhubung");
      mqtt.subscribe(T_QR_RES.c_str());
      mqtt.subscribe(T_CONTROL.c_str());
      mqtt.subscribe(T_PIR_CMD.c_str());
      Serial.println("[MQTT] Subscribe: qr/response, court/control, pir/command");
    } else {
      Serial.printf("[MQTT] Gagal, kode %d. Coba lagi 5 detik\n", mqtt.state());
    }
  }
}

void cekTombol() {
  bool b = digitalRead(PIN_BAYAR);
  if (b != lastBtn && millis() - lastBtnChange > 50) {
    lastBtnChange = millis();
    lastBtn = b;
    if (b == LOW) {
      if (alarmBuzzer) {
        matikanAlarm("tombol ditekan");
        pirDiabaikanSampai = millis() + TOLERANSI_PIR;
      } else {
        Serial.println("[TOMBOL] Ditekan, tapi buzzer sedang tidak bunyi");
      }
    }
  }
}

void bacaSerial() {
  if (Serial.available()) {
    String s = Serial.readStringUntil('\n');
    s.trim();
    if (s.length() >= 5) {
      QR_TOKEN = s;
      Serial.println("[TOKEN] Token QR diganti menjadi: " + QR_TOKEN);
    }
  }
}

// ---------------------------------------------------------------------
void setup() {
  Serial.begin(115200);
  pinMode(PIN_PIR, INPUT);
  pinMode(PIN_BAYAR, INPUT_PULLUP);
  pinMode(PIN_LAMPU, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_LAMPU, HIGH);

  Serial.println();
  Serial.println("=== ESP32 Lapangan - Kelompok 42 ===");
  Serial.println("Ketik token QR baru di sini lalu Enter untuk mengganti token.");

  mqtt.setBufferSize(1024);  // supaya pesan JSON panjang tidak dibuang
  mqtt.setServer(MQTT_SERVER, MQTT_PORT);
  mqtt.setCallback(onMessage);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  pirSiapAt = millis() + PIR_WARMUP;
  Serial.println("[PIR] Pemanasan 30 detik...");
}

void loop() {
  pastikanKoneksi();
  if (mqtt.connected()) mqtt.loop();

  cekTombol();
  bacaSerial();

  // pengaman: alarm berhenti sendiri kalau terlalu lama tidak dimatikan
  if (alarmBuzzer && millis() - alarmMulai >= ALARM_MAKS) {
    matikanAlarm("batas waktu alarm habis (pengaman)");
    pirDiabaikanSampai = millis() + TOLERANSI_PIR;
  }

  // matikan buzzer setelah waktunya
  if (!alarmBuzzer && beepSampai != 0 && millis() >= beepSampai) {
    noTone(PIN_BUZZER);
    beepSampai = 0;
  }

  // sesi habis (hitung mundur lokal dari duration_sec)
  if (sewaBerjalan && (long)(millis() - sewaSelesaiAt) >= 0) {
    Serial.println("[SESI] Waktu habis");
    akhiriSewa();
    nyalakanAlarm("waktu sewa habis");
  }

  // PIR
  if (millis() >= pirSiapAt) {
    if (!pirSiapDicetak) {
      pirSiapDicetak = true;
      Serial.println("[PIR] Siap");
    }
    bool gerak = (digitalRead(PIN_PIR) == HIGH);
    if (pirAktif && gerak && millis() >= pirDiabaikanSampai &&
        (!pernahKirim || millis() - lastGerakKirim >= PIR_COOLDOWN)) {
      Serial.println("[PIR] Gerakan terdeteksi!");
      nyalakanAlarm("gerakan terdeteksi");
      kirimGerak();
      lastGerakKirim = millis();
      pernahKirim = true;
    }
  }

  // info ringkas tiap 10 detik
  if (millis() - lastInfo > 10000) {
    lastInfo = millis();
    Serial.printf("[INFO] wifi=%s mqtt=%s lampu=%s pir=%s buzzer=%s",
                  WiFi.status() == WL_CONNECTED ? "ok" : "putus",
                  mqtt.connected() ? "ok" : "putus",
                  lampuOn ? "ON" : "OFF",
                  pirAktif ? "AKTIF" : "NONAKTIF",
                  alarmBuzzer ? "ALARM" : "diam");
    if (sewaBerjalan) {
      long sisa = (long)(sewaSelesaiAt - millis()) / 1000;
      Serial.printf(" sisa_sewa=%ld detik", sisa < 0 ? 0 : sisa);
    }
    Serial.println();
  }
}
