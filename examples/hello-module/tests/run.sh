#!/bin/sh
# Builds the Blood library for the host and runs the generated C++ glue against it.
# usage: run.sh [MODULE]      MODULE has cpp/ and nitrogen/ to test (default: this module)
set -eu
cd "$(dirname "$0")/.."
module=$(cd "${1:-.}" && pwd)
./build-blood.sh sync >/dev/null
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
case $(uname) in Darwin) lib=libbhello.dylib ;; *) lib=libbhello.so ;; esac
(cd blood && blood build . --emit cdylib --rt-prefix bhello_rt --emit-header "$tmp/bhello.h" -o "$tmp/$lib")
${CXX:-g++} -std=c++20 -Wall -Wextra -Werror ${CXXFLAGS:-} -I "$tmp" -I tests/nitro-stub \
  -I "$module/nitrogen/generated/shared/c++" -I "$module/cpp" tests/bridge_test.cpp "$module/cpp/HybridHello.cpp" \
  -L"$tmp" -lbhello -Wl,-rpath,"$tmp" -o "$tmp/bridge_test" -pthread
${RUNNER:-} "$tmp/bridge_test"
