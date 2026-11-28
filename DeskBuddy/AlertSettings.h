#pragma once

#include <cstddef>
#include <cstdint>

namespace BuddySettings {
constexpr size_t EVENT_COUNT = 3;
constexpr size_t FIELDS_PER_EVENT = 5;
constexpr size_t PAYLOAD_SIZE = EVENT_COUNT * FIELDS_PER_EVENT;

enum Pace : uint8_t { Gentle, Regular, Quick };
enum Light : uint8_t { Steady, Pulse, Off };
enum Color : uint8_t { Blue, Green, Both };
enum Brightness : uint8_t { Soft, Normal, Bright };

struct Pattern {
  uint8_t nods;
  Pace pace;
  Light light;
  Color color;
  Brightness brightness;
};

struct Settings {
  Pattern patterns[EVENT_COUNT];  // Knock, Parcel Left, Appliance.
};

inline bool decode(const char *payload, size_t size, Settings &settings) {
  if (size != PAYLOAD_SIZE) return false;
  Settings decoded{};
  for (size_t i = 0; i < EVENT_COUNT; ++i) {
    const char *field = payload + i * FIELDS_PER_EVENT;
    if (field[0] < '0' || field[0] > '4') return false;
    for (size_t j = 1; j < FIELDS_PER_EVENT; ++j) {
      if (field[j] < '0' || field[j] > '2') return false;
    }
    if (field[0] == '0' && field[2] == '2') return false;
    decoded.patterns[i] = {
      static_cast<uint8_t>(field[0] - '0'),
      static_cast<Pace>(field[1] - '0'),
      static_cast<Light>(field[2] - '0'),
      static_cast<Color>(field[3] - '0'),
      static_cast<Brightness>(field[4] - '0'),
    };
  }
  settings = decoded;
  return true;
}
}
