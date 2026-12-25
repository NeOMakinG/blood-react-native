#!/bin/sh
# Builds the same two bugs in Blood, C++ and Rust and runs each one in its own process.
# Needs blood, gcc and g++. The Rust part is skipped if there is no rustc (set RUSTC to choose one).
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

run() { # <binary> <args...>
  bin=$1; shift
  echo "\$ $bin $*"
  code=0
  "$tmp/$bin" "$@" >"$tmp/out" 2>&1 || code=$?
  # Addresses, process ids and build paths change per run and per machine.
  # The sanitizer's stack and memory dumps after the summary lines are cut.
  sed -E -e "s|$tmp/||g" -e "s|$PWD/||g" -e 's/0x[0-9a-f]{6,}/0x.../g' -e 's/==[0-9]+==/==PID==/' \
    -e "s/(thread '[^']*' )\([0-9]+\) /\1/" "$tmp/out" |
    grep -Ev '^ +#|^=+$|^ *[0-9]+: |^ +at |BuildId|^note: |^stack backtrace|Register values|^ *r[0-9a-z]+ = 0x|can not provide' | awk '/^SUMMARY/ { print; exit } NF'
  case $code in
    0) echo "[exit 0]" ;;
    *) if [ "$code" -gt 128 ]; then echo "[process killed: SIG$(kill -l $((code - 128)))]"; else echo "[exit $code]"; fi ;;
  esac
}
bugs() { # <binary>: an index just past the end, one inside the next allocation, a far one, an overflow
  for i in 7 32 4000000000; do run "$1" oob $i; done
  run "$1" overflow 2147483647 1
}

echo "## Blood ($(blood --version | head -1))"
(cd blood && blood build . --emit cdylib --rt-prefix bug_rt --emit-header "$tmp/bugs_blood.h" -o "$tmp/libbugs.so" >/dev/null)
gcc -std=c11 -Wall -Wextra -Werror -DBLOOD driver.c -L"$tmp" -lbugs -Wl,-rpath,"$tmp" -o "$tmp/blood"
bugs blood

gcc -std=c11 -Wall -Wextra -Werror -c driver.c -o "$tmp/driver.o"
echo; echo "## C++, -O2 ($(g++ --version | head -1))"
g++ -std=c++20 -O2 -Wall -Wextra -Werror bugs.cpp "$tmp/driver.o" -o "$tmp/cpp"
bugs cpp
echo; echo "## C++, -O1 -g -fsanitize=address,undefined"
g++ -std=c++20 -O1 -g -fsanitize=address,undefined bugs.cpp "$tmp/driver.o" -o "$tmp/cpp-san"
bugs cpp-san

rustc=${RUSTC:-rustc}
if ! "$rustc" --version >/dev/null 2>&1; then echo; echo "## Rust: skipped, no rustc"; exit 0; fi
rust() { # <binary> <title> <rustc flags...>
  name=$1; echo; echo "## Rust, $2 ($("$rustc" --version | cut -d' ' -f1-2))"; shift 2
  "$rustc" --edition 2021 --check-cfg 'cfg(guarded)' "$@" bugs.rs -o "$tmp/lib$name.a"
  gcc "$tmp/driver.o" "$tmp/lib$name.a" -lpthread -ldl -lm -o "$tmp/$name"
  bugs "$name"
}
rust rust-debug "debug, panic reaches extern \"C\""
rust rust-release "release (-O), panic reaches extern \"C\"" -O
rust rust-guarded "release (-O), catch_unwind at the boundary" -O --cfg guarded
rust rust-guarded-checks "release (-O -C overflow-checks=on), catch_unwind at the boundary" -O --cfg guarded -C overflow-checks=on
rust rust-guarded-abort "release (-O -C panic=abort), catch_unwind at the boundary" -O --cfg guarded -C panic=abort
