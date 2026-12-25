# blood-rn 0.1.0 release candidate: first-time user test (rc2)

> Tested on a snapshot of the release candidate taken before `blood-rn --version`, the `ArrayBuffer` argument validation and the NUL-safe error messages were added: it is evidence for the quick start and the type features, not for those later changes.

Result: works on both platforms. 16 of 16 checks pass on Android and on iOS, before and after one edit-loop iteration.
One README problem can lose a user's work (finding 1). The others are gaps and small things.

## Results

| Feature | Function in my service | Android | iOS |
|---|---|---|---|
| (a) bytes in, bytes out | `mask` (xor with a repeating key, also 100,000 bytes and empty data), `run_lengths` | pass | pass |
| (b) list of structs | `rank` (sorted list of `Item`), `top_names` | pass | pass |
| (c) enum, `Option` | `tier_of`, `best_in_tier` (a value, and `None` as `undefined`) | pass | pass |
| (d) typed error | `score_of` fails with `UnknownItem { id: 9 }`, `mask` with `EmptyKey`; `instanceof BloodError`, `type` and `message` checked; a call after the errors works | pass | pass |
| edit loop | Gold threshold 90 -> 98 in a function body | pass | pass |

Evidence: Metro log and screenshots on both; on Android also logcat. For the edit loop the app's expected values were changed
too, so an old library would have printed FAIL.

## Times

Start: 05:53:17, opening the README.

| | Android | iOS |
|---|---|---|
| first correct call | 06:00:26 (7 min 9 s) | by 06:01:12 (at most 7 min 55 s, with a detour for finding 1) |
| edit loop, from the edit to the new result on screen | 21 s | 64 s |

These are the times of an automated agent on prepared machines, with both platforms partly in parallel. A person needs longer.
SDKs, Xcode and Blood were already there. The first Android Gradle build took 3 min 26 s of the time.

## Requirements: README against reality

| README | What happened |
|---|---|
| Node 22.13 or newer | the Mac has 22.12.0: many `npm warn EBADENGINE` (`react-native@0.86.3` wants `^20.19.4 \|\| ^22.13.0 \|\| ...`), everything worked |
| Blood 0.0.22 | already installed on all three machines. The install command was not run; its URL answers |
| Clang 16 or newer | Linux box: `clang-21` was found although there is no plain `clang`. Android build machine: none, see deviation 2 |
| JDK 17, NDK r27, Xcode 26, CocoaPods | present; JDK 17.0.21, NDK 27.1.12297006, Xcode 26.3, CocoaPods 1.16.2 |

## Deviations

1. Allowed: the generator came from the local tarball, not from the release URL (which answers 404 today).
2. Android build machine: no `apt install clang lld`, because I could only work in my own directory. I used `BLOOD_CC` with the NDK's
   clang 18, which docs/packaging.md allows for host builds. It worked.
3. Android build machine: a phone was attached too. An `adb` wrapper only showed `emulator-<port>` to Expo.
4. iOS: `npx expo run:ios --device <UDID>`, because another simulator was running.
5. `init` ran only on the Linux box, with `--platform host`. The module's sources were copied to the other machines, and
   `npm install` and `blood-rn all` ran there. So `init` building Android or iOS itself was not tested.

## Findings

### 1. README: `npx expo prebuild` deletes the user's native changes (fix before the release)

The README says, for an app that already has native folders:

> `npx expo prebuild                   # only if the app already has android/ or ios/: applies the plugin`

With Expo SDK 57 this recreates the folders. It printed:

    - Clearing ios
    ✔ Cleared ios code
    - Creating native directory (./ios)

I added a line to `ios/shopapp/AppDelegate.swift` and ran it again: the line was gone. With `--no-clean` the line stayed, and
the plugin was still applied (`ios.deploymentTarget` 17.0). `expo prebuild --help` says: `--no-clean  Apply changes to the existing
native folders instead of recreating them`. An app that has native folders is the one that may have changes in them. Tested on
iOS only. The same command is in docs/packaging.md, twice, also without a warning.

### 2. README: the edit loop fails on a Mac without the NDK

`--platform ios` is mentioned for `init`, but the edit loop says only `blood-rn all`. On the Mac that stops with:

    blood-rn: the Android NDK was not found: install NDK r27 or newer in Android Studio (SDK Manager, SDK Tools), then set
    ANDROID_HOME to the SDK or ANDROID_NDK_HOME to the NDK. To build for iOS only, add `--platform ios`

The message has the solution, so this costs seconds.

### 3. README: nothing on how to declare a struct, enum, list or bytes

The sample has only `i32`, `str` and one error. "Edit `my-sensor/blood/main.blood`" does not say that structs and enums need
`@derive(bind.Pack)`, that bytes are `[u8]` in and `Vec<u8>` out, or where to read it. The answer is in docs/type-mapping.md, which
is good, but only the list at the end of the README links it.

### 4. docs/type-mapping.md: "`@derive(bind.Pack)` is the only mark that a type needs"

True for crossing to JS. Comparing two values of my enum with `==` also needs `Eq`, and Blood does not say which trait is missing:

    [check] rejected trait_impl: no impl of the required trait for `blood_item_tools.Tier` (blood_item_tools.ItemTools.Live) at main.blood:82:16

`@derive(bind.Pack, Eq)` fixed it. The first message is Blood's, not the bridge's.

### 5. `init` on Linux without the NDK does not mention `--platform host`

    skipping ios, which needs macOS
    blood-rn: the Android NDK was not found: install NDK r27 or newer in Android Studio (SDK Manager, SDK Tools), then set ANDROID_HOME ...

On macOS the same message proposes `--platform ios`. Here it could propose `--platform host`, to write and test the service first. It
wrote nothing before it stopped, which is good.

### 6. `blood-rn --version` does not exist

    blood-rn: Unknown option '--version'. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- "--version"

After that the usage text follows. A bug report will need the version.

### 7. Small

- `///` comments on operations do not reach `src/index.ts`, so the editor shows no help for `itemTools.mask`. Only the
  "Throws BloodError: ..." line is there.
- A `Uint8Array` argument is a TypeScript error (`TS2345`), which is good, but the README never shows a call with bytes. `.buffer` is explained
  only in docs/type-mapping.md.
- examples/README.md builds the example with `./build-blood.sh android`, the main README with `blood-rn all`.
- The README does not say to stop the running `expo run` (Metro) before the edit loop. I stopped it.

### Not the bridge

- My own bug: a parameter `tier` hid my function `tier`. Blood answered `[check] unsupported closure: a closure is second-class ...`,
  which does not lead to the cause.
- iOS showed a box instead of an emoji: the simulator runtime has no `AppleColorEmoji.ttc`. The string itself was equal.
- `React Native DevTools ... Running as root without --no-sandbox is not supported`: the Android machine builds as root.

## What was good

- `blood-rn` stops early and says what to do for a missing clang, a missing NDK and a missing `npm install`.
- The generated TypeScript API was right the first time, and `tsc` was clean.
- Autolinking, the config plugin (minSdk 28, arm64 only, iOS 17.0) and `--all-arch` worked as described.
- Nobody had to read the generator's source.

## README changes I would make

1. `npx expo prebuild --no-clean`, with a comment: "without `--no-clean`, Expo deletes and recreates android/ and ios/". Same in docs/packaging.md.
2. In the edit loop: `blood-rn all    # on a Mac without the NDK: --platform ios`.
3. After "Edit `my-sensor/blood/main.blood`": five lines with a struct, an enum, `[u8]` -> `Vec<u8>` and `Option`, and a link to docs/type-mapping.md.
4. In the TypeScript example: one call with bytes, `new Uint8Array([1, 2]).buffer`.
5. In docs/type-mapping.md: "add `Eq` if your Blood code compares the values".
6. In "Needs": `BLOOD_CC` for a clang that is not on `PATH`, and `npx expo run:ios --device` if several simulators run.

## Not tested

A real phone, release builds, `BloodTrap`, the Blood install command, the release URL, `init` for Android or iOS, `expo prebuild` with an existing
`android/`, `expo run:android` without `--all-arch`.

## Left behind

- `rc2-*` work directories on the three machines (4.9 GB on the Android machine, 2.0 GB on the Mac), and 631 MB of Xcode DerivedData for `shopapp`
  outside the Mac's work directory, where Xcode puts it.
- The test app is still installed on the emulator and on my simulator, and Expo's `adb reverse tcp:8081` is still set on the emulator.
- Stopped: Metro, my Gradle and Kotlin daemons, my simulator. `emulator-<port>` still runs.

## Log

Times are local. "mac" and "android box" are the two build machines.

- 05:53:17 start reading README (all times are this Linux box's local time)
- 05:53:21 local: node v22.23.4, npm 10.9.9, blood 0.0.22 already in ~/.blood/bin; NO clang on PATH
- 05:53:23 android box: node v22.23.4, JDK 17, NDK 27.0 + 27.1, blood present
- 05:53:27 mac: node v22.12.0 (README wants 22.13+), Xcode 26.3, CocoaPods 1.16.2, blood present
- 05:54:04 npm install -g <local tgz> with NPM_CONFIG_PREFIX in my work dir (allowed deviation: local tarball)
- 05:54:04 blood-rn --version -> "blood-rn: Unknown option '--version'..." (no version flag), usage printed
- 05:54:11 npx create-expo-app@latest ./shop-app --template blank-typescript@sdk-57: OK 17 s (expo 57.0.34, RN 0.86.3)
- 05:54:28 blood-rn init ./item-tools (default platforms, no NDK here): stops before writing anything: "the Android NDK was not found: install NDK r27 or newer in Android Studio (SDK Manager, SDK Tools), then set ANDROID_HOME to the SDK or ANDROID_NDK_HOME to the NDK". Clear, but does not mention --platform host/none
- 05:54:34 blood-rn init ./item-tools --platform host: OK 7 s (sample service built; Linux clang-21 found without clang on PATH as "clang")
- 05:55:05 wrote my own service (mask, run_lengths, rank, top_names, tier_of, best_in_tier, score_of); blood-rn all --platform host: extract/generate/nitrogen/tsc passed, Blood build refused: "[check] unsupported closure: a closure is second-class..." at main.blood:82. Cause: MY bug, parameter 'tier' shadows my fn 'tier' (Blood message is misleading, not blood-rn's fault)
- 05:55:16 second refusal: "no impl of the required trait for `blood_item_tools.Tier`" at `tier_for(..) == tier`: my enum needs Eq; message does not name the trait. type-mapping.md says "@derive(bind.Pack) is the only mark that a type needs" (true for crossing, but == on an enum in the service needs Eq)
- generated src/index.ts does not carry over the /// comments of my operations
- 05:55:26 added Eq; blood-rn all --platform host OK 4 s; blood test: 2 passed
- 05:55:55 app: .npmrc, nitro 0.37.2 --save-exact, npm install --install-links ../item-tools, plugins entry, App.tsx with PASS/FAIL checks; tsc clean. 05:55:57 done
- safety deviation (mine, not README): on the Android box a physical phone is attached; Expo would see it. I use a shadow ANDROID_HOME (symlinks to the real SDK) whose adb wrapper only lists and accepts emulator-<port>
- 05:56:24 android box: blood-rn all --platform android -> "`clang` was not found on PATH: Blood needs clang 16 or newer to compile. On Debian or Ubuntu: `sudo apt install clang lld`..." exit 1. Clear. I may not apt install on this machine (scope), so trying the documented BLOOD_CC with the NDK's clang 18
- 05:56:30 npm install in module + BLOOD_CC=<ndk>/bin/clang blood-rn all --platform android: OK 7 s, libbitemtools.so arm64 164 KB. (Guess: README/docs do not say what to do in a fresh checkout of a module: node_modules needed -> npm install first)
- 05:56:48 android: npm install OK; npx expo run:android --all-arch started in background
- 05:57:27 mac: npm install -g tarball OK; blood-rn all (default) -> "the Android NDK was not found: ... To build for iOS only, add `--platform ios`" (good hint; matches README)
- 05:57:36 mac: blood-rn all --platform ios OK 6 s (device + simulator .a, xcframework). 05:57:42 app npm install: EBADENGINE warnings for node 22.12.0 (react-native@0.86.3 requires '^20.19.4 || ^22.13.0 || ^24.3.0 || >= 25.0.0'), install OK. Matches README's Node 22.13 note
- iOS: testing the "app already has ios/" branch of the README
- 05:58:03 mac: made ios/ without the plugin (deployment target 16.4), added plugin, npx expo prebuild --platform ios: OK 14 s incl. pods; target raised to 17.0 in Podfile.properties.json and xcodeproj
- 05:58:37 FINDING: plain 'npx expo prebuild' (SDK 57) prints "Clearing ios": a hand-made edit in AppDelegate.swift was gone (marker count 0). With --no-clean the edit stayed (1) and the plugin was applied. README recommends the plain command exactly for apps that already have native folders, with no warning
- 05:58:57 mac: booted my simulator; npx expo run:ios --device <my UDID> (another simulator was already booted, so plain 'npx expo run:ios' would not have been safe)
- 06:00:16 approx android: BUILD SUCCESSFUL in 3m 26s. 06:00:26 FIRST CORRECT CALL ANDROID (logcat), 16/16 PASS. 7 min 9 s after opening the README
- by 06:01:12 FIRST CORRECT CALL IOS (last write of the run log), 16/16 PASS. at most 7 min 55 s after opening the README, includes the prebuild --no-clean experiment
- RN DevTools error on android box "Running as root without --no-sandbox is not supported" : from running as root, not Blood
- iOS screenshot shows a box instead of the bee emoji: simulator runtime has no AppleColorEmoji.ttc (its own log line); string compare passed
- edit loop plan: tier_for Gold threshold 90 -> 98 in main.blood; App.tsx expectations changed too, so an old library gives FAIL
- 06:02:06 android edit loop: edit -> blood-rn all 4 s -> npm uninstall + install --install-links 5 s -> expo run:android --all-arch; new result in logcat 06:02:26.9. 21 s total, 16/16 PASS with new expectations
- 06:02:32 ios edit loop: edit -> blood-rn all --platform ios 8 s -> uninstall/install 8 s -> expo run:ios; done by 06:03:36. 64 s total, 16/16 PASS with new expectations. No pod install needed by hand
- 06:04:06 probes: fresh checkout without npm install -> "blood-rn: react-native-nitro-modules is not installed in .: run `npm install` there (or yarn, pnpm, bun), then try again" (clear). Uint8Array argument -> TS2345 in tsc. generate --check exit 0. Blood install.sh URL answers 200 (not run). Release tgz URL 404 (expected, not live)
- 06:04:39 cleanup done: Metro on both machines, my Gradle and Kotlin daemons, my simulator. emulator-<port> still running

## My service (after the edit loop)

```blood
namespace blood_item_tools;

@derive(bind.Pack)
pub struct Item { id: u32, name: str, score: f64 }

@derive(bind.Pack, Eq)
pub enum Tier { Bronze, Silver, Gold }

/// The key of `mask` must not be empty.
@derive(Show)
pub struct EmptyKey {}

@derive(Show)
pub struct UnknownItem { id: u32 }

@derive(rn.Module)
pub service ItemTools {
    /// Xor with a repeating key.
    fn mask(data: [u8], key: [u8]) -> Vec<u8> fails { EmptyKey }
    /// Run-length encoding: pairs of count (1 to 255) and byte.
    fn run_lengths(data: [u8]) -> Vec<u8>
    /// Highest score first; equal scores by id.
    fn rank(items: Vec<Item>) -> Vec<Item>
    fn top_names(items: Vec<Item>, count: u32) -> Vec<str>
    fn tier_of(item: Item) -> Tier
    fn best_in_tier(items: Vec<Item>, tier: Tier) -> Option<Item>
    fn score_of(items: Vec<Item>, id: u32) -> f64 fails { UnknownItem }
}

fn before(a: Item, b: Item) -> std.Ordering {
    if a.score > b.score { return .Less }
    if a.score < b.score { return .Greater }
    if a.id < b.id { .Less } else if a.id > b.id { .Greater } else { .Equal }
}

fn ranked(items: Vec<Item>) -> Vec<Item> {
    let sorted = items.clone()
    sorted.sort_by(|a, b| before(a, b))
    sorted
}

fn tier_for(score: f64) -> Tier {
    if score >= 98.0 { .Gold } else if score >= 50.0 { .Silver } else { .Bronze }
}

pub layer ItemTools.Live: ItemTools {
    fn mask(data: [u8], key: [u8]) -> Vec<u8> fails { EmptyKey } {
        if key.len() == 0 { fail EmptyKey {} }
        let out = Vec.with_capacity<u8>(data.len())
        for i in 0..data.len() { out.push(data[i] ^ key[i % key.len()]) }
        out
    }

    fn run_lengths(data: [u8]) -> Vec<u8> {
        let out = Vec.new<u8>()
        let i: u64 = 0
        while i < data.len() {
            let count: u64 = 1
            while count < 255 && i + count < data.len() && data[i + count] == data[i] { count = count + 1 }
            out.push(count.to_u8())
            out.push(data[i])
            i = i + count
        }
        out
    }

    fn rank(items: Vec<Item>) -> Vec<Item> { ranked(items) }

    fn top_names(items: Vec<Item>, count: u32) -> Vec<str> {
        let names = Vec.new<str>()
        for item in ranked(items) {
            if names.len() == count.to_u64() { break }
            names.push(item.name.clone())
        }
        names
    }

    fn tier_of(item: Item) -> Tier { tier_for(item.score) }

    fn best_in_tier(items: Vec<Item>, tier: Tier) -> Option<Item> {
        for item in ranked(items) {
            if tier_for(item.score) == tier { return .Some(item.clone()) }
        }
        .None
    }

    fn score_of(items: Vec<Item>, id: u32) -> f64 fails { UnknownItem } {
        for item in items { if item.id == id { return item.score } }
        fail UnknownItem { id: id }
    }
}

/// `blood-rn extract` runs this to learn the operations.
pub fn main() needs { std.sys.Env, std.sys.Stdio } fails { std.sys.IoError } {
    let args = std.os.args()
    if args.len() == 1 && args[0] == "--rn-interface" { std.sys.Stdio.write_out(ItemTools.rn_interface())? }
}

fn sample() -> Vec<Item> {
    let items = Vec.new<Item>()
    items.push(Item { id: 1, name: "ant", score: 12.5 })
    items.push(Item { id: 2, name: "bee", score: 97.25 })
    items.push(Item { id: 3, name: "cat", score: 60.0 })
    items.push(Item { id: 4, name: "dog", score: 60.0 })
    items
}

test "bytes" {
    provide { ItemTools.Live } {
        let data: Vec<u8> = [1, 1, 1, 7]
        let key: Vec<u8> = [255, 1]
        let masked = ItemTools.mask(data, key)?
        assert masked.len() == 4
        assert masked[0] == 254
        assert masked[3] == 6
        let runs = ItemTools.run_lengths(data)
        assert runs.len() == 4
        assert runs[0] == 3
        assert runs[2] == 1
        assert runs[3] == 7
    }
}

test "items" {
    provide { ItemTools.Live } {
        let ranked = ItemTools.rank(sample())
        assert ranked[0].id == 2
        assert ranked[1].id == 3
        assert ranked[3].id == 1
        assert ItemTools.top_names(sample(), 2).len() == 2
        assert ItemTools.best_in_tier(sample(), .Silver).is_some()
        assert (ItemTools.score_of(sample(), 3) ?? -1.0) == 60.0
        assert (ItemTools.score_of(sample(), 9) ?? -1.0) == -1.0
    }
}
```


## Status of the findings (added after the test)

1 (data loss): the README and docs/packaging.md now say `npx expo prebuild --no-clean`. 2: the edit loop shows `--platform ios`
for Macs without the NDK. 3 and 4 and 7: the README has a type example (`@derive(bind.Pack)`, `Eq` for enum comparison) that includes a
bytes function signature. 6: `blood-rn --version` exists. 5 and the `///` documentation comments: still open (not in 0.1.0).
