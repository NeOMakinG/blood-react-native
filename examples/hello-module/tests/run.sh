#!/bin/sh
# Builds the Blood library for the host and runs the C++ glue tests.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
(cd blood && blood build . --emit cdylib --emit-header "$tmp/bhello.h" -o "$tmp/libbhello.so")
g++ -std=c++20 -Wall -Wextra -I cpp tests/bridge_test.cpp -L"$tmp" -lbhello -Wl,-rpath,"$tmp" -o "$tmp/bridge_test" -pthread
"$tmp/bridge_test"
