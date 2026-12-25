// The C ABI that the Blood, C++ and Rust versions share.
#pragma once
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
uint8_t bug_byte_at(const uint8_t *data, size_t len, uint32_t i);
int32_t bug_add(int32_t a, int32_t b);
#ifdef __cplusplus
}
#endif
