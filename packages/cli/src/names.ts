/** `checked_div` -> `checkedDiv`. A leading underscore is kept. */
export function camelCase(name: string): string {
  return name.replace(/(?<=[A-Za-z0-9])_+([A-Za-z0-9]?)/g, (_, next: string) => next.toUpperCase())
}

/** `Hello` -> `hello`: the name of the exported object. */
export function lowerFirst(name: string): string {
  return name.charAt(0).toLowerCase() + name.slice(1)
}

const words = (text: string): string[] => text.trim().split(/\s+/)

/** Keywords and macros: they cannot name a function, a parameter or a namespace in the generated code. */
const KEYWORDS = new Set([
  // C++. Nitrogen writes method and parameter names to C++ unescaped.
  ...words(`alignas alignof and and_eq asm auto bitand bitor bool break case catch char char8_t
    char16_t char32_t class compl concept const consteval constexpr constinit const_cast continue
    co_await co_return co_yield decltype default delete do double dynamic_cast else enum explicit
    export extern false float for friend goto if inline int long mutable namespace new noexcept not
    not_eq nullptr operator or or_eq private protected public register reinterpret_cast requires
    return short signed sizeof static static_assert static_cast struct switch template this
    thread_local throw true try typedef typeid typename union unsigned using virtual void volatile
    wchar_t while xor xor_eq`),
  // Macros in the C and Objective-C headers, or built into GNU C++ (`unix` is 1 on Android).
  ...words('assert errno linux nil stderr stdin stdout unix'),
  // JavaScript modules.
  ...words(`arguments await debugger eval extends finally function implements import in instanceof
    interface let null package super typeof undefined var with yield`),
  // TypeScript words that cannot name a type (`export type as = ...` does not parse).
  ...words('any as asserts bigint boolean declare infer is keyof never number object readonly satisfies string symbol unique unknown'),
])

/**
 * Members of every Nitro HybridObject, in JS or in C++: the public and protected ones of
 * `HybridObject` and `HybridObjectPrototype` (Nitro 0.37), which the generated class inherits.
 * Those in snake_case (`shared_cast`, `shared_from_this`) are not here: no JS name can equal them.
 */
const HYBRID_OBJECT_MEMBERS = new Set(
  words(`constructor dispose equals getExternalMemorySize getName getPrototype loadHybridMethods name
    prototype registerHybrids shared toObject toString`),
)

/**
 * What the generated TypeScript declares, imports or uses by its own name, so that nothing from the
 * service or the configuration may have it; Promise is what nitrogen makes async functions of.
 * The names of `codec.ts` are not here: `index.ts` imports them with a `$`, which no Blood name
 * contains.
 */
const GENERATED_CODE_NAMES = words(`ArrayBuffer BloodError BloodTrap Error HybridObject Int64
  NitroModules Number Promise UInt64`)

/** Struct and enum names that the generated `index.ts` cannot declare. */
const TAKEN_TYPE_NAMES = new Set([
  ...GENERATED_CODE_NAMES,
  // TypeScript refuses these.
  ...words('any asserts bigint boolean infer keyof never number object readonly string symbol unique unknown'),
])

/** Module names that the Nitro spec cannot declare. */
const TAKEN_MODULE_NAMES = new Set([
  ...GENERATED_CODE_NAMES,
  // Its C++ class would be Nitro's own HybridObject.
  'Object',
  // Nitrogen takes it for the type of TypeScript, as it does with Promise.
  'Record',
])

export function isTakenTypeName(name: string): boolean {
  return isKeyword(name) || TAKEN_TYPE_NAMES.has(name)
}

/** Also refuses keywords: the wrapper exports module `Default` as `default`. */
export function isTakenModuleName(name: string): boolean {
  return isKeyword(lowerFirst(name)) || TAKEN_MODULE_NAMES.has(name)
}

export function isKeyword(name: string): boolean {
  return KEYWORDS.has(name)
}

export function isHybridObjectMember(name: string): boolean {
  return HYBRID_OBJECT_MEMBERS.has(name)
}

/** Java and Kotlin keywords that `KEYWORDS` lacks. The Android namespace is a package of both. */
const ANDROID_KEYWORDS = new Set(
  words('_ abstract byte final fun native strictfp synchronized throws transient typealias val when'),
)

export function isAndroidKeyword(name: string): boolean {
  return ANDROID_KEYWORDS.has(name)
}

/** `lib<name>.so` of Android, React Native, Nitro and Expo: an app cannot have a second one. */
const SYSTEM_LIBRARIES = new Set(
  words(`android appmodules c dl egl expo expo-modules-core fbjni glesv1_cm glesv2 glesv3 hermes
    hermestooling hermesvm icu jnigraphics jsi log m mediandk nitromodules opensles react reactnative
    vulkan yoga z`),
)

export function isSystemLibrary(name: string): boolean {
  return SYSTEM_LIBRARIES.has(name.toLowerCase())
}

/** Targets that CMake or Ninja define themselves. The Android library is a CMake target. */
const CMAKE_TARGETS = new Set(words('all clean edit_cache help install package rebuild_cache test'))

export function isCmakeTarget(name: string): boolean {
  return CMAKE_TARGETS.has(name)
}
