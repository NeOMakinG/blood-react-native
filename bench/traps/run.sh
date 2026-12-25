#!/bin/sh
# Builds the hello library and the state package for the host, then prints the measurements. Linux only.
# The Rust control is skipped if there is no rustc (set RUSTC to choose one).
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
build() { # <blood package> <prefix> <name>
  (cd "$1" && blood build . --emit cdylib --rt-prefix "$2_rt" --emit-header "$tmp/$3.h" -o "$tmp/lib$3.so" >/dev/null)
}
host() { # <c file> <lib>
  ${CC:-gcc} -std=gnu11 -O2 -Wall -Wextra -Werror -I "$tmp" "$1.c" -L"$tmp" "-l$2" -Wl,-rpath,"$tmp" -pthread -o "$tmp/$1"
  "$tmp/$1"
}
build ../../examples/hello-module/blood bhello bhello
host traps bhello
echo
build state ts ts
host state ts
rustc=${RUSTC:-rustc}
if "$rustc" --version >/dev/null 2>&1; then
  echo; echo "### Control: Rust, release, catch_unwind"; echo
  "$rustc" --edition 2021 -O control.rs -o "$tmp/control"
  "$tmp/control"
fi
