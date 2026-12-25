// Every type through the generated glue and the real Blood library, for native.test.ts.
#include <cmath>
#include <cstdio>
#include <limits>
#include <stdexcept>
#include <string>
#include <vector>

#include "HybridTypes.hpp"

using margelo::nitro::ArrayBuffer;
using margelo::nitro::acme::types::HybridTypes;

void margelo::nitro::acme::types::HybridTypesSpec::loadHybridMethods() {}

static int failures = 0;
#define CHECK(c) do { if (!(c)) { std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #c); ++failures; } } while (0)

template <typename F>
static std::string thrown(F&& call) {
  try { call(); } catch (const std::exception& e) { return e.what(); }
  return "";
}

static HybridTypes types;

using Echo = double (HybridTypes::*)(double);
using Try = double (HybridTypes::*)(double, bool);

// Both ways a number comes back: directly, and as bytes from a function that can fail.
static void number(const char* type, Echo echo, Try attempt, std::vector<double> values) {
  for (double value : values) {
    CHECK((types.*echo)(value) == value);
    CHECK((types.*attempt)(value, false) == value);
  }
  CHECK(thrown([&] { (types.*attempt)(values[0], true); }) ==
        "[blood:Refused] Refused { reason: " + std::string(type) + " }");
}

static void refusesOutside(Echo echo, Try attempt, double min, double max) {
  for (double bad : {min - 1, max + 1, min + 0.5, double(NAN)}) {
    CHECK(thrown([&] { (types.*echo)(bad); }).starts_with("x: expected an integer from "));
    CHECK(thrown([&] { (types.*attempt)(bad, false); }).starts_with("x: expected an integer from "));
  }
}

#define INTEGER(name, T, min, max) \
  number(name, &HybridTypes::echo##T, &HybridTypes::try##T, {min, max, 0, 1}); \
  refusesOutside(&HybridTypes::echo##T, &HybridTypes::try##T, min, max)

int main() {
  INTEGER("i8", I8, -128, 127);
  INTEGER("i16", I16, -32768, 32767);
  INTEGER("i32", I32, -2147483648.0, 2147483647);
  INTEGER("u8", U8, 0, 255);
  INTEGER("u16", U16, 0, 65535);
  INTEGER("u32", U32, 0, 4294967295.0);
  number("f32", &HybridTypes::echoF32, &HybridTypes::tryF32, {0.5, -1.25, 16777216, INFINITY});
  number("f64", &HybridTypes::echoF64, &HybridTypes::tryF64, {0.1, -1e300, 5e-324, 9007199254740993.0, -INFINITY});
  CHECK(types.echoF32(0.1) == static_cast<double>(0.1f));
  // Beyond the range of float: the nearest one, which is an infinity from halfway between FLT_MAX and 2^128.
  const double max = std::numeric_limits<float>::max(), halfway = 0x1.ffffffp127;
  for (double sign : {1.0, -1.0}) {
    for (double value : {1e300, std::numeric_limits<double>::max(), halfway, double(INFINITY)}) {
      CHECK(types.echoF32(sign * value) == sign * INFINITY && types.tryF32(sign * value, false) == sign * INFINITY);
    }
    for (double value : {max, std::nextafter(max, INFINITY), std::nextafter(halfway, 0)}) {
      CHECK(types.echoF32(sign * value) == sign * max && types.tryF32(sign * value, false) == sign * max);
    }
  }
  CHECK(std::isnan(types.echoF64(NAN)) && std::isnan(types.echoF32(NAN)) && std::isnan(types.tryF32(NAN, false)));
  for (bool value : {true, false}) CHECK(types.echoBool(value) == value && types.tryBool(value, false) == value);
  CHECK(thrown([] { types.tryBool(true, true); }) == "[blood:Refused] Refused { reason: bool }");

  for (int64_t value : {INT64_MIN, INT64_MAX, int64_t(-1), int64_t(0)}) {
    CHECK(types.echoI64(value) == value && types.tryI64(value, false) == value);
  }
  for (uint64_t value : {uint64_t(0), UINT64_MAX, uint64_t(1) << 63}) {
    CHECK(types.echoU64(value) == value && types.tryU64(value, false) == value);
  }
  CHECK(thrown([] { types.tryI64(1, true); }) == "[blood:Refused] Refused { reason: i64 }");

  types.nothing(1);
  CHECK(thrown([] { types.nothing(2147483647); }).starts_with("[blood-trap:"));
  types.tryNothing(0);
  std::printf("%s\n%s\n", thrown([] { types.tryNothing(1); }).c_str(), thrown([] { types.tryNothing(2); }).c_str());
  CHECK(thrown([] { types.tryNothing(1); }).find("\xC3\xA9: \xF0\x9F\xA9\xB8") != std::string::npos);
  CHECK(thrown([] { types.tryNothing(2); }).starts_with("[blood:Broken] "));

  for (size_t size : {size_t(0), size_t(256), size_t(257), size_t(70000)}) {
    const std::string text(size, 'x');
    CHECK(types.tryStr(text, false) == text);
    CHECK(thrown([&] { types.tryStr(text, true); }) == "[blood:Refused] Refused { reason: " + text + " }");
    std::vector<uint8_t> bytes(size, 0xA5);
    const auto in = ArrayBuffer::wrap(bytes.data(), size, nullptr);
    const auto out = types.tryBytes(in, false);
    CHECK((std::vector<uint8_t>(out->data(), out->data() + out->size()) == bytes));
    CHECK(thrown([&] { types.tryBytes(in, true); }) == "[blood:Refused] Refused { reason: bytes }");
  }

  // what() has to survive as a C string: a NUL and a backslash are escaped.
  CHECK(thrown([] { types.tryStr(std::string("a\0b\\0", 5), true); }) == "[blood:Refused] Refused { reason: a\\0b\\\\0 }");

  std::vector<uint8_t> three(3);
  const auto data = ArrayBuffer::wrap(three.data(), three.size(), nullptr);
  CHECK(types.describe(-7, "b\xC3\xA9", 4000000000.0, data, true, 0.5) == "-7 b\xC3\xA9 4000000000 3 true 0.5");

  std::printf(failures ? "%d check(s) failed\n" : "all types: all checks passed\n", failures);
  return failures ? 1 : 0;
}
