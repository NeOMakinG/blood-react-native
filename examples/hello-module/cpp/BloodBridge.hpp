#pragma once
// Nitro-independent helpers shared by the glue (and unit-tested on the host).
#include <cmath>
#include <cstdint>
#include <limits>
#include <stdexcept>
#include <string>

#include "bhello.h"

namespace blood_bridge {

// JS numbers are doubles. Reject anything that is not an exactly representable int32.
inline int32_t toI32(double v, const char* what) {
  if (!(v >= static_cast<double>(std::numeric_limits<int32_t>::min()) &&
        v <= static_cast<double>(std::numeric_limits<int32_t>::max())) ||
      std::trunc(v) != v) {
    throw std::invalid_argument(std::string(what) + ": expected a 32-bit integer");
  }
  return static_cast<int32_t>(v);
}

// A Blood trap (e.g. integer overflow) makes an export return zero and sets a thread-local
// code. Call this immediately after every export, on the same thread.
inline void throwIfTrapped(const char* fn) {
  if (blood_last_trap_code() != 0) {
    const char* msg = blood_last_trap_msg();
    throw std::runtime_error(std::string(fn) + ": Blood trap: " + (msg ? msg : "unknown"));
  }
}

}  // namespace blood_bridge
