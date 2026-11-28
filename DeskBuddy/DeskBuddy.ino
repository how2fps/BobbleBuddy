#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <freertos/queue.h>
#include <cstdlib>
#include <cstring>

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
constexpr unsigned long SERVO_STEP_MS = 180;
constexpr uint16_t SERVO_CENTER_US = 1500;
constexpr uint16_t SERVO_NOD_US = 1680;
constexpr uint8_t SERVO_PWM_BITS = 12;
constexpr uint8_t RADIO_CHANNEL = 6;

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
bool servoNodState = false;
unsigned long lastServoStep = 0;
unsigned long lastDoorNods = 0;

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

void setLed(int pin, bool on) {
  digitalWrite(pin, (on != COMMON_ANODE) ? HIGH : LOW);
}

void clearLights() {
  setLed(GREEN_PIN, false);
  setLed(BLUE_PIN, false);
}

void setServoPulse(uint16_t pulseUs) {
  ledcWrite(SERVO_PIN, (static_cast<uint32_t>(pulseUs) * (1UL << SERVO_PWM_BITS)) / 20000UL);
}

void startDoorNods(unsigned long now) {
  servoSteps = 4;  // Two trips out and back.
  lastServoStep = lastDoorNods = now;
}

void beginAlert(Alert alert, unsigned long now) {
  active = alert;
  clearLights();
  servoSteps = 0;
  servoNodState = false;
  if (servoReady) setServoPulse(SERVO_CENTER_US);
  blinkState = true;
  lastBlink = now;

  if (alert == Alert::Door) {
    setLed(BLUE_PIN, true);
    if (servoReady) startDoorNods(now);
    Serial.println("ALERT: DOOR (steady blue + repeating double nod)");
  } else if (alert == Alert::Parcel) {
    setLed(BLUE_PIN, true);
    Serial.println("ALERT: PARCEL (slow blue blink)");
  } else if (alert == Alert::Appliance) {
    setLed(GREEN_PIN, true);
    if (servoReady) {
      servoNodState = true;
      setServoPulse(SERVO_NOD_US);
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
  servoNodState = false;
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

void updateAlert(unsigned long now) {
  if (active == Alert::Parcel || active == Alert::Appliance) {
    const bool appliance = active == Alert::Appliance;
    const unsigned long blinkMs = appliance ? APPLIANCE_BLINK_MS : PARCEL_BLINK_MS;
    if (now - lastBlink >= blinkMs) {
      blinkState = !blinkState;
      setLed(appliance ? GREEN_PIN : BLUE_PIN, blinkState);
      lastBlink = now;
    }
  }

  if (!servoReady) return;
  if (active == Alert::Door) {
    if (servoSteps == 0 && now - lastDoorNods >= DOOR_NOD_REPEAT_MS) startDoorNods(now);
    if (servoSteps > 0 && now - lastServoStep >= SERVO_STEP_MS) {
      setServoPulse(servoSteps % 2 == 0 ? SERVO_NOD_US : SERVO_CENTER_US);
      --servoSteps;
      lastServoStep = now;
    }
  } else if (active == Alert::Appliance && now - lastServoStep >= SERVO_STEP_MS) {
    servoNodState = !servoNodState;
    setServoPulse(servoNodState ? SERVO_NOD_US : SERVO_CENTER_US);
    lastServoStep = now;
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(GREEN_PIN, OUTPUT);
  pinMode(BLUE_PIN, OUTPUT);
  pinMode(ACK_PIN, INPUT_PULLUP);
  clearLights();
  servoReady = ledcAttach(SERVO_PIN, 50, SERVO_PWM_BITS);
  if (servoReady) setServoPulse(SERVO_CENTER_US);
  calibrateJoystick();
  startRadio();
}

void loop() {
  const unsigned long now = millis();

  Alert alert;
  while (radioQueue && xQueueReceive(radioQueue, &alert, 0) == pdTRUE) {
    requestAlert(alert, now);
  }
  while (Serial.available() > 0) {
    const int command = Serial.read();
    if (command == 'B') requestAlert(Alert::Door, now);
    if (command == 'P') requestAlert(Alert::Parcel, now);
    if (command == 'A') requestAlert(Alert::Appliance, now);
    if (command == 'C') acknowledgeAlert(now);
    if (command == 'M') printMac();
  }

  const bool clicked = joystickJustClicked(now);
  const bool moved = joystickJustMoved();
  if (clicked || moved) acknowledgeAlert(now);
  updateAlert(now);
  delay(1);
}
