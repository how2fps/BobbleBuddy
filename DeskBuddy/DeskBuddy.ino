#include <Arduino.h>
#include <Preferences.h>
#include <WiFi.h>
#include <esp_now.h>
#include <freertos/queue.h>
#include <cstdlib>
#include <cstring>
#include "AlertSettings.h"

constexpr int SERVO_PIN = 4;
constexpr int GREEN_PIN = 5;
constexpr int BLUE_PIN = 6;
constexpr int ACK_PIN = 9;
constexpr int JOYSTICK_X_PIN = 1;
constexpr int JOYSTICK_Y_PIN = 2;

constexpr bool COMMON_ANODE = false;
// Set false if only the joystick's SW and GND are wired.
constexpr bool ENABLE_JOYSTICK_MOVEMENT = true;
constexpr int JOYSTICK_MOVE_COUNTS = 500;
constexpr int JOYSTICK_CENTER_COUNTS = 220;
constexpr unsigned long DEBOUNCE_MS = 30;
constexpr unsigned long DOOR_NOD_REPEAT_MS = 4000;
constexpr unsigned long PARCEL_BLINK_MS = 500;
constexpr unsigned long APPLIANCE_BLINK_MS = 250;
constexpr unsigned long DOOR_NOD_STEP_MS = 130;
constexpr unsigned long APPLIANCE_BOBBLE_STEP_MS = 150;
constexpr uint16_t SERVO_CENTER_US = 1500;
constexpr uint16_t DOOR_NOD_US = 1880;
constexpr uint16_t APPLIANCE_BOBBLE_LOW_US = 1150;
constexpr uint16_t APPLIANCE_BOBBLE_HIGH_US = 1850;
constexpr uint8_t SERVO_PWM_BITS = 12;
constexpr uint8_t LED_PWM_BITS = 8;
constexpr uint8_t RADIO_CHANNEL = 6;
constexpr unsigned long CUSTOM_NOD_PERIOD_MS[] = {910, 590, 420};
constexpr uint16_t CUSTOM_NOD_US[] = {1670, 1770, 1880};
constexpr unsigned long CUSTOM_LIGHT_PERIOD_MS = 1050;
constexpr unsigned long CUSTOM_LIGHT_STEP_MS = 20;
constexpr uint8_t CUSTOM_BRIGHTNESS[] = {97, 179, 255};
constexpr char SETTINGS_NAMESPACE[] = "bobblebuddy";
constexpr char SETTINGS_KEY[] = "patterns-v1";

constexpr char RING_PACKET[] = "DeskBuddy:ring:v1";
constexpr char PARCEL_PACKET[] = "DeskBuddy:parcel:v1";
constexpr char APPLIANCE_PACKET[] = "DeskBuddy:appliance:v1";

enum class Alert : uint8_t { None, Door, Parcel, Appliance };
Alert active = Alert::None;
Alert waiting[3];
size_t waitingCount = 0;
QueueHandle_t radioQueue = nullptr;

unsigned long lastBlink = 0;
bool blinkState = false;
bool servoReady = false;
uint8_t servoSteps = 0;
bool bobbleHigh = false;
unsigned long lastServoStep = 0;
unsigned long lastDoorNods = 0;
bool greenPwm = false;
bool bluePwm = false;
BuddySettings::Settings settings{};
bool hasSettings = false;
char savedPayload[BuddySettings::PAYLOAD_SIZE + 1] = {};
unsigned long customAlertStart = 0;
unsigned long lastCustomNods = 0;
unsigned long lastCustomLight = 0;

bool ackRawPressed = false;
bool ackStablePressed = false;
unsigned long ackLastChange = 0;
int joystickCenterX = 0;
int joystickCenterY = 0;
bool joystickOffCenter = false;

void onReceive(const esp_now_recv_info_t *, const uint8_t *data, int len) {
  Alert alert = Alert::None;
  if (len == static_cast<int>(sizeof(RING_PACKET)) &&
      std::memcmp(data, RING_PACKET, sizeof(RING_PACKET)) == 0) {
    alert = Alert::Door;
  } else if (len == static_cast<int>(sizeof(PARCEL_PACKET)) &&
             std::memcmp(data, PARCEL_PACKET, sizeof(PARCEL_PACKET)) == 0) {
    alert = Alert::Parcel;
  } else if (len == static_cast<int>(sizeof(APPLIANCE_PACKET)) &&
             std::memcmp(data, APPLIANCE_PACKET, sizeof(APPLIANCE_PACKET)) == 0) {
    alert = Alert::Appliance;
  }
  if (alert != Alert::None) xQueueSend(radioQueue, &alert, 0);
}

void printMac() {
  Serial.print("Buddy MAC: ");
  Serial.println(WiFi.macAddress());
}

void startRadio() {
  radioQueue = xQueueCreate(8, sizeof(Alert));
  if (!radioQueue || !WiFi.mode(WIFI_STA)) {
    Serial.println("ESP-NOW could not start Wi-Fi or allocate the alert queue");
    return;
  }
  WiFi.setAutoReconnect(false);
  WiFi.disconnect();
  WiFi.setSleep(false);

  const int channelResult = WiFi.setChannel(RADIO_CHANNEL);
  if (channelResult != ESP_OK) {
    Serial.printf("ESP-NOW channel failed (error %d)\n", channelResult);
    return;
  }
  const esp_err_t initResult = esp_now_init();
  if (initResult != ESP_OK) {
    Serial.printf("ESP-NOW initialization failed (error %d)\n", initResult);
    return;
  }
  const esp_err_t callbackResult = esp_now_register_recv_cb(onReceive);
  if (callbackResult != ESP_OK) {
    Serial.printf("ESP-NOW receive callback failed (error %d)\n", callbackResult);
    return;
  }
  Serial.println("ESP-NOW ready");
  printMac();
}

void setLed(int pin, uint8_t level) {
  const bool pwm = pin == GREEN_PIN ? greenPwm : bluePwm;
  if (pwm) {
    ledcWrite(pin, COMMON_ANODE ? 255 - level : level);
  } else {
    digitalWrite(pin, ((level > 0) != COMMON_ANODE) ? HIGH : LOW);
  }
}

void clearLights() {
  setLed(GREEN_PIN, 0);
  setLed(BLUE_PIN, 0);
}

void setServoPulse(uint16_t pulseUs) {
  ledcWrite(SERVO_PIN, (static_cast<uint32_t>(pulseUs) * (1UL << SERVO_PWM_BITS)) / 20000UL);
}

void startDoorNods(unsigned long now) {
  servoSteps = 4;  // Two trips out and back.
  lastServoStep = lastDoorNods = now;
}

const BuddySettings::Pattern &customPattern(Alert alert) {
  return settings.patterns[static_cast<size_t>(alert) - 1];
}

void showCustomLight(const BuddySettings::Pattern &pattern, unsigned long elapsed) {
  uint8_t level = CUSTOM_BRIGHTNESS[pattern.brightness];
  if (pattern.light == BuddySettings::Off) {
    level = 0;
  } else if (pattern.light == BuddySettings::Pulse) {
    const unsigned long phase = elapsed % CUSTOM_LIGHT_PERIOD_MS;
    const unsigned long ramp = phase <= CUSTOM_LIGHT_PERIOD_MS / 2 ? phase : CUSTOM_LIGHT_PERIOD_MS - phase;
    level = level * (48 + 104 * ramp / CUSTOM_LIGHT_PERIOD_MS) / 100;
  }
  setLed(BLUE_PIN, pattern.color == BuddySettings::Green ? 0 : level);
  setLed(GREEN_PIN, pattern.color == BuddySettings::Blue ? 0 : level);
}

void startCustomNods(const BuddySettings::Pattern &pattern, unsigned long now) {
  lastCustomNods = now;
  lastServoStep = now;
  servoSteps = pattern.nods * 2 - 1;
  setServoPulse(CUSTOM_NOD_US[pattern.pace]);
}

void beginAlert(Alert alert, unsigned long now) {
  active = alert;
  clearLights();
  servoSteps = 0;
  bobbleHigh = false;
  if (servoReady) setServoPulse(SERVO_CENTER_US);
  blinkState = true;
  lastBlink = now;

  if (hasSettings) {
    const BuddySettings::Pattern &pattern = customPattern(alert);
    customAlertStart = lastCustomLight = now;
    showCustomLight(pattern, 0);
    if (servoReady && pattern.nods > 0) startCustomNods(pattern, now);
    if (alert == Alert::Door) Serial.println("ALERT: DOOR (custom)");
    if (alert == Alert::Parcel) Serial.println("ALERT: PARCEL (custom)");
    if (alert == Alert::Appliance) Serial.println("ALERT: APPLIANCE (custom)");
    return;
  }

  if (alert == Alert::Door) {
    setLed(BLUE_PIN, 255);
    if (servoReady) startDoorNods(now);
    Serial.println("ALERT: DOOR (steady blue + repeating double nod)");
  } else if (alert == Alert::Parcel) {
    setLed(BLUE_PIN, 255);
    Serial.println("ALERT: PARCEL (slow blue blink)");
  } else if (alert == Alert::Appliance) {
    setLed(GREEN_PIN, 255);
    if (servoReady) {
      bobbleHigh = true;
      setServoPulse(APPLIANCE_BOBBLE_HIGH_US);
      lastServoStep = now;
    }
    Serial.println("ALERT: APPLIANCE (fast green blink + continuous bobble)");
  }
}

void requestAlert(Alert alert, unsigned long now) {
  if (alert == active) return;
  if (active == Alert::None) {
    beginAlert(alert, now);
    return;
  }
  for (size_t i = 0; i < waitingCount; ++i) {
    if (waiting[i] == alert) return;
  }
  if (waitingCount < sizeof(waiting) / sizeof(waiting[0])) {
    waiting[waitingCount++] = alert;
  }
}

void acknowledgeAlert(unsigned long now) {
  if (active == Alert::None) return;
  Serial.println("ACK");

  active = Alert::None;
  clearLights();
  servoSteps = 0;
  bobbleHigh = false;
  if (servoReady) setServoPulse(SERVO_CENTER_US);

  if (waitingCount > 0) {
    const Alert next = waiting[0];
    for (size_t i = 1; i < waitingCount; ++i) waiting[i - 1] = waiting[i];
    --waitingCount;
    beginAlert(next, now);
  }
}

void calibrateJoystick() {
  if (!ENABLE_JOYSTICK_MOVEMENT) return;
  constexpr int samples = 8;
  analogReadResolution(12);
  int sumX = 0, sumY = 0;
  for (int i = 0; i < samples; ++i) {
    sumX += analogRead(JOYSTICK_X_PIN);
    sumY += analogRead(JOYSTICK_Y_PIN);
    delay(3);
  }
  joystickCenterX = sumX / samples;
  joystickCenterY = sumY / samples;
}

bool joystickJustClicked(unsigned long now) {
  const bool pressed = digitalRead(ACK_PIN) == LOW;
  if (pressed != ackRawPressed) {
    ackRawPressed = pressed;
    ackLastChange = now;
  }
  if (pressed == ackStablePressed || now - ackLastChange < DEBOUNCE_MS) return false;
  ackStablePressed = pressed;
  return pressed;
}

bool joystickJustMoved() {
  if (!ENABLE_JOYSTICK_MOVEMENT) return false;
  const int dx = std::abs(static_cast<int>(analogRead(JOYSTICK_X_PIN)) - joystickCenterX);
  const int dy = std::abs(static_cast<int>(analogRead(JOYSTICK_Y_PIN)) - joystickCenterY);
  if (dx <= JOYSTICK_CENTER_COUNTS && dy <= JOYSTICK_CENTER_COUNTS) joystickOffCenter = false;
  if (joystickOffCenter || (dx < JOYSTICK_MOVE_COUNTS && dy < JOYSTICK_MOVE_COUNTS)) return false;
  joystickOffCenter = true;
  return true;
}

void updateCustomAlert(unsigned long now) {
  const BuddySettings::Pattern &pattern = customPattern(active);
  if (pattern.light == BuddySettings::Pulse && now - lastCustomLight >= CUSTOM_LIGHT_STEP_MS) {
    lastCustomLight = now;
    showCustomLight(pattern, now - customAlertStart);
  }
  if (!servoReady || !pattern.nods) return;
  if (servoSteps == 0) {
    if (now - lastCustomNods >= DOOR_NOD_REPEAT_MS) startCustomNods(pattern, now);
  } else if (now - lastServoStep >= CUSTOM_NOD_PERIOD_MS[pattern.pace] / 2) {
    setServoPulse(servoSteps % 2 == 0 ? CUSTOM_NOD_US[pattern.pace] : SERVO_CENTER_US);
    --servoSteps;
    lastServoStep = now;
  }
}

void updateAlert(unsigned long now) {
  if (active == Alert::None) return;
  if (hasSettings) {
    updateCustomAlert(now);
    return;
  }
  if (active == Alert::Parcel || active == Alert::Appliance) {
    const bool appliance = active == Alert::Appliance;
    const unsigned long blinkMs = appliance ? APPLIANCE_BLINK_MS : PARCEL_BLINK_MS;
    if (now - lastBlink >= blinkMs) {
      blinkState = !blinkState;
      setLed(appliance ? GREEN_PIN : BLUE_PIN, blinkState ? 255 : 0);
      lastBlink = now;
    }
  }

  if (!servoReady) return;
  if (active == Alert::Door) {
    if (servoSteps == 0 && now - lastDoorNods >= DOOR_NOD_REPEAT_MS) startDoorNods(now);
    if (servoSteps > 0 && now - lastServoStep >= DOOR_NOD_STEP_MS) {
      setServoPulse(servoSteps % 2 == 0 ? DOOR_NOD_US : SERVO_CENTER_US);
      --servoSteps;
      lastServoStep = now;
    }
  } else if (active == Alert::Appliance && now - lastServoStep >= APPLIANCE_BOBBLE_STEP_MS) {
    bobbleHigh = !bobbleHigh;
    setServoPulse(bobbleHigh ? APPLIANCE_BOBBLE_HIGH_US : APPLIANCE_BOBBLE_LOW_US);
    lastServoStep = now;
  }
}

void loadSettings() {
  Preferences store;
  if (!store.begin(SETTINGS_NAMESPACE, true)) return;
  char payload[BuddySettings::PAYLOAD_SIZE + 1] = {};
  const size_t read = store.getBytesLength(SETTINGS_KEY) == BuddySettings::PAYLOAD_SIZE ?
    store.getBytes(SETTINGS_KEY, payload, BuddySettings::PAYLOAD_SIZE) : 0;
  store.end();
  if (BuddySettings::decode(payload, read, settings)) {
    std::memcpy(savedPayload, payload, sizeof(savedPayload));
    hasSettings = true;
  }
}

bool saveSettings(const char *payload) {
  Preferences store;
  if (!store.begin(SETTINGS_NAMESPACE, false)) return false;
  const size_t written = store.putBytes(SETTINGS_KEY, payload, BuddySettings::PAYLOAD_SIZE);
  store.end();
  return written == BuddySettings::PAYLOAD_SIZE;
}

void settingsReply(const char *id, const char *status, const char *value) {
  Serial.printf("@buddy1 %s %s %s\n", id, status, value);
}

void handleSettingsLine(char *line) {
  constexpr char prefix[] = "@buddy1 ";
  if (std::strncmp(line, prefix, sizeof(prefix) - 1) != 0) return;
  char *command = line + sizeof(prefix) - 1;
  char *id = std::strchr(command, ' ');
  if (!id) return;
  *id++ = '\0';
  char *payload = std::strchr(id, ' ');
  if (payload) *payload++ = '\0';
  if (std::strlen(id) != 8 || std::strspn(id, "0123456789abcdef") != 8) return;

  if (std::strcmp(command, "get") == 0 && !payload) {
    settingsReply(id, "config", hasSettings ? savedPayload : "default");
    return;
  }
  if (std::strcmp(command, "set") != 0) {
    settingsReply(id, "error", "command");
    return;
  }
  BuddySettings::Settings next;
  if (!payload || !BuddySettings::decode(payload, std::strlen(payload), next)) {
    settingsReply(id, "error", "invalid");
    return;
  }
  const bool changed = !hasSettings || std::strcmp(savedPayload, payload) != 0;
  if (changed && !saveSettings(payload)) {
    settingsReply(id, "error", "storage");
    return;
  }
  if (changed) {
    settings = next;
    std::memcpy(savedPayload, payload, sizeof(savedPayload));
    hasSettings = true;
    if (active != Alert::None) beginAlert(active, millis());
  }
  settingsReply(id, "saved", savedPayload);
}

void handleSerialByte(char byte, unsigned long now) {
  static char line[56];
  static size_t length = 0;
  static bool framed = false;
  static bool overflow = false;
  if (byte == '@') {
    framed = true;
    overflow = false;
    length = 0;
  }
  if (framed) {
    if (byte == '\n') {
      line[length] = '\0';
      if (!overflow) handleSettingsLine(line);
      framed = false;
    } else if (byte != '\r') {
      if (byte >= ' ' && byte <= '~' && length < sizeof(line) - 1) line[length++] = byte;
      else overflow = true;
    }
    return;
  }
  if (byte == 'B') requestAlert(Alert::Door, now);
  if (byte == 'P') requestAlert(Alert::Parcel, now);
  if (byte == 'A') requestAlert(Alert::Appliance, now);
  if (byte == 'C') acknowledgeAlert(now);
  if (byte == 'M') printMac();
}

void setup() {
  Serial.begin(115200);
  pinMode(GREEN_PIN, OUTPUT);
  pinMode(BLUE_PIN, OUTPUT);
  pinMode(ACK_PIN, INPUT_PULLUP);
  clearLights();
  servoReady = ledcAttach(SERVO_PIN, 50, SERVO_PWM_BITS);
  if (servoReady) setServoPulse(SERVO_CENTER_US);
  greenPwm = ledcAttach(GREEN_PIN, 2000, LED_PWM_BITS);
  bluePwm = ledcAttach(BLUE_PIN, 2000, LED_PWM_BITS);
  clearLights();
  loadSettings();
  calibrateJoystick();
  startRadio();
}

void loop() {
  const unsigned long radioTime = millis();

  Alert alert;
  while (radioQueue && xQueueReceive(radioQueue, &alert, 0) == pdTRUE) {
    requestAlert(alert, radioTime);
  }
  for (unsigned int count = 0; count < 64 && Serial.available() > 0; ++count) {
    handleSerialByte(static_cast<char>(Serial.read()), millis());
  }

  const unsigned long now = millis();
  const bool clicked = joystickJustClicked(now);
  const bool moved = joystickJustMoved();
  if (clicked || moved) acknowledgeAlert(now);
  updateAlert(now);
  delay(1);
}
