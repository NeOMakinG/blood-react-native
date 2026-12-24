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
    interface let null package super typeof var with yield`),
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

export function isKeyword(name: string): boolean {
  return KEYWORDS.has(name)
}

export function isHybridObjectMember(name: string): boolean {
  return HYBRID_OBJECT_MEMBERS.has(name)
}
