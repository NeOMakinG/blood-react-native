import { posix } from 'node:path'
import { isPacked, type PackedType, type PlainType, type ReturnType } from '../interface.ts'
import type { FnModel, Model } from '../model.ts'
import { HEADER } from './header.ts'

/** What Blood writes in its C header. `str`, `bytes` and packed values cross as pointer and size. */
const C_TYPES: Record<Exclude<PlainType, 'str' | 'bytes'>, string> = {
  i8: 'int8_t',
  i16: 'int16_t',
  i32: 'int32_t',
  i64: 'int64_t',
  u8: 'uint8_t',
  u16: 'uint16_t',
  u32: 'uint32_t',
  u64: 'uint64_t',
  f32: 'float',
  f64: 'double',
  bool: 'bool',
}

/**
 * Per library, not one shared name: iOS links all modules into one binary, where the linker keeps
 * one copy of an inline function, and the copies call different Blood libraries. No C symbol can
 * have this name, because a prefix cannot start with `blood_`.
 */
const bridgeNamespace = (model: Model): string => `blood_bridge_${model.config.prefix}`

const cxxNamespace = (model: Model): string =>
  ['margelo', 'nitro', ...model.config.cxxNamespace.split('.')].join('::')

/** The glue passes packed values on as bytes: `codec.ts` writes and reads them. */
const isBytes = (type: ReturnType): type is 'bytes' | PackedType => type === 'bytes' || isPacked(type)

const className = (model: Model): string => `Hybrid${model.config.moduleName}`

/** `Hybrid<Module>.hpp`: the class nitrogen's autolinking creates. */
export function emitCppHeader(model: Model): string {
  const name = className(model)
  return `${HEADER}#pragma once

#include "${name}Spec.hpp"

namespace ${cxxNamespace(model)} {

class ${name} : public ${name}Spec {
 public:
  ${name}() : HybridObject(TAG) {}

${model.functions.map((fn) => `  ${cxxReturn(fn.returns)} ${fn.jsName}(${cxxParams(fn)}) override;\n`).join('')}};

}  // namespace ${cxxNamespace(model)}
`
}

/**
 * `Hybrid<Module>.cpp`: converts the arguments and the result of each function. JS names have no
 * underscore after their first letter, so the locals named `rn_*` never clash with a parameter.
 */
export function emitCppSource(model: Model): string {
  const { outputs } = model.config
  const include = (file: string): string =>
    `#include "${posix.relative(posix.dirname(outputs.cppSource), file)}"`
  const blocks = [
    `namespace rn = ::${bridgeNamespace(model)};`,
    ...(model.functions.some((fn) => isBytes(fn.returns)) ? [ARRAY_BUFFER] : []),
    ...model.functions.map((fn) => emitFn(model, fn)),
  ]
  return `${HEADER}${include(outputs.cppHeader)}

#include <utility>

${include(outputs.cppBridge)}

namespace ${cxxNamespace(model)} {

${blocks.join('\n\n')}

}  // namespace ${cxxNamespace(model)}
`
}

const ARRAY_BUFFER = `// Hands the bytes to JS without a copy.
static std::shared_ptr<ArrayBuffer> rn_array_buffer(rn::Bytes&& bytes) {
  uint8_t* data = bytes.data.get();
  auto buffer = ArrayBuffer::wrap(data, bytes.size, [data] { delete[] data; });
  bytes.data.release();
  return buffer;
}`

function emitFn(model: Model, fn: FnModel): string {
  return (
    `${cxxReturn(fn.returns)} ${className(model)}::${fn.jsName}(${cxxParams(fn)}) {\n` +
    `${fn.buffered ? bufferedBody(fn) : directBody(fn)}}`
  )
}

function directBody(fn: FnModel): string {
  const call = `::${fn.symbol}(${fn.params.map(argument).join(', ')});\n`
  if (fn.returns === 'void') return `  ${call}  rn::checkTrap();\n`
  return `  const auto rn_result = ${call}  rn::checkTrap();\n  return ${toJs(fn.returns, 'rn_result')};\n`
}

function bufferedBody(fn: FnModel): string {
  const args = [...fn.params.map(argument), 'rn_out', 'rn_cap'].join(', ')
  const call = `[&](uint8_t* rn_out, size_t rn_cap) {\n    return ::${fn.symbol}(${args});\n  }`
  if (isBytes(fn.returns)) return `  return rn_array_buffer(rn::callBytes(${call}));\n`
  switch (fn.returns) {
    case 'void':
      return `  rn::callVoid(${call});\n`
    case 'str':
      return `  return rn::callString(${call});\n`
    default:
      return `  return ${toJs(fn.returns, `rn::callScalar<${C_TYPES[fn.returns]}>(${call})`)};\n`
  }
}

/** One parameter as C arguments. Conversions that can throw run before the call. */
function argument({ jsName, type }: FnModel['params'][number]): string {
  if (isBytes(type)) return `${jsName}->data(), ${jsName}->size()`
  switch (type) {
    case 'str':
      return `rn::utf8(${jsName}), ${jsName}.size()`
    // Nitro refuses a bigint that does not fit.
    case 'i64':
    case 'u64':
    case 'bool':
    case 'f64':
      return jsName
    case 'f32':
      return `rn::toF32(${jsName})`
    default:
      return `rn::toInt<${C_TYPES[type]}>(${jsName}, "${jsName}")`
  }
}

function toJs(type: ReturnType, value: string): string {
  return cxxReturn(type) === 'double' && type !== 'f64' ? `static_cast<double>(${value})` : value
}

/** The types nitrogen picks for those of the spec, see `nitroType`. */
function cxxReturn(type: ReturnType): string {
  if (isBytes(type)) return 'std::shared_ptr<ArrayBuffer>'
  switch (type) {
    case 'void':
      return 'void'
    case 'str':
      return 'std::string'
    case 'bool':
    case 'i64':
    case 'u64':
      return C_TYPES[type]
    default:
      return 'double'
  }
}

function cxxParams(fn: FnModel): string {
  return fn.params
    .map(({ jsName, type }) =>
      type === 'str' || isBytes(type) ? `const ${cxxReturn(type)}& ${jsName}` : `${cxxReturn(type)} ${jsName}`,
    )
    .join(', ')
}

/** `BloodBridge.hpp`: the protocol of docs/interface-schema.md, the same for every module. */
export function emitCppBridge(model: Model): string {
  const { prefix, rtPrefix, headerName } = model.config
  const namespace = bridgeNamespace(model)
  return `${HEADER}// How to call the Blood library: arguments, results, errors and traps. Does not need Nitro.
#pragma once

#include <bit>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <limits>
#include <memory>
#include <stdexcept>
#include <string>
#include <type_traits>
#include <utility>

#include "${headerName}"

namespace ${namespace} {

// Returned instead of a size: the call failed, or there is nothing to read.
inline constexpr uint64_t FAILED = UINT64_MAX;
// Results up to this size need one call, larger ones a second call to read them.
inline constexpr size_t FIRST_BUFFER = 256;

inline const uint8_t* utf8(const std::string& text) { return reinterpret_cast<const uint8_t*>(text.data()); }
inline uint8_t* utf8(std::string& text) { return reinterpret_cast<uint8_t*>(text.data()); }

// JS numbers are doubles: refuses fractions, NaN and values that do not fit.
template <typename T>
T toInt(double value, const char* name) {
  static_assert(std::is_integral_v<T> && sizeof(T) <= 4);
  constexpr T min = std::numeric_limits<T>::min();
  constexpr T max = std::numeric_limits<T>::max();
  if (!(value >= static_cast<double>(min) && value <= static_cast<double>(max)) || std::trunc(value) != value) {
    throw std::invalid_argument(std::string(name) + ": expected an integer from " + std::to_string(min) + " to " +
                                std::to_string(max));
  }
  return static_cast<T>(value);
}

// Rounds as Math.fround does: to an infinity beyond the range of float, where the cast alone is undefined.
inline float toF32(double value) {
  constexpr float max = std::numeric_limits<float>::max();
  if (std::abs(value) <= max || std::isnan(value)) return static_cast<float>(value);
  // Halfway between max and 2^128: anything smaller is nearer to max.
  const float size = std::abs(value) < 0x1.ffffffp127 ? max : std::numeric_limits<float>::infinity();
  return value < 0 ? -size : size;
}

// Replaces invalid UTF-8 with U+FFFD, one for each longest part of a sequence, as JS does.
inline std::string toValidUtf8(std::string text) {
  std::string fixed;
  size_t copied = 0;  // text[0, copied) is in fixed; stays 0 when all of text is valid
  for (size_t at = 0; at < text.size();) {
    const auto byte = [&](size_t i) { return static_cast<uint8_t>(text[i]); };
    const uint8_t lead = byte(at);
    if (lead < 0x80) {
      ++at;
      continue;
    }
    const size_t length = lead >= 0xC2 && lead <= 0xDF ? 2 : lead >= 0xE0 && lead <= 0xEF ? 3 : lead >= 0xF0 && lead <= 0xF4 ? 4 : 0;
    // The second byte is limited further: no overlong forms, no surrogates, nothing above U+10FFFF.
    uint8_t low = lead == 0xE0 ? 0xA0 : lead == 0xF0 ? 0x90 : 0x80;
    uint8_t high = lead == 0xED ? 0x9F : lead == 0xF4 ? 0x8F : 0xBF;
    size_t end = at + 1;
    while (end < at + length && end < text.size() && byte(end) >= low && byte(end) <= high) {
      ++end;
      low = 0x80;
      high = 0xBF;
    }
    if (end != at + length) {
      fixed.append(text, copied, at - copied).append("\\xEF\\xBF\\xBD");
      copied = end;
    }
    at = end;
  }
  if (copied == 0) return text;
  return fixed.append(text, copied, std::string::npos);
}

// Nitro reads what() as a C string, where a NUL would end the message. So a NUL becomes \\0, and a
// backslash becomes two; the generated index.ts turns them back.
inline std::string escaped(const std::string& text) {
  std::string out;
  out.reserve(text.size());
  for (const char c : text) {
    if (c == '\\\\' || c == '\\0') out += '\\\\';
    out += c == '\\0' ? '0' : c;
  }
  return out;
}

// A trapped call returns 0, which can also be a valid result. So call this right after every call
// into Blood, on the same thread, before using what it returned.
inline void checkTrap() {
  const int32_t code = ::${rtPrefix}_last_trap_code();
  if (code == 0) [[likely]] return;
  const char* text = ::${rtPrefix}_last_trap_msg();
  std::string message = text == nullptr ? "unknown trap" : text;  // the next call can overwrite it
  throw std::runtime_error("[blood-trap:" + std::to_string(code) + "] " + escaped(toValidUtf8(std::move(message))));
}

// Throws the error of the call that just failed on this thread.
[[noreturn]] inline void throwError() {
  std::string message;
  // FAILED also when there was no memory to store the message, so it is not always a size.
  const uint64_t size = ::${prefix}_rn_error(nullptr, 0);
  checkTrap();
  if (size != FAILED) {
    message.resize(size);
    const uint64_t read = ::${prefix}_rn_error(utf8(message), message.size());
    checkTrap();
    if (read != size) message.clear();
  }
  // "<error type>: <text>"
  const size_t colon = message.find(": ");
  if (colon == std::string::npos) throw std::runtime_error("[blood:Unknown] unknown Blood error");
  throw std::runtime_error("[blood:" + message.substr(0, colon) + "] " + escaped(toValidUtf8(message.substr(colon + 2))));
}

// The buffered functions: call(out, cap) returns the size of the result, or FAILED. A result larger
// than cap is stored in Blood until readStored.
//
// Limit: a stored result can only be dropped by reading it. If this code throws before it did (no
// memory for the buffer), Blood keeps the result until this thread's next buffered call or exit.
template <typename Call>
uint64_t callBuffered(Call&& call, uint8_t* out, size_t cap) {
  const uint64_t size = call(out, cap);
  checkTrap();
  if (size == FAILED) throwError();
  return size;
}

inline void readStored(uint8_t* out, uint64_t size) {
  const uint64_t read = ::${prefix}_rn_read(out, size);
  checkTrap();
  if (read != size) throw std::runtime_error("Blood lost the result of a call");
}

template <typename Call>
std::string callString(Call&& call) {
  uint8_t first[FIRST_BUFFER];
  const uint64_t size = callBuffered(call, first, sizeof first);
  std::string text;
  if (size <= sizeof first) {
    text.assign(reinterpret_cast<const char*>(first), size);
  } else {
    text.resize(size);
    readStored(utf8(text), size);
  }
  return toValidUtf8(std::move(text));
}

struct Bytes {
  std::unique_ptr<uint8_t[]> data;  // never null, also when size is 0
  size_t size;
};

template <typename Call>
Bytes callBytes(Call&& call) {
  std::unique_ptr<uint8_t[]> data(new uint8_t[FIRST_BUFFER]);
  const uint64_t size = callBuffered(call, data.get(), FIRST_BUFFER);
  if (size > FIRST_BUFFER) {
    data.reset(new uint8_t[size]);
    readStored(data.get(), size);
  }
  return {std::move(data), size};
}

inline void expectSize(uint64_t size, size_t expected) {
  if (size != expected) throw std::runtime_error("unexpected result size: the Blood library does not match this code");
}

// The scalar result of a function that can fail: its little-endian bytes.
template <typename T, typename Call>
T callScalar(Call&& call) {
  static_assert(std::endian::native == std::endian::little);
  uint8_t out[sizeof(T)];
  expectSize(callBuffered(call, out, sizeof out), sizeof out);
  if constexpr (std::is_same_v<T, bool>) {
    return out[0] != 0;
  } else {
    T value;
    std::memcpy(&value, out, sizeof value);
    return value;
  }
}

template <typename Call>
void callVoid(Call&& call) {
  expectSize(callBuffered(call, nullptr, 0), 0);
}

}  // namespace ${namespace}
`
}
