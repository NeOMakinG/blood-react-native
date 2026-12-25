#include <jni.h>
#include <fbjni/fbjni.h>
#include "CppHelloOnLoad.hpp"

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return facebook::jni::initialize(vm, []() { margelo::nitro::cpphello::registerAllNatives(); });
}
