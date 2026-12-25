// Makes a generated HybridObject callable from Node, as Nitro does from a React Native app: same
// conversions, same text in front of errors. Uses the Nitro stub of examples/hello-module/tests.
#pragma once

#include <node_api.h>

#include <cstdint>
#include <cstring>
#include <exception>
#include <memory>
#include <stdexcept>
#include <string>
#include <type_traits>
#include <utility>

#include <NitroModules/ArrayBuffer.hpp>

namespace addon {

using margelo::nitro::ArrayBuffer;

inline void check(napi_status status, const char* what) {
  if (status != napi_ok) throw std::runtime_error(what);
}

template <typename T>
T fromJs(napi_env env, napi_value value) {
  T out{};
  bool lossless = true;
  if constexpr (std::is_same_v<T, double>) {
    check(napi_get_value_double(env, value, &out), "not a number");
  } else if constexpr (std::is_same_v<T, bool>) {
    check(napi_get_value_bool(env, value, &out), "not a boolean");
  } else if constexpr (std::is_same_v<T, int64_t>) {
    check(napi_get_value_bigint_int64(env, value, &out, &lossless), "not a bigint");
  } else if constexpr (std::is_same_v<T, uint64_t>) {
    check(napi_get_value_bigint_uint64(env, value, &out, &lossless), "not a bigint");
  } else if constexpr (std::is_same_v<T, std::string>) {
    size_t size = 0;
    check(napi_get_value_string_utf8(env, value, nullptr, 0, &size), "not a string");
    out.resize(size + 1);
    check(napi_get_value_string_utf8(env, value, out.data(), out.size(), &size), "not a string");
    out.resize(size);
  } else {
    static_assert(std::is_same_v<T, std::shared_ptr<ArrayBuffer>>);
    void* data = nullptr;
    size_t size = 0;
    check(napi_get_arraybuffer_info(env, value, &data, &size), "not an ArrayBuffer");
    out = ArrayBuffer::wrap(static_cast<uint8_t*>(data), size, nullptr);
  }
  if (!lossless) throw std::runtime_error("bigint out of range");
  return out;
}

template <typename T>
napi_value toJs(napi_env env, const T& value) {
  napi_value out = nullptr;
  if constexpr (std::is_same_v<T, double>) {
    check(napi_create_double(env, value, &out), "result");
  } else if constexpr (std::is_same_v<T, bool>) {
    check(napi_get_boolean(env, value, &out), "result");
  } else if constexpr (std::is_same_v<T, int64_t>) {
    check(napi_create_bigint_int64(env, value, &out), "result");
  } else if constexpr (std::is_same_v<T, uint64_t>) {
    check(napi_create_bigint_uint64(env, value, &out), "result");
  } else if constexpr (std::is_same_v<T, std::string>) {
    check(napi_create_string_utf8(env, value.data(), value.size(), &out), "result");
  } else {
    void* data = nullptr;
    check(napi_create_arraybuffer(env, value->size(), &data, &out), "result");
    if (value->size() != 0) std::memcpy(data, value->data(), value->size());
  }
  return out;
}

template <typename Object, typename R, typename... Args, size_t... I>
napi_value invoke(napi_env env, R (Object::*method)(Args...), napi_value* args, std::index_sequence<I...>) {
  static Object object;
  if constexpr (std::is_void_v<R>) {
    (object.*method)(fromJs<std::decay_t<Args>>(env, args[I])...);
    return nullptr;
  } else {
    return toJs<R>(env, (object.*method)(fromJs<std::decay_t<Args>>(env, args[I])...));
  }
}

template <typename Object, typename R, typename... Args>
napi_value invoke(napi_env env, napi_callback_info info, R (Object::*method)(Args...)) {
  size_t count = sizeof...(Args);
  napi_value args[sizeof...(Args) + 1];
  check(napi_get_cb_info(env, info, &count, args, nullptr, nullptr), "arguments");
  if (count != sizeof...(Args)) throw std::runtime_error("wrong number of arguments");
  return invoke(env, method, args, std::index_sequence_for<Args...>());
}

// `name` is static: "Hello.add".
template <auto Method>
void define(napi_env env, napi_value exports, const char* name) {
  const auto callback = [](napi_env env, napi_callback_info info) -> napi_value {
    try {
      return invoke(env, info, Method);
    } catch (const std::exception& e) {
      void* data = nullptr;
      napi_get_cb_info(env, info, nullptr, nullptr, nullptr, &data);
      napi_throw_error(env, nullptr, (std::string(static_cast<const char*>(data)) + "(...): " + e.what()).c_str());
      return nullptr;
    }
  };
  napi_value function;
  void* data = const_cast<char*>(name);
  check(napi_create_function(env, name, NAPI_AUTO_LENGTH, callback, data, &function), "define");
  check(napi_set_named_property(env, exports, std::strchr(name, '.') + 1, function), "define");
}

}  // namespace addon
