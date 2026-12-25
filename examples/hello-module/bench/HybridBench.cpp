#include "HybridBench.hpp"

namespace margelo::nitro::blood {

double HybridBench::noopCpp() { return 0; }

double HybridBench::fnv1aCpp(const std::shared_ptr<ArrayBuffer>& data) {
  uint32_t h = 2166136261u;
  const uint8_t* p = data->data();
  for (size_t i = 0, n = data->size(); i < n; ++i) h = (h ^ p[i]) * 16777619u;
  return static_cast<double>(h);
}

}  // namespace margelo::nitro::blood
