project(BloodHello)
cmake_minimum_required(VERSION 3.9.0)

set (PACKAGE_NAME BloodHello)
set (CMAKE_VERBOSE_MAKEFILE ON)
set (CMAKE_CXX_STANDARD 20)

# Define C++ library and add all sources
add_library(${PACKAGE_NAME} SHARED
        src/main/cpp/cpp-adapter.cpp
        ../cpp/HybridHello.cpp
        ../cpp/HybridBench.cpp
)

# Prebuilt Blood library. Blood only targets arm64 on Android (docs/known-issues.md),
# so build the app with `-PreactNativeArchitectures=arm64-v8a`.
if(NOT EXISTS ${CMAKE_SOURCE_DIR}/src/main/jniLibs/${ANDROID_ABI}/libbhello.so)
  message(FATAL_ERROR "Missing Blood library for ABI ${ANDROID_ABI}. Run ./build-blood.sh android "
    "and build only arm64-v8a (Blood has no other Android target).")
endif()
add_library(bhello SHARED IMPORTED)
set_target_properties(bhello PROPERTIES IMPORTED_LOCATION
        ${CMAKE_SOURCE_DIR}/src/main/jniLibs/${ANDROID_ABI}/libbhello.so)

# Add Nitrogen specs :)
include(${CMAKE_SOURCE_DIR}/../nitrogen/generated/android/BloodHello+autolinking.cmake)

# Set up local includes
include_directories(
        "src/main/cpp"
        "../cpp"
)

find_library(LOG_LIB log)

# Link all libraries together
target_link_libraries(
        ${PACKAGE_NAME}
        bhello
        ${LOG_LIB}
        android                                   # <-- Android core
)
