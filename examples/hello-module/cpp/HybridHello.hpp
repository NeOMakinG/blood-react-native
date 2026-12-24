#pragma once
#include "HybridHelloSpec.hpp"

namespace margelo::nitro::blood {
class HybridHello : public HybridHelloSpec {
 public:
  HybridHello() : HybridObject(TAG) {}
  double add(double a, double b) override;
  double noop() override;
  double fnv1a(const std::shared_ptr<ArrayBuffer>& data) override;
  double noopCpp() override;
  double fnv1aCpp(const std::shared_ptr<ArrayBuffer>& data) override;
};
}  // namespace margelo::nitro::blood
