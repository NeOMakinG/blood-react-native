#pragma once
#include "HybridBenchSpec.hpp"

namespace margelo::nitro::blood {

class HybridBench : public HybridBenchSpec {
 public:
  HybridBench() : HybridObject(TAG) {}
  double noopCpp() override;
  double fnv1aCpp(const std::shared_ptr<ArrayBuffer>& data) override;
};

}  // namespace margelo::nitro::blood
