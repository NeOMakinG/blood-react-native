#include "HybridHello.hpp"

#include "BloodBridge.hpp"

namespace margelo::nitro::blood {

double HybridHello::add(double a, double b) {
  using namespace blood_bridge;
  int32_t r = bhello_add(toI32(a, "add(a)"), toI32(b, "add(b)"));
  throwIfTrapped("add");
  return static_cast<double>(r);
}

double HybridHello::noop() {
  int32_t r = bhello_noop();
  blood_bridge::throwIfTrapped("noop");
  return static_cast<double>(r);
}

double HybridHello::fnv1a(const std::shared_ptr<ArrayBuffer>& data) {
  uint32_t r = bhello_fnv1a(data->data(), data->size());
  blood_bridge::throwIfTrapped("fnv1a");
  return static_cast<double>(r);
}

double HybridHello::noopCpp() { return 0; }

double HybridHello::fnv1aCpp(const std::shared_ptr<ArrayBuffer>& data) {
  uint32_t h = 2166136261u;
  const uint8_t* p = data->data();
  for (size_t i = 0, n = data->size(); i < n; ++i) h = (h ^ p[i]) * 16777619u;
  return static_cast<double>(h);
}
}  // namespace margelo::nitro::blood
