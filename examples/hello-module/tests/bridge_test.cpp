// Host test for the glue helpers against the real Blood library.
// build: see tests/run.sh
#include <cmath>
#include <cstdio>
#include <functional>
#include <limits>
#include <stdexcept>
#include <thread>
#include <vector>

#include "../cpp/BloodBridge.hpp"

static int failures = 0;
#define CHECK(c) do { if (!(c)) { std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #c); ++failures; } } while (0)

static bool throws(const std::function<void()>& f) {
  try { f(); } catch (const std::exception&) { return true; }
  return false;
}

static double addChecked(double a, double b) {
  using namespace blood_bridge;
  int32_t r = bhello_add(toI32(a, "a"), toI32(b, "b"));
  throwIfTrapped("add");
  return r;
}

int main() {
  CHECK(addChecked(40, 2) == 42);
  CHECK(addChecked(-5, 2) == -3);
  CHECK(throws([] { addChecked(NAN, 1); }));
  CHECK(throws([] { addChecked(INFINITY, 1); }));
  CHECK(throws([] { addChecked(1.5, 1); }));
  CHECK(throws([] { addChecked(3e9, 1); }));
  CHECK(throws([] { addChecked(2147483647.0, 1); }));  // Blood overflow trap
  CHECK(addChecked(1, 1) == 2);                         // trap state resets on next success
  // empty buffer (Nitro may pass nullptr,0): FNV-1a offset basis, no trap
  CHECK(bhello_fnv1a(nullptr, 0) == 2166136261u);
  blood_bridge::throwIfTrapped("fnv1a(empty)");
  {
    uint8_t b[1] = {97};
    CHECK(bhello_fnv1a(b, 1) == 3826002220u);
  }
  {
    uint8_t b[1] = {0};
    CHECK(bhello_fnv1a(b, 0) == 2166136261u);  // non-null, length 0
  }
  {
    std::vector<uint8_t> big(1 << 20);
    for (size_t i = 0; i < big.size(); ++i) big[i] = static_cast<uint8_t>(i * 31);
    uint32_t h = 2166136261u;
    for (uint8_t v : big) h = (h ^ v) * 16777619u;
    CHECK(bhello_fnv1a(big.data(), big.size()) == h);
  }
  bhello_fnv1a(nullptr, 1);  // (NULL, n>0) traps
  CHECK(throws([] { blood_bridge::throwIfTrapped("fnv1a(null,1)"); }));
  CHECK(addChecked(1, 2) == 3);  // trap state clears
  bool ok = false;
  std::thread t([&] { ok = addChecked(20, 22) == 42; });
  t.join();
  CHECK(ok);
  std::printf(failures ? "FAILED\n" : "ok\n");
  return failures ? 1 : 0;
}
