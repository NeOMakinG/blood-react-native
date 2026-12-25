#!/bin/sh
# Archives one unsigned Release app (device, arm64) per variant. usage: build-ios.sh TREE [VARIANT...]
# Needs Xcode, CocoaPods, node, blood, and the craby xcframework in m-crab. Archiving strips the app like a store build.
set -eu
cd "$1"; T=$PWD; shift
[ $# -gt 0 ] || set -- a-base a-nitr a-bld7 a-bldb a-cpp7 a-crab
for m in m-bld7 m-bldb; do (cd "$m" && ./build-blood.sh ios); done
for v in "$@"; do
  cd "$T/$v"
  { npm i --no-audit --no-fund --legacy-peer-deps && npx expo prebuild --platform ios --no-install &&
    (cd ios && pod install &&
     xcodebuild archive -workspace BloodRNExample.xcworkspace -scheme BloodRNExample -configuration Release \
       -destination 'generic/platform=iOS' -derivedDataPath ../build -archivePath "$T/$v.xcarchive" \
       ARCHS=arm64 CODE_SIGNING_ALLOWED=NO LD_GENERATE_MAP_FILE=YES)
  } > "$T/$v-ios.log" 2>&1 || { echo "FAILED $v"; grep -n 'error:' "$T/$v-ios.log" | head; tail -15 "$T/$v-ios.log"; exit 1; }
  find build -name 'BloodRNExample-LinkMap-normal-arm64.txt' -exec cp {} "$T/$v.linkmap.txt" \;
  rm -rf "$T/$v/build"   # about 1.3 GB each
  echo "done $v $(date +%T)"
done
