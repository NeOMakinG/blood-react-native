#!/bin/sh
# Links two Blood modules that both use the `rn` runtime into one program. With a different
# --rt-prefix each, they link and stay independent; without one, static linking must fail
# (docs/known-issues.md). If that last check starts failing, Blood fixed it: update the docs.
set -eu
cd "$(dirname "$0")"
here=$PWD
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/ws" "$tmp/ws/rn"
cp -R aa bb workspace.blood "$tmp/ws/"
for f in package.blood module.blood stash.blood rn_stash.c; do cp "../../blood/rn/$f" "$tmp/ws/rn/"; done
cd "$tmp/ws"
for p in aa bb; do
  blood build "$p" --emit staticlib --rt-prefix "${p}_rt" --emit-header "$tmp/$p.h" -o "$tmp/lib$p.a"
  blood build "$p" --emit staticlib -o "$tmp/lib${p}_plain.a"
done
cc=${CC:-gcc}
$cc -std=c11 -Wall -Wextra -Werror -I "$tmp" "$here/two_libs_test.c" "$tmp/libaa.a" "$tmp/libbb.a" -o "$tmp/two_libs_test" -pthread
${RUNNER:-} "$tmp/two_libs_test"

cat > "$tmp/plain.c" <<'C'
#include <stdint.h>
int32_t aa_add(int32_t a, int32_t b);
int32_t bb_double(int32_t n);
int main(void) { return aa_add(1, 1) - bb_double(1); }
C
if $cc "$tmp/plain.c" "$tmp/libaa_plain.a" "$tmp/libbb_plain.a" -o "$tmp/plain" -pthread 2>"$tmp/plain.log"; then
  echo "linking without --rt-prefix unexpectedly worked; update docs/known-issues.md" >&2; exit 1
fi
grep -q -e 'multiple definition' -e 'duplicate symbol' "$tmp/plain.log" || { cat "$tmp/plain.log" >&2; exit 1; }
echo "without --rt-prefix: refused by the linker, $(grep -c -e 'multiple definition' -e 'duplicate symbol' "$tmp/plain.log") duplicate symbols"
