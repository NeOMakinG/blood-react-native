#!/bin/sh
# Creates the size-test tree: one Expo app per variant, all from the same template, and the modules they use.
# usage: prepare.sh OUT      (OUT must not exist)
#   a-base  no module, no Nitro        a-cpp7  Nitro + bench/cpp-nitro
#   a-nitr  Nitro only                 a-crab  bench/craby-module/craby-hello (no Nitro)
#   a-bld7  Nitro + the 7-function Blood module of commit 5baa82d, without its C++ benchmark object
#   a-bldb  Nitro + the same Blood module exactly as committed (with HybridBench)
# All directory names have the same length: paths end up in the binaries (__FILE__).
set -eu
REV=5baa82d
repo=$(cd "$(dirname "$0")/../.." && pwd)
mkdir "$1"; out=$(cd "$1" && pwd)

mkdir "$out/rev"
git -C "$repo" archive "$REV" examples blood packages | tar -x -C "$out/rev"
mv "$out/rev/examples/hello-module" "$out/m-bldb"
cp -R "$out/m-bldb" "$out/m-bld7"
( cd "$out/m-bld7"
  rm cpp/HybridBench.cpp cpp/HybridBench.hpp ios/BenchOnLoad.mm src/bench.ts src/specs/Bench.nitro.ts \
    nitrogen/generated/shared/c++/HybridBenchSpec.cpp nitrogen/generated/shared/c++/HybridBenchSpec.hpp
  for f in android/CMakeLists.txt android/src/main/cpp/cpp-adapter.cpp "nitrogen/generated/android/BloodHello+autolinking.cmake"; do
    grep -v 'HybridBench\|registerBench' "$f" > "$f.new"; mv "$f.new" "$f"
  done )
copy() { rsync -a --exclude node_modules --exclude target --exclude build --exclude .cxx --exclude .craby --exclude '*.tsbuildinfo' "$1/" "$2/"; }
copy "$repo/bench/cpp-nitro" "$out/m-cpp7"
copy "$repo/bench/craby-module/craby-hello" "$out/m-crab"

app() { # NAME IMPORT EXPRESSION DEPENDENCY...
  a="$out/$1"; import=$2; expr=$3; shift 3
  mkdir "$a"
  ( cd "$out/rev/examples/app"; cp -R app.json assets index.ts package.json package-lock.json tsconfig.json "$a/" )
  cat > "$a/App.tsx" <<TSX
import { Text } from 'react-native'
$import

const bytes = new Uint8Array([1, 2, 3]).buffer
const f = $expr

export default function App() {
  return <Text style={{ paddingTop: 80 }}>{f ? [f.add(40, 2), f.noop(), f.fnv1a(bytes), f.isEven(4), f.greet('Neo'), new Uint8Array(f.reverse(bytes)).join(), f.checkedDiv(7, 2)].join(' ') : String(bytes.byteLength)}</Text>
}
TSX
  cat > "$a/metro.config.js" <<'JS'
const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')
const config = getDefaultConfig(__dirname)
const mods = Object.values(require('./package.json').dependencies).filter((v) => v.startsWith('file:')).map((v) => path.resolve(__dirname, v.slice(5)))
config.watchFolders = mods
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')]
config.resolver.blockList = [...[config.resolver.blockList].flat().filter(Boolean), ...mods.map((m) => new RegExp(m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/node_modules/.*'))]
module.exports = config
JS
  node -e '
    const fs = require("fs"), f = process.argv[1], p = JSON.parse(fs.readFileSync(f))
    delete p.dependencies["blood-hello"]; delete p.dependencies["react-native-nitro-modules"]
    for (const d of process.argv.slice(2)) { const i = d.lastIndexOf("="); p.dependencies[d.slice(0, i)] = d.slice(i + 1) }
    fs.writeFileSync(f, JSON.stringify(p, null, 2) + "\n")' "$a/package.json" "$@"
}
nitro=react-native-nitro-modules=0.37.2
app a-base "" "null as any"
app a-nitr "import { NitroModules } from 'react-native-nitro-modules'" "(NitroModules ? null : null) as any" $nitro
app a-bldb "import { hello } from 'blood-hello'" hello $nitro blood-hello=file:../m-bldb
app a-bld7 "import { hello } from 'blood-hello'" hello $nitro blood-hello=file:../m-bld7
app a-cpp7 "import { cppHello } from 'cpp-hello'" cppHello $nitro cpp-hello=file:../m-cpp7
app a-crab "import { CrabyHello } from 'craby-hello'" CrabyHello craby-hello=file:../m-crab craby-modules=0.1.0-rc.8
echo "$out"
