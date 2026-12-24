#pragma once
#include "HybridBenchSpec.hpp"

namespace margelo::nitro::blood {

class HybridBench : public HybridBenchSpec {
 public:
  HybridBench() : HybridObject(TAG) {}
  double noopCpp() override;
  double fnv1aCpp(const std::shared_ptr<ArrayBuffer>& data) override;
};

// Makes "Bench" available to JS. blood-rn writes nitro.json, which only registers its own module,
// so cpp-adapter.cpp (Android) and BenchOnLoad.mm (iOS) call this when the library loads.
void registerBench();

}  // namespace margelo::nitro::blood
