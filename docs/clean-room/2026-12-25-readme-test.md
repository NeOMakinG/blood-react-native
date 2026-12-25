# Clean-room test of the blood-react-native README (2026-12-25)

Commit tested: `0022642` (fresh clone of the public repo). Sources used: README.md, the docs it links to, the output of
the tools, `blood guide std`, and Blood's own README and docs/targets.md.

## Result

| | Android (x86_64 emulator, API 35) | iOS (arm64 simulator, Xcode 26.3) |
|---|---|---|
| First app build | worked first time | worked first time |
| Right values from TypeScript | yes | yes |
| Typed error (`BloodError`, type `EmptyText`) | yes | yes |
| Trap caught (`BloodTrap`), next call works | yes | yes |
| Update: behaviour changed, rebuilt | yes | yes |
| Update: function added, rebuilt | yes | yes |
| `git clone` to first successful call | 9 min 15 s | 7 min 9 s |

The module itself needed outside help once: `blood-rn init` failed on the Linux Android machine, which has no clang (gap 1).

The times are for an automated run with Blood, NDK, JDK, Xcode, CocoaPods and Node already installed. They include short
waits while the other machine was in use. They do not predict how long a person needs. The first Android build took
3 min 45 s of it; later ones took 4 s. The iOS time ends at the last write to Expo's log, the Android time is from logcat.

Output, the same on both platforms:

    twice(21) = 42
    shout(hey) = "HEY!"
    initial(ada) = "A"
    initial(blank) threw BloodError type=EmptyText message=EmptyText { length: 2 }
    twice(2^31-1) threw BloodTrap code=1 message=trap: integer_overflow in blood_word_tools:... at main.blood:15
    twice(4) after trap = 8

## Gaps and bugs, most important first

1. **Clang is missing from the requirements (stopped me, Linux).** `blood-rn init` failed with
   `native link failed for blood_word_tools.main` / `native compile: could not start clang`.
   The README lists "Node 22, Blood 0.0.22 [...] Android NDK r27+ / JDK 17". Only Blood's own README says Linux needs
   Clang 16+. The same command failed without clang and worked with it. The error does not say what to install.
   After the fix, repeating the command continued as documented.
2. **iOS minimum version is wrong (bug, not tested on an old iOS).** The podspec and the CLI README say 16.4 (default and minimum), but both
   Blood libraries are built for 17.0, which is also the target in Blood's docs/targets.md. The linker warns:
   `libbwordtools.a[2](prelink.o)) was built for newer 'iOS-simulator' version (17.0) than being linked (16.4)`.
   An app could be offered to iOS 16.4-16.7 users with a library that is not built for it.
3. **No usage example in the README.** It ends at `expo run`. The import is only in docs/packaging.md
   (`import { mySensor } from 'my-sensor'`). No page shows a call with `catch`, or that `BloodError` and `BloodTrap` are
   imported from the module. I read the generated `src/index.ts` to find out.
4. **The step that creates the app is missing.** The README says `cd ../my-app   # an Expo SDK 57 app`. `create-expo-app@latest` now
   makes SDK 58, which known-issues.md says needs Xcode 26.4+. I guessed `--template blank-typescript@sdk-57`, which worked.
5. **`double` is refused as a function name.** `functions[0].name: "double" is a keyword or macro in C++ or JavaScript; rename it in Blood`.
   The message is clear, but the README does not mention the rule and the CLI README only gives `delete` as an example.
6. **`blood check` and `blood test` fail after an edit of main.blood.** Until `blood-rn all` succeeds, they report the old generated
   file: ``no method `rn_add` on `blood_word_tools.WordTools` [...] at exports.blood:5:83``. The docs only mention the
   fresh-clone case (`blood-rn sync`). My own error was listed too, but after three that were not mine.
7. **"Node 22" is not exact enough.** With 22.12.0 npm prints many `EBADENGINE` warnings; React Native 0.86 wants
   `^20.19.4 || ^22.13.0 || ^24.3.0 || >= 25.0.0`. Everything still worked.
8. **The README does not name ANDROID_HOME.** Without an NDK, `init` stops at once with a good message that does. Only the linked docs say it earlier.
9. **The update steps in the README stop after `npm install`.** That the app must be built again is only in docs/packaging.md.
10. **No help for writing Blood.** I guessed `to_upper()` (does not exist) and `let mut` (`` `let mut` was removed``).
    `blood guide std` had the answers; the README could name it.
11. **Error fields are only text.** `EmptyText { length: 2 }` arrives in `message`; `length` is not a property. Not documented.
12. **Nitro version is not pinned.** The docs ask for the exact version, but `npm install react-native-nitro-modules@0.37.2`
    saves `^0.37.2`. `--save-exact` would fix it.
13. **examples/README.md differs from the README** (by reading, not run): `npm run specs` and `./build-blood.sh android` against `blood-rn all`.

## Statements in the docs that I checked and found right

- Plain `npm install --install-links` keeps the old copy; uninstall and install replaces it.
- `blood-rn init` continues after a failure.
- The Blood install command works (run on Linux with an empty home directory; about 5 s, 241 MB). It does not mention clang.

## Suggested README changes

1. Requirements: add "on Linux: Clang 16+ (`apt install clang`)", "Node 22.13+", and "`ANDROID_HOME` set to the SDK".
2. Start "Your own module" with `npx create-expo-app@latest my-app --template blank-typescript@sdk-57`.
3. Add a usage example after the install steps:

       import { BloodError, mySensor } from 'my-sensor'

       mySensor.add(40, 2) // 42
       try {
         mySensor.divide(1, 0)
       } catch (error) {
         if (error instanceof BloodError) console.log(error.type) // "DivByZero"
       }

4. Add "then run `npx expo run:...` again" to the update steps.
5. One line on names (C++ and JS keywords such as `double`, `delete` are refused) and one on `blood guide std`.
6. Use `npm install --save-exact react-native-nitro-modules@0.37.2`.

Code: raise the iOS minimum to 17.0 (podspec default and check), and have `blood-rn` look for clang on Linux before it starts.

## What I did that the README does not say

- Clang: linked the NDK's own clang into the test directory, because I could not install packages on that machine.
- Set `android.package` and `ios.bundleIdentifier` in app.json myself, as an existing app would have.
- npm prefix and caches, and the Gradle home, were inside the test directory, so `npm link` with a system-wide Node was not tested.
- The machines are shared: a private adb server that only saw the emulator, and `--device` for the assigned simulator.

Not tested: real devices, release builds, SDK 58, `expo run:android` without `--all-arch`, the repo's example app,
`expo prebuild` on an app that already has native directories.

## Log (UTC)

| Time | Machine | Step | Result |
|---|---|---|---|
| 04:00:54 | local | clone, read the docs | ok |
| 04:01:56 | Android | clone; `npm ci`, build, `npm link` of the CLI | ok, 4 s |
| 04:02:00 | iOS | the same | ok, 6 s |
| 04:02:15 | Android | `blood-rn init ../word-tools` | failed: no clang (1) |
| 04:02:16 | Android | create-expo-app, SDK 57 template (guess) | ok, 33 s |
| 04:02:51 | iOS | `blood-rn init ../word-tools --platform ios` | ok, 57 s |
| 04:03:48 | iOS | create-expo-app, SDK 57 template | ok, 51 s |
| about 04:04 | local | `blood-rn init` without an NDK | stops with a clear message (8) |
| 04:05:02 | Android | `init` again, with clang | ok, 7 s |
| 04:05:22 | Android | `blood check` of my service | failed: stale exports.blood (6), no `to_upper` (10) |
| 04:05:37 | Android | `blood-rn all` | failed: `let mut` (10) |
| 04:05:43 | Android | `blood-rn all` | failed: name `double` (5) |
| 04:05:58 | Android | `blood-rn all`, `blood test` | ok, 3 s and 4 s |
| 04:06:11 | iOS | `blood-rn all --platform ios`, `blood test` | ok, 7 s and 3 s |
| 04:06:55 | both | .npmrc, Nitro, module, plugin, App.tsx, `tsc` | ok |
| 04:07:16 | Android | `npx expo run:android --all-arch` | ok; first calls 04:11:11 |
| 04:07:23 | iOS | `npx expo run:ios` | ok, linker warning (2); first calls 04:09:09 |
| 04:11:57 | both | change `shout`, README update steps, run again | ok, new result |
| 04:13:19 | both | add `vowels`, update steps, run again | ok, new function works |
| 04:14:22 | local | Blood install command with an empty home directory | ok |

## Status of the findings (added after the test)

Fixed in the following commit: 1 (clang now in the README requirements, and `blood-rn` checks for it on Linux),
2 (the iOS minimum is 17.0 everywhere, and the generated Expo plugin raises the app's target; verified by a Release
simulator build with no linker warning), 3 (usage example in the README), 4 (SDK 57 app-creation command), 5 (refused
names documented), 7 and 8 (requirements), 9 (rebuild step in the update loop), 10 (`blood guide std`), 11 (documented as a
limit: error fields arrive only as text), 12 (`--save-exact`), 13 (the examples README now agrees).
Still open: 6 (`blood check`/`blood test` complain about stale generated code until `blood-rn all` succeeds after an edit).
