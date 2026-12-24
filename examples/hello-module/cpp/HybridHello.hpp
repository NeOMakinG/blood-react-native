#pragma once
#include "HybridHelloSpec.hpp"

namespace margelo::nitro::blood {
class HybridHello : public HybridHelloSpec {
 public:
  HybridHello() : HybridObject(TAG) {}
  double add(double a, double b) override;
};
}  // namespace margelo::nitro::blood
