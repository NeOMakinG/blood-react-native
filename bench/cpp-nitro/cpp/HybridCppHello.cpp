#include "HybridCppHello.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <stdexcept>
#include <string>

namespace margelo::nitro::cpphello {

// JS numbers are doubles; converting one that does not fit to int32_t is undefined behaviour.
static int32_t toInt32(double value, const char* name) {
  if (!(value >= std::numeric_limits<int32_t>::min() && value <= std::numeric_limits<int32_t>::max()) ||
      std::trunc(value) != value) {
    throw std::invalid_argument(std::string(name) + ": expected a 32-bit integer");
  }
  return static_cast<int32_t>(value);
}

double HybridCppHello::add(double a, double b) {
  int32_t sum;
  if (__builtin_add_overflow(toInt32(a, "a"), toInt32(b, "b"), &sum)) {
    throw std::runtime_error("Overflow: a + b does not fit in 32 bits");
  }
  return sum;
}

double HybridCppHello::noop() { return 0; }

double HybridCppHello::fnv1a(const std::shared_ptr<ArrayBuffer>& data) {
  const uint8_t* bytes = data->data();
  const size_t size = data->size();
  uint32_t hash = 2166136261u;
  for (size_t i = 0; i < size; ++i) hash = (hash ^ bytes[i]) * 16777619u;
  return hash;
}

bool HybridCppHello::isEven(double n) { return toInt32(n, "n") % 2 == 0; }

std::string HybridCppHello::greet(const std::string& name) { return "Hello, " + name + "!"; }

std::shared_ptr<ArrayBuffer> HybridCppHello::reverse(const std::shared_ptr<ArrayBuffer>& data) {
  const uint8_t* bytes = data->data();
  const size_t size = data->size();
  auto result = ArrayBuffer::allocate(size);
  std::reverse_copy(bytes, bytes + size, result->data());
  return result;
}

double HybridCppHello::checkedDiv(double a, double b) {
  const int32_t dividend = toInt32(a, "a");
  const int32_t divisor = toInt32(b, "b");
  if (divisor == 0) throw std::runtime_error("DivByZero: division by zero");
  if (dividend == std::numeric_limits<int32_t>::min() && divisor == -1) {
    throw std::runtime_error("Overflow: a / b does not fit in 32 bits");
  }
  return dividend / divisor;
}

}  // namespace margelo::nitro::cpphello
