#!/bin/sh
# Builds the hello cdylib for the host and checks every export through the C ABI.
set -eu
cd "$(dirname "$0")/.."
../build-blood.sh sync >/dev/null
for f in .blood-rn/rn/*; do
  cmp "$f" "../../../blood/rn/${f##*/}" || { echo "packages/cli/dist is out of date: run \`npm run build\` there" >&2; exit 1; }
done
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
case $(uname) in Darwin) lib=libbhello.dylib ;; *) lib=libbhello.so ;; esac
blood build . --emit cdylib --rt-prefix bhello_rt --emit-header "$tmp/bhello.h" -o "$tmp/$lib"
${CC:-gcc} -std=c11 -Wall -Wextra -Werror -I "$tmp" ctest/hello_test.c -L"$tmp" -lbhello -Wl,-rpath,"$tmp" -o "$tmp/hello_test" -pthread
${RUNNER:-} "$tmp/hello_test"
