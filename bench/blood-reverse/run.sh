#!/bin/sh
# Builds the Blood variants and the C++ baseline for this machine and times them.
# usage: run.sh [BYTES [ROUNDS]]      CXX and CXXFLAGS choose the C++ compiler (default: clang++ -O2)
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
case $(uname) in Darwin) lib=librev.dylib ;; *) lib=librev.so ;; esac
blood test .
blood build . --emit cdylib -o "$tmp/$lib" --emit-header "$tmp/rev.h"
${CXX:-clang++} -std=c++20 ${CXXFLAGS:--O2} -Wall -Wextra -I "$tmp" driver.cpp -L"$tmp" -lrev -Wl,-rpath,"$tmp" -o "$tmp/driver"
${RUNNER:-} "$tmp/driver" "$@"
