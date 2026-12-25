#!/bin/sh
# Counts the lines that an author of each module writes or has to keep, and writes RESULTS.md.
# A line counts when it is not blank, not a comment and not part of a test inside the source file.
# Usage: bench/loc/count.sh [git revision of a 7-function hello-module]
set -eu
cd "$(dirname "$0")/../.."
rev=${1:-73a26a5}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

lines() { # <file>
  case $1 in
    *.sh|*.podspec|*.toml|*.properties|*CMakeLists.txt) hash=1 ;;
    *) hash=0 ;;
  esac
  case $1 in *.blood) lang=blood ;; *.rs) lang=rust ;; *) lang=other ;; esac
  awk -v hash=$hash -v lang=$lang '
    lang == "rust" && /^#\[cfg\(test\)\]/ { exit }              # test modules are last
    lang == "blood" && /^test "/ { if ($0 !~ /}$/) skip = 1; next }
    skip { if (/^}/) skip = 0; next }
    /Bench/ { next }                                            # the overhead benchmark in hello-module
    comment { if (/\*\//) comment = 0; next }
    /^[ \t]*\/\*/ { if (!/\*\//) comment = 1; next }
    /^[ \t]*$/ || /^[ \t]*\/\// { next }
    hash && /^[ \t]*#/ { next }
    { n++ }
    END { print n + 0 }' "$1"
}

section() { # <key> <title> <root> <files...>: adds a table to details.md and "<files> <lines>" to <key>
  key=$1; root=$3; files=0; total=0
  printf '\n### %s\n\n| file | lines |\n|---|---|\n' "$2" >>"$tmp/details.md"
  shift 3
  for f in "$@"; do
    [ -f "$root/$f" ] || { echo "count.sh: no $root/$f" >&2; exit 1; }
    n=$(lines "$root/$f"); files=$((files + 1)); total=$((total + n))
    printf '| `%s` | %s |\n' "$f" "$n" >>"$tmp/details.md"
  done
  printf '| **%s files** | **%s** |\n' "$files" "$total" >>"$tmp/details.md"
  echo "$files $total" >"$tmp/$key"
}

row() { # <name> <functions> <key> <who writes the packaging>
  read -r mf ml <"$tmp/$3-module"; read -r pf pl <"$tmp/$3-packaging"
  printf '| %s | %s | %s (%s files) | %s (%s files) | %s (%s files) | %s |\n' \
    "$1" "$2" "$ml" "$mf" "$pl" "$pf" $((ml + pl)) $((mf + pf)) "$4" >>"$tmp/summary.md"
}

blood() { # <key> <title> <root>
  section "$1-module" "$2: module" "$3" blood/main.blood blood-rn.json
  section "$1-packaging" "$2: packaging" "$3" blood/package.blood blood/workspace.blood build-blood.sh package.json \
    tsconfig.json babel.config.js react-native.config.js BloodHello.podspec ios/Bridge.h android/build.gradle \
    android/gradle.properties android/fix-prefab.gradle android/CMakeLists.txt android/src/main/AndroidManifest.xml \
    android/src/main/cpp/cpp-adapter.cpp android/src/main/java/com/margelo/nitro/bloodhello/BloodHelloPackage.kt
  row "$2" "$(sed -n '/^pub service Hello/,/^}/p' "$3/blood/main.blood" | grep -c '^ *fn ')" "$1" "by hand, no scaffold until M5"
}

if git cat-file -e "$rev:examples/hello-module" 2>/dev/null; then
  git archive "$rev" examples/hello-module | tar -xf - -C "$tmp"
  blood old "Blood at \`$rev\`" "$tmp/examples/hello-module"
else
  echo "count.sh: no revision $rev, so no 7-function Blood row" >&2
fi
blood now "Blood, working tree" examples/hello-module

cpp=bench/cpp-nitro
section cpp-module "C++ (Nitro): module" $cpp cpp/HybridCppHello.hpp cpp/HybridCppHello.cpp src/specs/CppHello.nitro.ts \
  src/index.ts nitro.json
section cpp-packaging "C++ (Nitro): packaging" $cpp package.json tsconfig.json babel.config.js react-native.config.js \
  CppHello.podspec ios/Bridge.h android/build.gradle android/gradle.properties android/fix-prefab.gradle \
  android/CMakeLists.txt android/src/main/AndroidManifest.xml android/src/main/cpp/cpp-adapter.cpp \
  android/src/main/java/com/margelo/nitro/cpphello/CppHelloPackage.kt
row "C++ (Nitro)" 7 cpp "\`nitrogen init\` writes a similar set"

craby=bench/craby-module/craby-hello
if [ -f $craby/crates/lib/src/craby_hello_impl.rs ]; then
  section craby-module "Rust (craby): module" $craby crates/lib/src/craby_hello_impl.rs src/NativeCrabyHello.ts src/index.ts craby.toml
  section craby-packaging "Rust (craby): packaging" $craby package.json tsconfig.json tsdown.config.ts react-native.config.js \
    CrabyHello.podspec Cargo.toml rust-toolchain.toml crates/lib/Cargo.toml crates/lib/build.rs
  row "Rust (craby)" 7 craby "\`crabygen init\` writes it"
fi

section vendored "Copied: the bridge's Blood library" examples/hello-module blood/rn/package.blood blood/rn/module.blood \
  blood/rn/stash.blood blood/rn/rn_stash.c
read -r vf vl <"$tmp/vendored"

{
  cat <<'M'
# Hand-written lines

Written by `bench/loc/count.sh`. Do not edit; run it again.

| module | functions | module | packaging | total | who writes the packaging |
|---|---|---|---|---|---|
M
  cat "$tmp/summary.md"
  cat <<M

- **Module**: the functions, the interface and the generator's config. **Packaging**: what npm, Gradle, CMake, CocoaPods
  and the compiler need.
- Compare the rows with 7 functions. The working tree of the Blood module has more functions and also structs, enums and lists.
- Blood has the smallest module part when it is counted without packaging. Its packaging is the worst of the three,
  because the author must write all of it. \`nitrogen init\` and \`crabygen init\` write theirs.
- The C++ module checks each number's range itself. The Rust module does too. For Blood the generated C++ does it.
- Not in the total: the Blood module carries a copy of the bridge's Blood library ($vl lines, $vf files), because Blood
  0.0.22 takes no path dependency outside the workspace. The author copies it but does not write it.
- Not counted: blank lines, comments, tests, lockfiles, dotfiles, README and LICENSE, lint and format config, the overhead
  benchmark in hello-module (\`Bench\`), and files that a generator writes again on each run. Those are \`exports.blood\`,
  \`cpp/\`, \`src/\`, \`nitro.json\` and \`bhello.h\` for Blood, \`nitrogen/\` for Blood and C++, and for craby the files
  that \`crabygen\` recreates or marks "Auto generated", plus \`android/stubs/\` and \`CrabySignals.h\`.
- Line counts depend on formatting. \`main.blood\` has many one-line functions; the C++ and the Rust spread theirs over more lines.

## Files
M
  cat "$tmp/details.md"
} >"$tmp/RESULTS.md"
cp "$tmp/RESULTS.md" bench/loc/RESULTS.md
sed -n '/^| module/,/^$/p' bench/loc/RESULTS.md
