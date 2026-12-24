// The generated glue, called as Nitro calls it, against the real Blood library (see run.sh).
#include <cmath>
#include <cstdio>
#include <limits>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#include "BloodBridge.hpp"
#include "HybridHello.hpp"

using margelo::nitro::ArrayBuffer;
using margelo::nitro::blood::HybridHello;
namespace bridge = blood_bridge_bhello;

static int failures = 0;
#define CHECK(c) do { if (!(c)) { std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #c); ++failures; } } while (0)

static void checkEqual(int line, const std::string& got, const std::string& want) {
  if (got == want) return;
  std::printf("FAIL line %d\n  got:  %s\n  want: %s\n", line, got.c_str(), want.c_str());
  ++failures;
}
#define EQUAL(got, want) checkEqual(__LINE__, got, want)

// What the call throws, or "" when it returns.
template <typename F>
static std::string thrown(F&& call) {
  try { call(); } catch (const std::exception& e) { return e.what(); }
  return "";
}
static bool startsWith(const std::string& text, const char* start) { return text.rfind(start, 0) == 0; }

static std::shared_ptr<ArrayBuffer> buffer(std::vector<uint8_t>& bytes) {
  return ArrayBuffer::wrap(bytes.data(), bytes.size(), nullptr);
}
static std::vector<uint8_t> pattern(size_t size) {
  std::vector<uint8_t> bytes(size);
  for (size_t i = 0; i < size; ++i) bytes[i] = static_cast<uint8_t>(i * 31 + (i >> 8));
  return bytes;
}

// Registers the methods in JS, which this test does not have.
void margelo::nitro::blood::HybridHelloSpec::loadHybridMethods() {}

static HybridHello hello;

static void scalars() {
  CHECK(hello.add(40, 2) == 42);
  CHECK(hello.add(-5, 2) == -3);
  CHECK(hello.add(2147483647, 0) == 2147483647);
  CHECK(hello.add(-2147483648.0, 0) == -2147483648.0);
  CHECK(hello.noop() == 0);
  CHECK(hello.isEven(-4) && !hello.isEven(7));
}

static void integerRanges() {
  const std::string text = ": expected an integer from -2147483648 to 2147483647";
  for (double bad : {double(NAN), double(INFINITY), -double(INFINITY), 1.5, 2147483648.0, -2147483649.0}) {
    EQUAL(thrown([&] { hello.add(bad, 1); }), "a" + text);
    EQUAL(thrown([&] { hello.add(1, bad); }), "b" + text);
    EQUAL(thrown([&] { hello.checkedDiv(bad, 1); }), "a" + text);
  }
  EQUAL(thrown([] { bridge::toInt<int8_t>(128, "n"); }), "n: expected an integer from -128 to 127");
  EQUAL(thrown([] { bridge::toInt<uint8_t>(-1, "n"); }), "n: expected an integer from 0 to 255");
  EQUAL(thrown([] { bridge::toInt<uint32_t>(4294967296.0, "n"); }), "n: expected an integer from 0 to 4294967295");
  CHECK(bridge::toInt<int8_t>(-128, "n") == -128 && bridge::toInt<int8_t>(127, "n") == 127);
  CHECK(bridge::toInt<int16_t>(-32768, "n") == -32768 && bridge::toInt<uint16_t>(65535, "n") == 65535);
  CHECK(bridge::toInt<uint32_t>(4294967295.0, "n") == 4294967295u && bridge::toInt<uint32_t>(-0.0, "n") == 0);
}

static void strings() {
  EQUAL(hello.greet("Neo"), "Hello, Neo!");
  EQUAL(hello.greet(""), "Hello, !");
  const std::string utf8 = "Zo\xC3\xAB \xE6\x97\xA5\xE6\x9C\xAC \xF0\x9F\xA9\xB8";
  EQUAL(hello.greet(utf8), "Hello, " + utf8 + "!");
  CHECK(hello.greet(std::string("a\0b", 3)) == std::string("Hello, a\0b!", 11));
  // The result is 8 bytes longer than the name: around the size of the first buffer, and far above.
  for (size_t size : {size_t(247), size_t(248), size_t(249), size_t(100000)}) {
    const std::string name(size, 'x');
    EQUAL(hello.greet(name), "Hello, " + name + "!");
  }
}

static void invalidUtf8() {
  const std::string r = "\xEF\xBF\xBD";
  EQUAL(hello.greet("\xFF"), "Hello, " + r + "!");
  EQUAL(bridge::toValidUtf8(""), "");
  EQUAL(bridge::toValidUtf8("a\x80z"), "a" + r + "z");
  EQUAL(bridge::toValidUtf8("\xE6\x97"), r);                       // cut off
  EQUAL(bridge::toValidUtf8("\xF0\x9F\xA9 x"), r + " x");          // cut off by another character
  EQUAL(bridge::toValidUtf8("\xC0\xAF"), r + r);                   // overlong
  EQUAL(bridge::toValidUtf8("\xE0\x80\x80"), r + r + r);           // overlong
  EQUAL(bridge::toValidUtf8("\xED\xA0\x80"), r + r + r);           // surrogate
  EQUAL(bridge::toValidUtf8("\xF4\x90\x80\x80"), r + r + r + r);   // above U+10FFFF
  const std::string edges = "\xC2\x80\xDF\xBF\xE0\xA0\x80\xED\x9F\xBF\xEE\x80\x80\xF0\x90\x80\x80\xF4\x8F\xBF\xBF";
  EQUAL(bridge::toValidUtf8(edges), edges);
  EQUAL(bridge::toValidUtf8("\xFF" + edges + "\xFF"), r + edges + r);
}

static void bytes() {
  for (size_t size : {size_t(0), size_t(1), size_t(255), size_t(256), size_t(257), size_t(3) << 20}) {
    std::vector<uint8_t> in = pattern(size);
    const auto out = hello.reverse(buffer(in));
    CHECK(out->data() != nullptr);
    CHECK((std::vector<uint8_t>(out->data(), out->data() + out->size()) == std::vector<uint8_t>(in.rbegin(), in.rend())));
    uint32_t hash = 2166136261u;
    for (uint8_t byte : in) hash = (hash ^ byte) * 16777619u;
    CHECK(hello.fnv1a(buffer(in)) == hash);
  }
  // A detached or empty JS buffer has no data.
  const auto none = ArrayBuffer::wrap(nullptr, 0, nullptr);
  CHECK(hello.fnv1a(none) == 2166136261u);
  CHECK(hello.reverse(none)->size() == 0);
}

static void errors() {
  CHECK(hello.checkedDiv(-7, 2) == -3);
  EQUAL(thrown([] { hello.checkedDiv(1, 0); }), "[blood:DivByZero] DivByZero {}");
  CHECK(hello.checkedDiv(9, 3) == 3);
  EQUAL(thrown([] { bridge::throwError(); }), "[blood:Unknown] unknown Blood error");  // no message stored
  EQUAL(thrown([] { uint8_t out[4]; bridge::readStored(out, 4); }), "Blood lost the result of a call");
}

static void traps() {
  EQUAL(hello.greet("x"), "Hello, x!");
  for (int i = 0; i < 3; ++i) {
    const std::string trap = thrown([] { hello.add(2147483647, 1); });
    CHECK(startsWith(trap, "[blood-trap:") && trap.back() != ' ');
    if (i == 0) std::printf("overflow: %s\n", trap.c_str());
    CHECK(hello.add(1, 1) == 2);
  }
  CHECK(startsWith(thrown([] { hello.checkedDiv(-2147483648.0, -1); }), "[blood-trap:"));  // buffered
  EQUAL(hello.greet("Neo"), "Hello, Neo!");
  EQUAL(thrown([] { hello.checkedDiv(1, 0); }), "[blood:DivByZero] DivByZero {}");
  CHECK(startsWith(thrown([] { hello.fnv1a(ArrayBuffer::wrap(nullptr, 1, nullptr)); }), "[blood-trap:"));
  CHECK(hello.checkedDiv(8, 2) == 4);
}

int main() {
  const auto all = [] { scalars(); integerRanges(); strings(); invalidUtf8(); bytes(); errors(); traps(); };
  all();
  std::thread(all).join();
  std::printf(failures ? "%d check(s) failed\n" : "hello glue: all checks passed\n", failures);
  return failures ? 1 : 0;
}
