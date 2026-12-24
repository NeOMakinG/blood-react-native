// The parts of Nitro that nitrogen's spec and the glue use, so that both run without a JS engine.
// packages/cli/test/native.test.ts compiles the glue against the real headers.
#pragma once
#include <memory>
#include <string>

namespace margelo::nitro {

class HybridObject {
 public:
  explicit HybridObject(const char*) {}
  virtual ~HybridObject() = default;

 protected:
  virtual void loadHybridMethods() {}
};

}  // namespace margelo::nitro
