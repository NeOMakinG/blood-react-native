// Times reverse the way the generated C++ glue calls it (BloodBridge.hpp, callBytes): a first call with a small
// buffer, then bhello_rn_read into a buffer of the right size. Link with libbhello of examples/hello-module.
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <vector>

#include "bhello.h"

int main(int argc, char** argv) {
  const size_t size = argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 1 << 20;
  const int rounds = argc > 2 ? std::atoi(argv[2]) : 200;
  constexpr size_t FIRST_BUFFER = 256;
  std::vector<uint8_t> data(size);
  for (size_t i = 0; i < size; i++) data[i] = uint8_t(i * 31 + 7);
  std::vector<double> us;
  for (int round = -20; round < rounds; round++) {
    const auto start = std::chrono::steady_clock::now();
    std::unique_ptr<uint8_t[]> out(new uint8_t[FIRST_BUFFER]);
    const uint64_t n = bhello_reverse(data.data(), size, out.get(), FIRST_BUFFER);
    if (n > FIRST_BUFFER) {
      out.reset(new uint8_t[n]);
      if (bhello_rn_read(out.get(), n) != n) return 1;
    }
    const std::chrono::duration<double, std::micro> took = std::chrono::steady_clock::now() - start;
    if (n != size || !std::equal(data.rbegin(), data.rend(), out.get())) return std::fprintf(stderr, "wrong result\n"), 1;
    if (round >= 0) us.push_back(took.count());
  }
  std::sort(us.begin(), us.end());
  std::printf("%zu bytes, %d rounds: %.2f us [%.2f..%.2f]\n", size, rounds, us[us.size() / 2], us.front(), us.back());
}
