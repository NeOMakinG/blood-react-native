#!/bin/sh
# Checks rn_stash.c with failing allocators.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
${CC:-gcc} -std=c11 -Wall -Wextra -Werror stash_test.c -o "$tmp/stash_test" -pthread
${RUNNER:-} "$tmp/stash_test"
${RUNNER:-} "$tmp/stash_test" no-key
