# Which way to write `reverse` in Blood

`examples/hello-module` now uses the variant called **`spare`**: reserve the memory, then write each byte once.

```blood
let n = data.len()
let out: Vec<u8> = []
let i = n
let _ = out.write_spare_u8(n) { w =>
    w.push_with(n) {
        i -= 1
        data[i]
    }
}
out
```

On 1 MiB it is level with C++ on x86_64, 7 to 11% slower than C++ on the M4, and 16 to 32 times faster than the old
push loop.

## 1 MiB, 200 rounds

Microseconds. Each cell is the lowest and highest median of 3 runs.

| variant | what it does | x86_64 Linux (Ryzen AI MAX+ 395) | arm64 macOS (M4) |
|---|---|---|---|
| C++ `memcpy` | not a reverse: the lowest time possible | 16.9-18.6 | 12.3-12.7 |
| C++ `std::reverse_copy` | same as `bench/cpp-nitro`, clang `-O2` | 38.0-57.7 | 13.8-16.0 |
| `push_loop` | the old version | 283-606 | 314-325 |
| `push_reserved` | `Vec.with_capacity`, then `push` | 337-661 | 312-322 |
| `from_fn` | `Vec.from_fn` | 361-723 | 312-322 |
| `comprehension` | `[... for i in ...]` | 481-832 | 314-325 |
| `copy_reverse` | `to_vec`, then `reverse` in place | 258-437 | 149-153 |
| `filled_index` | `Vec.filled(n, 0u8)`, then write by index | 25.2-29.6 | 21.2-23.7 |
| `filled_slice` | the same through one `slice_mut` | 25.3-28.4 | 19.7-22.5 |
| `words` | 8 bytes at a time with `swap_bytes` | 25.2-27.8 | 41.0-42.3 |
| `spare_push` | `write_spare_u8`, then `push` in a loop | 17.5-19.0 | 14.8-17.7 |
| **`spare`** (used) | `write_spare_u8`, then `push_with` | 17.6-18.9 | 14.8-17.7 |

- Reserving the capacity does not help: `push` still checks and updates the length for every byte.
- The x86 C++ row is slow because plain `-O2` may only use SSE2, and Blood's host build uses AVX2. With
  `-march=x86-64-v3`, C++ takes 18.8 and `spare` 19.1 in the same run. So this is a tie, not a win for Blood.
- g++ 15 does not vectorise `std::reverse_copy`: about 380.

## Through the exported function

`bridge.cpp` calls `bhello_reverse` and `bhello_rn_read` the way the generated C++ glue does. x86_64 host,
microseconds, lowest and highest median of 3 runs.

| size | `push_loop` (old) | `filled_index` | `spare_push` | `spare` (used) |
|---|---|---|---|---|
| 64 B | 0.07-0.13 | 0.06 | 0.10 | 0.06 |
| 1 KiB | 0.82-0.85 | 0.13-0.14 | 0.20-0.21 | 0.12 |
| 1 MiB | 620-640 | 65.9-66.4 | 56.7-57.3 | 56.6-56.9 |

`spare` was chosen over the simpler `spare_push` because of the small sizes. At 1 MiB about two thirds of the 57 us
are not the reverse itself: a large result is kept on the Blood side and copied into a second buffer.

## Not measured

- Only one phone was measured, and only the in-app run: `bench/RESULTS.md` has Blood 0.32-0.35 ms vs 0.40-0.44 ms for the C++ baseline there
  (built at -O2), and the iOS Simulator numbers: the first version (push loop) took 0.678 ms
  for 1 MiB against 0.317 ms for C++; this version takes 0.189 ms. That C++ baseline is built by Xcode with its Release default
  of `-Os`, which does not vectorize the loop; at `-O2` on the same Mac the table above has C++ 7-11% faster than this Blood version.
- The machines were in use, and the x86 clock changed between runs. All variants run in turn in one process, so
  compare them within a column, not between columns.

## Run it

```sh
./run.sh                 # 1 MiB, 200 rounds; needs blood and clang++
./run.sh 64 20000        # BYTES ROUNDS
CXX=clang++-21 RUNNER="taskset -c 4" ./run.sh                                    # the x86_64 column
CXX=clang++-21 CXXFLAGS="-O2 -march=x86-64-v3" RUNNER="taskset -c 4" ./run.sh    # C++ with AVX2

# bridge.cpp, from the repository root
blood build examples/hello-module/blood --emit cdylib --rt-prefix bhello_rt --emit-header "$OUT/bhello.h" -o "$OUT/libbhello.so"
clang++-21 -std=c++20 -O2 -I "$OUT" bench/blood-reverse/bridge.cpp -L"$OUT" -lbhello -Wl,-rpath,"$OUT" -o "$OUT/bridge"
taskset -c 4 "$OUT/bridge" 1048576 200
```

Blood 0.0.22, clang 21 on Linux, Apple clang from Xcode 26.3 on macOS. `blood test` checks that all variants give the
same result for 0 to 69 bytes.
