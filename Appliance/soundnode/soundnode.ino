#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <cstring>

constexpr int MIC_PIN = 4;  // AO pin on Big Sound module
constexpr uint8_t BUDDY_MAC[] = {0x1C, 0x29, 0x04, 0x21, 0xD4, 0x20};
constexpr uint8_t RADIO_CHANNEL = 6;
constexpr char APPLIANCE_PACKET[] = "DeskBuddy:appliance:v1";

// Tuning parameters
constexpr int NOISE_MARGIN = 50;          // Raise to 500-600 if room noise false-triggers it
constexpr int HITS_REQUIRED = 1;           // Triggers immediately on 1 loud noise
constexpr unsigned long HIT_WINDOW_MS = 2000;
constexpr unsigned long COOLDOWN_MS = 500;

bool radioReady = false;
int baseline = 0;
int hitCount = 0;
unsigned long firstHitTime = 0;
unsigned long lastAlertTime = 0;

int readSoundAmplitude() {
  int minVal = 4095, maxVal = 0;
  unsigned long start = millis();
  while (millis() - start < 50) {
    int val = analogRead(MIC_PIN);
    if (val < minVal) minVal = val;
    if (val > maxVal) maxVal = val;
  }
  return maxVal - minVal;
}

void calibrateBaseline() {
  Serial.println("Calibrating room noise (2 sec)...");
  long total = 0;
  for (int i = 0; i < 20; i++) {
    total += readSoundAmplitude();
    delay(50);
  }
  baseline = total / 20;
  Serial.printf("Baseline: %d | Trigger threshold: %d\n", baseline, baseline + NOISE_MARGIN);
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(false);
  WiFi.disconnect();
  WiFi.setSleep(false);

  if (WiFi.setChannel(RADIO_CHANNEL) != ESP_OK || esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW setup failed");
    return;
  }

  esp_now_peer_info_t buddy = {};
  std::memcpy(buddy.peer_addr, BUDDY_MAC, sizeof(BUDDY_MAC));
  buddy.channel = RADIO_CHANNEL;
  buddy.ifidx = WIFI_IF_STA;
  buddy.encrypt = false;

  radioReady = (esp_now_add_peer(&buddy) == ESP_OK);
  Serial.println(radioReady ? "SoundNode ready" : "Could not add Buddy");

  calibrateBaseline();
}

void loop() {
  const unsigned long now = millis();
  if (now - lastAlertTime < COOLDOWN_MS) return;

  int amp = readSoundAmplitude();
  if (amp > baseline + NOISE_MARGIN) {
    if (hitCount == 0 || (now - firstHitTime > HIT_WINDOW_MS)) {
      hitCount = 1;
      firstHitTime = now;
    } else {
      hitCount++;
    }
    Serial.printf("Sound spike! (%d/%d) amp=%d\n", hitCount, HITS_REQUIRED, amp);

    if (hitCount >= HITS_REQUIRED && radioReady) {
      const auto *packet = reinterpret_cast<const uint8_t *>(APPLIANCE_PACKET);
      esp_now_send(BUDDY_MAC, packet, sizeof(APPLIANCE_PACKET));
      Serial.println(">>> SENT APPLIANCE ALERT <<<");
      hitCount = 0;
      lastAlertTime = now;
    }
    delay(150);
  }
}