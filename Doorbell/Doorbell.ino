#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <cstring>

#if defined(CONFIG_IDF_TARGET_ESP32C6)
constexpr int KNOCK_PIN = 18, PARCEL_PIN = 19;
#else
constexpr int KNOCK_PIN = 4, PARCEL_PIN = 5;
#endif

// Station MAC printed by the DeskBuddy receiver.
constexpr uint8_t BUDDY_MAC[] = {0x1C, 0x29, 0x04, 0x21, 0xD4, 0x20};
constexpr uint8_t RADIO_CHANNEL = 6;
constexpr char RING_PACKET[] = "DeskBuddy:ring:v1";
constexpr char PARCEL_PACKET[] = "DeskBuddy:parcel:v1";
constexpr unsigned long DEBOUNCE_MS = 30;

struct DoorButton {
  int pin;
  const char *packet;
  size_t length;
  bool rawPressed;
  bool stablePressed;
  unsigned long lastChange;
};

DoorButton buttons[] = {
  {KNOCK_PIN, RING_PACKET, sizeof(RING_PACKET), false, false, 0},
  {PARCEL_PIN, PARCEL_PACKET, sizeof(PARCEL_PACKET), false, false, 0},
};
bool radioReady = false;

void setup() {
  Serial.begin(115200);
  for (const auto &button : buttons) pinMode(button.pin, INPUT_PULLUP);
  const uint8_t emptyMac[6] = {};
  if (std::memcmp(BUDDY_MAC, emptyMac, sizeof(BUDDY_MAC)) == 0) {
    Serial.println("Set BUDDY_MAC to the address printed by Buddy.");
    return;
  }

  if (!WiFi.mode(WIFI_STA)) {
    Serial.println("ESP-NOW could not start Wi-Fi");
    return;
  }
  WiFi.setAutoReconnect(false);
  WiFi.disconnect();
  WiFi.setSleep(false);
  const int channelResult = WiFi.setChannel(RADIO_CHANNEL);
  if (channelResult != ESP_OK) {
    Serial.printf("ESP-NOW could not set channel %u (error %d)\n", RADIO_CHANNEL, channelResult);
    return;
  }
  const esp_err_t initResult = esp_now_init();
  if (initResult != ESP_OK) {
    Serial.printf("ESP-NOW initialization failed (error %d)\n", initResult);
    return;
  }

  esp_now_peer_info_t buddy = {};
  std::memcpy(buddy.peer_addr, BUDDY_MAC, sizeof(BUDDY_MAC));
  buddy.channel = RADIO_CHANNEL;
  buddy.ifidx = WIFI_IF_STA;
  buddy.encrypt = false;
  radioReady = esp_now_add_peer(&buddy) == ESP_OK;
  Serial.println(radioReady ? "Doorbell ready" : "Could not add Buddy as a peer");
}

void loop() {
  const unsigned long now = millis();
  for (auto &button : buttons) {
    const bool pressed = digitalRead(button.pin) == LOW;
    if (pressed != button.rawPressed) {
      button.rawPressed = pressed;
      button.lastChange = now;
    }
    if (pressed == button.stablePressed || now - button.lastChange < DEBOUNCE_MS) continue;

    button.stablePressed = pressed;
    if (!pressed || !radioReady) continue;
    const auto *packet = reinterpret_cast<const uint8_t *>(button.packet);
    const esp_err_t result = esp_now_send(BUDDY_MAC, packet, button.length);
    Serial.println(result == ESP_OK ? button.packet : "Could not send button press");
  }
  delay(1);
}
