#!/bin/sh
# Builds the hello cdylib for the host and checks every export through the C ABI.
set -eu
cd "$(dirname "$0")/.."
for f in package.blood module.blood stash.blood rn_stash.c; do
  cmp "rn/$f" "../../../blood/rn/$f" || { echo "rn/$f is out of date: copy it from blood/rn/" >&2; exit 1; }
done
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
case $(uname) in Darwin) lib=libbhello.dylib ;; *) lib=libbhello.so ;; esac
blood build . --emit cdylib --rt-prefix bhello_rt --emit-header "$tmp/bhello.h" -o "$tmp/$lib"
${CC:-gcc} -std=c11 -Wall -Wextra -Werror -I "$tmp" ctest/hello_test.c -L"$tmp" -lbhello -Wl,-rpath,"$tmp" -o "$tmp/hello_test" -pthread
${RUNNER:-} "$tmp/hello_test"
