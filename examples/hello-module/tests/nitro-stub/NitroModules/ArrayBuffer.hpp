#pragma once
#include <cstddef>
#include <cstdint>
#include <functional>
#include <memory>
#include <utility>

namespace margelo::nitro {

class ArrayBuffer {
 public:
  ArrayBuffer(uint8_t* data, size_t size, std::function<void()>&& deleter)
      : data_(data), size_(size), deleter_(std::move(deleter)) {}
  ArrayBuffer(const ArrayBuffer&) = delete;
  ~ArrayBuffer() { if (deleter_) deleter_(); }
  uint8_t* data() { return data_; }
  size_t size() const { return size_; }
  static std::shared_ptr<ArrayBuffer> wrap(uint8_t* data, size_t size, std::function<void()>&& deleter) {
    return std::make_shared<ArrayBuffer>(data, size, std::move(deleter));
  }

 private:
  uint8_t* data_;
  size_t size_;
  std::function<void()> deleter_;
};

}  // namespace margelo::nitro
