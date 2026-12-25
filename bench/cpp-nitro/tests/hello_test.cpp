// Calls the module as Nitro calls it, linked with the real Nitro and JSI but without a JS engine (see run.sh).
#include <cmath>
#include <cstdio>
#include <limits>
#include <stdexcept>
#include <string>
#include <vector>

#include <NitroModules/ThreadUtils.hpp>

#include "HybridCppHello.hpp"

using margelo::nitro::ArrayBuffer;
using margelo::nitro::cpphello::HybridCppHello;

static int failures = 0;
#define CHECK(c) do { if (!(c)) { std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #c); ++failures; } } while (0)

template <typename F>
static std::string thrown(F&& call) {
  try { call(); } catch (const std::exception& e) { return e.what(); }
  return "";
}

// Nitro implements this per platform; nothing here calls it.
std::string margelo::nitro::ThreadUtils::getThreadName() { return "test"; }

int main() {
  HybridCppHello hello;
  constexpr double MAX = 2147483647.0, MIN = -2147483648.0;
  const std::string overflow = "Overflow: a + b does not fit in 32 bits";

  CHECK(hello.add(40, 2) == 42 && hello.add(-5, 2) == -3);
  CHECK(hello.add(MAX, 0) == MAX && hello.add(MIN, 0) == MIN);
  CHECK(thrown([&] { hello.add(MAX, 1); }) == overflow);
  CHECK(thrown([&] { hello.add(MIN, -1); }) == overflow);
  for (double bad : {double(NAN), double(INFINITY), 1.5, MAX + 1, MIN - 1}) {
    CHECK(thrown([&] { hello.add(bad, 1); }) == "a: expected a 32-bit integer");
    CHECK(thrown([&] { hello.isEven(bad); }) == "n: expected a 32-bit integer");
  }
  CHECK(hello.noop() == 0);
  CHECK(hello.isEven(-4) && hello.isEven(0) && !hello.isEven(7) && !hello.isEven(-7));

  CHECK(hello.greet("Neo") == "Hello, Neo!" && hello.greet("") == "Hello, !");
  CHECK(hello.greet("Zo\xC3\xAB \xF0\x9F\xA9\xB8") == "Hello, Zo\xC3\xAB \xF0\x9F\xA9\xB8!");
  CHECK(hello.greet(std::string(100000, 'x')).size() == 100008);

  CHECK(hello.fnv1a(ArrayBuffer::copy({'a'})) == 3826002220.0);
  for (size_t size : {size_t(0), size_t(1), size_t(257), size_t(3) << 20}) {
    std::vector<uint8_t> in(size);
    uint32_t hash = 2166136261u;
    for (size_t i = 0; i < size; ++i) {
      in[i] = static_cast<uint8_t>(i * 31 + (i >> 8));
      hash = (hash ^ in[i]) * 16777619u;
    }
    const auto out = hello.reverse(ArrayBuffer::copy(in));
    CHECK((std::vector<uint8_t>(out->data(), out->data() + out->size()) == std::vector<uint8_t>(in.rbegin(), in.rend())));
    CHECK(hello.fnv1a(ArrayBuffer::copy(in)) == hash);
  }
  // A detached or empty JS buffer has no data.
  const auto none = ArrayBuffer::wrap(nullptr, 0, nullptr);
  CHECK(hello.fnv1a(none) == 2166136261.0 && hello.reverse(none)->size() == 0);

  CHECK(hello.checkedDiv(7, 2) == 3 && hello.checkedDiv(-7, 2) == -3);
  CHECK(thrown([&] { hello.checkedDiv(1, 0); }) == "DivByZero: division by zero");
  CHECK(thrown([&] { hello.checkedDiv(MIN, -1); }) == "Overflow: a / b does not fit in 32 bits");

  std::printf(failures ? "%d check(s) failed\n" : "cpp-hello logic: all checks passed\n", failures);
  return failures ? 1 : 0;
}
