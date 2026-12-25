#pragma once

#include "HybridCppHelloSpec.hpp"

namespace margelo::nitro::cpphello {

class HybridCppHello : public HybridCppHelloSpec {
 public:
  HybridCppHello() : HybridObject(TAG) {}

  double add(double a, double b) override;
  double noop() override;
  double fnv1a(const std::shared_ptr<ArrayBuffer>& data) override;
  bool isEven(double n) override;
  std::string greet(const std::string& name) override;
  std::shared_ptr<ArrayBuffer> reverse(const std::shared_ptr<ArrayBuffer>& data) override;
  double checkedDiv(double a, double b) override;
};

}  // namespace margelo::nitro::cpphello
