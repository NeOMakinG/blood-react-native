// Times every reverse in one process, interleaved: one call of each per round, so noise hits all of them equally.
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <vector>

#include "rev.h"

// As bench/cpp-nitro: allocate without zeroing, then reverse_copy.
extern "C" uint64_t cpp_reverse_copy(const uint8_t* p, size_t n) {
  std::unique_ptr<uint8_t[]> out(new uint8_t[n]);
  std::reverse_copy(p, p + n, out.get());
  return uint64_t(out[0]) + out[n - 1];
}

// Not a reverse: the floor for allocating and writing the result.
extern "C" uint64_t cpp_memcpy(const uint8_t* p, size_t n) {
  std::unique_ptr<uint8_t[]> out(new uint8_t[n]);
  std::memcpy(out.get(), p, n);
  __asm__ volatile("" : : "g"(out.get()) : "memory");
  return uint64_t(out[0]) + out[n - 1];
}

int main(int argc, char** argv) {
  const size_t size = argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 1 << 20;
  const int rounds = argc > 2 ? std::atoi(argv[2]) : 200;
  struct Entry { const char* name; uint64_t (*call)(const uint8_t*, size_t); std::vector<double> us; };
  Entry entries[] = {
      {"C++ memcpy (floor)", cpp_memcpy, {}}, {"C++ reverse_copy", cpp_reverse_copy, {}},
      {"push_loop", rev_push_loop, {}},       {"push_reserved", rev_push_reserved, {}},
      {"from_fn", rev_from_fn, {}},           {"comprehension", rev_comprehension, {}},
      {"copy_reverse", rev_copy_reverse, {}}, {"filled_index", rev_filled_index, {}},
      {"filled_slice", rev_filled_slice, {}}, {"words", rev_words, {}},
      {"spare", rev_spare, {}},           {"spare_push", rev_spare_push, {}},
  };
  std::vector<uint8_t> data(size);
  for (size_t i = 0; i < size; i++) data[i] = uint8_t(i * 31 + 7);
  if (size == 0) { std::fprintf(stderr, "size must be > 0\n"); return 2; }
  const uint64_t want = uint64_t(data[0]) + data[size - 1];
  for (int round = -20; round < rounds; round++) {  // 20 warm-up rounds
    for (auto& e : entries) {
      const auto start = std::chrono::steady_clock::now();
      const uint64_t got = e.call(data.data(), size);
      const std::chrono::duration<double, std::micro> took = std::chrono::steady_clock::now() - start;
      if (got != want || blood_cdylib_last_trap() != 0) return std::fprintf(stderr, "%s is wrong\n", e.name), 1;
      if (round >= 0) e.us.push_back(took.count());
    }
  }
  std::printf("%zu bytes, %d rounds, microseconds: median [min..max]\n", size, rounds);
  for (auto& e : entries) {
    std::sort(e.us.begin(), e.us.end());
    std::printf("%-20s %9.2f [%.2f..%.2f]\n", e.name, e.us[e.us.size() / 2], e.us.front(), e.us.back());
  }
}
