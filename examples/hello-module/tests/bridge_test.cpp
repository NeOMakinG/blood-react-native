// Host test for the glue helpers against the real Blood library.
// build: see tests/run.sh
#include <cmath>
#include <cstdio>
#include <functional>
#include <limits>
#include <stdexcept>
#include <thread>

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
  bool ok = false;
  std::thread t([&] { ok = addChecked(20, 22) == 42; });
  t.join();
  CHECK(ok);
  std::printf(failures ? "FAILED\n" : "ok\n");
  return failures ? 1 : 0;
}
