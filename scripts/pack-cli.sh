#!/bin/sh
# Builds the tarball of the blood-rn CLI (what a GitHub release attaches), checks what is in it, and smoke-tests it the
# way a newcomer installs it: into an empty prefix, then `blood-rn --help` and `blood-rn init` (needs Blood on PATH for init).
# usage: scripts/pack-cli.sh [output-dir]      writes <output-dir>/blood-rn-<version>.tgz (default: a new temp dir)
set -eu
out=${1:-$(mktemp -d)}
mkdir -p "$out"
out=$(CDPATH='' cd "$out" && pwd)   # before the next cd: it can be relative to where the caller is
cd "$(dirname "$0")/../packages/cli"
npm ci --no-audit --no-fund >/dev/null
# The last line is the name of the tarball; the ones before it are from the build in prepack.
packed=$(npm pack --pack-destination "$out") || { printf '%s\n' "$packed" >&2; exit 1; }
tgz=$out/$(printf '%s\n' "$packed" | tail -n 1)
files=$(tar -tzf "$tgz")
for file in LICENSE README.md dist/cli.js dist/rn/package.blood dist/rn/module.blood dist/rn/stash.blood dist/rn/rn_stash.c; do
  printf '%s\n' "$files" | grep -Fqx "package/$file" || { echo "$tgz: $file is missing" >&2; exit 1; }
done
prefix=$(mktemp -d); work=$(mktemp -d); trap 'rm -rf "$prefix" "$work"' EXIT
npm install -g --prefix "$prefix" "$tgz" >/dev/null
PATH="$prefix/bin:$PATH"
blood-rn --help >/dev/null
if command -v blood >/dev/null 2>&1; then
  (cd "$work" && blood-rn init smoke-module --platform host >/dev/null && test -f smoke-module/blood/main.blood)
  echo "smoke: init ok"
else
  echo "smoke: blood not on PATH, init skipped"
fi
echo "$tgz"
