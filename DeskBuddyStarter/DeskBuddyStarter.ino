#include <Arduino.h>

// Example wiring for a classic ESP32-DevKitC: button on IO27, LED on IO25.
// For a different board, check its pinout before choosing these GPIO numbers.
constexpr int BUTTON_PIN = 27;
constexpr int LED_PIN = 25;
constexpr unsigned long DEBOUNCE_MS = 30;
constexpr unsigned long ALERT_MS = 4000;

bool rawPressed = false;
bool stablePressed = false;
bool alertActive = false;
unsigned long lastChange = 0;
unsigned long alertStart = 0;

void setup() {
  Serial.begin(115200);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
}

void loop() {
  const unsigned long now = millis();
  const bool pressed = digitalRead(BUTTON_PIN) == LOW;
  if (pressed != rawPressed) {
    rawPressed = pressed;
    lastChange = now;
  }

  if (rawPressed != stablePressed && now - lastChange >= DEBOUNCE_MS) {
    stablePressed = rawPressed;
    if (stablePressed) {
      alertActive = true;
      alertStart = now;
      digitalWrite(LED_PIN, HIGH);
      Serial.println("TRIGGERED");
    }
  }

  if (alertActive && now - alertStart >= ALERT_MS) {
    alertActive = false;
    digitalWrite(LED_PIN, LOW);
  }
}
