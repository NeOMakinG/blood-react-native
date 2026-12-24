#include <jni.h>
#include <fbjni/fbjni.h>
#include "BloodHelloOnLoad.hpp"
#include "HybridBench.hpp"

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return facebook::jni::initialize(vm, []() {
    margelo::nitro::blood::registerAllNatives();
    margelo::nitro::blood::registerBench();
  });
}
