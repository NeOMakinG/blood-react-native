// Two bugs, written the way an author writes them by accident: nothing checks the index or the sum.
#include "bugs.h"

uint8_t bug_byte_at(const uint8_t *data, size_t, uint32_t i) { return data[i]; }

int32_t bug_add(int32_t a, int32_t b) { return a + b; }
