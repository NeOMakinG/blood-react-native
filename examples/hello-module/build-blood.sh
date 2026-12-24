#!/bin/sh
# Builds the Blood library for a platform, and its C header cpp/bhello.h.
# usage: build-blood.sh android|ios|host      (android needs ANDROID_NDK_HOME)
set -eu
cd "$(dirname "$0")/blood"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
# build TARGET KIND OUTPUT. The runtime prefix is the rtPrefix of blood-rn.json.
build() {
  blood build . --target "$1" --emit "$2" -o "$3" --rt-prefix bhello_rt --emit-header ../cpp/bhello.h
}
case "${1:-}" in
  android)
    mkdir -p ../android/src/main/jniLibs/arm64-v8a
    build android-arm64 cdylib ../android/src/main/jniLibs/arm64-v8a/libbhello.so ;;
  ios)
    out=../ios; rm -rf "$out/BloodHelloBlood.xcframework"; mkdir -p "$tmp/dev" "$tmp/sim"
    build ios-arm64 staticlib "$tmp/dev/libbhello.a"
    build ios-sim-arm64 staticlib "$tmp/sim/libbhello.a"
    xcodebuild -create-xcframework -library "$tmp/dev/libbhello.a" -library "$tmp/sim/libbhello.a" \
      -output "$out/BloodHelloBlood.xcframework" ;;
  host)
    blood build . --emit cdylib -o "$tmp/libbhello.so" --rt-prefix bhello_rt --emit-header ../cpp/bhello.h
    echo "host build ok" ;;
  *) echo "usage: $0 android|ios|host" >&2; exit 2 ;;
esac
