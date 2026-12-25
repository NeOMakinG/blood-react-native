#!/bin/sh
# Builds one release APK (arm64-v8a) per variant. usage: build-android.sh TREE [VARIANT...]
# Needs JAVA_HOME, ANDROID_HOME, ANDROID_NDK_HOME, node, blood, and the craby Android library in m-crab.
set -eu
cd "$1"; T=$PWD; shift
[ $# -gt 0 ] || set -- a-base a-nitr a-bld7 a-bldb a-cpp7 a-crab
for m in m-bld7 m-bldb; do (cd "$m" && ./build-blood.sh android); done
for v in "$@"; do
  cd "$T/$v"
  { npm i --no-audit --no-fund --legacy-peer-deps && npx expo prebuild --platform android --no-install &&
    (cd android && ./gradlew --no-daemon :app:assembleRelease); } > "$T/$v-android.log" 2>&1 || { echo "FAILED $v"; tail -30 "$T/$v-android.log"; exit 1; }
  cp android/app/build/outputs/apk/release/app-release.apk "$T/$v.apk"
  echo "done $v $(date +%T)"
done
