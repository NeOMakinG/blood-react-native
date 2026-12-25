#!/bin/sh
# Compiles the module, its generated code, Nitro and JSI for the host, and runs hello_test.cpp.
# Needs a C++20 compiler and `npm ci`, here or in examples/hello-module (same versions).
set -eu
cd "$(dirname "$0")/.."
modules=${NODE_MODULES:-$PWD/node_modules}
[ -d "$modules/react-native-nitro-modules" ] || modules=$PWD/../../examples/hello-module/node_modules
nitro=$modules/react-native-nitro-modules/cpp
jsi=$modules/react-native/ReactCommon/jsi
spec=nitrogen/generated/shared/c++
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

# Nitro's own build puts its headers in one directory, as <NitroModules/HybridObject.hpp>.
mkdir -p "$tmp/include/NitroModules"
find "$nitro" -name '*.hpp' -exec ln -s {} "$tmp/include/NitroModules/" \;
cxx() { ${CXX:-g++} -std=c++20 -isystem "$tmp/include" -isystem "$tmp/include/NitroModules" -isystem "$jsi" "$@"; }
strict() { cxx -Wall -Wextra -Werror ${CXXFLAGS:-} -I cpp -I "$spec" "$@"; }

for source in cpp/HybridCppHello.cpp "$spec/HybridCppHelloSpec.cpp"; do
  strict -fsyntax-only "$source"
  echo "type-checks against Nitro and JSI: $source"
done

# An archive, so that the test only links the parts of Nitro it uses. NitroTypeInfo.cpp misses an include on libstdc++.
for source in "$nitro"/core/core/*.cpp "$nitro"/core/jsi/*.cpp "$nitro"/core/prototype/*.cpp "$nitro"/core/registry/*.cpp \
  "$nitro"/core/utils/*.cpp "$jsi/jsi/jsi.cpp"; do
  cxx -w -include unordered_map -c "$source" -o "$tmp/$(basename "$source").o"
done
ar rcs "$tmp/libnitro.a" "$tmp"/*.o
strict tests/hello_test.cpp cpp/HybridCppHello.cpp "$spec/HybridCppHelloSpec.cpp" "$tmp/libnitro.a" -o "$tmp/hello_test" -pthread
"$tmp/hello_test"
