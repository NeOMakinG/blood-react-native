#!/bin/sh
# Hand-written M1 build of the Blood library per platform (the generator automates this later).
# usage: build-blood.sh android|ios|host      (android needs ANDROID_NDK_HOME)
set -eu
cd "$(dirname "$0")/blood"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
case "${1:-}" in
  android)
    mkdir -p ../android/src/main/jniLibs/arm64-v8a
    blood build . --emit cdylib --emit-header ../cpp/bhello.h --target android-arm64 \
      -o ../android/src/main/jniLibs/arm64-v8a/libbhello.so ;;
  ios)
    out=../ios; rm -rf "$out/BloodHelloBlood.xcframework"; mkdir -p "$tmp/dev" "$tmp/sim"
    blood build . --emit staticlib --emit-header ../cpp/bhello.h --target ios-arm64 -o "$tmp/dev/libbhello.a"
    blood build . --emit staticlib --target ios-sim-arm64 -o "$tmp/sim/libbhello.a"
    xcodebuild -create-xcframework -library "$tmp/dev/libbhello.a" -library "$tmp/sim/libbhello.a" \
      -output "$out/BloodHelloBlood.xcframework" ;;
  host) blood build . --emit cdylib -o "$tmp/libbhello.so" && echo "host build ok" ;;
  *) echo "usage: $0 android|ios|host" >&2; exit 2 ;;
esac
