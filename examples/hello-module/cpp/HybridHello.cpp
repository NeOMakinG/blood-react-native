#include "HybridHello.hpp"

#include "BloodBridge.hpp"

namespace margelo::nitro::blood {

double HybridHello::add(double a, double b) {
  using namespace blood_bridge;
  int32_t r = bhello_add(toI32(a, "add(a)"), toI32(b, "add(b)"));
  throwIfTrapped("add");
  return static_cast<double>(r);
}
}  // namespace margelo::nitro::blood
