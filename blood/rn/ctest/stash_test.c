/* rn_stash.c when memory or thread-local storage runs out. The real file is compiled in below
   with its allocators replaced, so it needs no test hooks of its own. */
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int no_malloc, no_calloc, no_key;
static void *test_malloc(size_t n) { return no_malloc ? NULL : malloc(n); }
static void *test_calloc(size_t n, size_t size) { return no_calloc ? NULL : calloc(n, size); }
static int test_key_create(pthread_key_t *k, void (*f)(void *)) { return no_key ? 11 : pthread_key_create(k, f); }
#define malloc test_malloc
#define calloc test_calloc
#define pthread_key_create test_key_create
#include "../rn_stash.c"

static int failures;
#define CHECK(cond) \
    do { if (!(cond)) { failures++; fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); } } while (0)
#define U8(s) ((const uint8_t *)(s))

/* Nothing can be stored, and both reads say so without touching the buffer. */
static void nothing_stored(void) {
    uint8_t out[8] = {0xAA};
    CHECK(blood_rn_stash_put_result(U8("abc"), 3) == 0);
    CHECK(blood_rn_stash_put_error(U8("abc"), 3) == 0);
    CHECK(blood_rn_stash_read_result(out, sizeof out) == UINT64_MAX);
    CHECK(blood_rn_stash_read_error(out, sizeof out) == UINT64_MAX);
    CHECK(blood_rn_stash_read_error(NULL, 0) == UINT64_MAX); /* the size query a caller makes first */
    blood_rn_stash_reset();
    CHECK(out[0] == 0xAA);
}

int main(int argc, char **argv) {
    (void)argv;
    if (argc > 1) { /* its own process: the key is created once */
        no_key = 1;
        nothing_stored();
    } else {
        uint8_t out[8];
        no_calloc = 1;
        nothing_stored(); /* no slot */
        no_calloc = 0;
        no_malloc = 1;
        nothing_stored(); /* a slot, no room for the bytes */
        no_malloc = 0;
        CHECK(blood_rn_stash_put_error(U8("old"), 3) == 1);
        no_malloc = 1;
        CHECK(blood_rn_stash_put_error(U8("new"), 3) == 0);
        CHECK(blood_rn_stash_read_error(out, sizeof out) == UINT64_MAX); /* not the stale message */
        no_malloc = 0;
        CHECK(blood_rn_stash_put_error(U8("new"), 3) == 1); /* works again */
        CHECK(blood_rn_stash_read_error(out, sizeof out) == 3 && memcmp(out, "new", 3) == 0);
        blood_rn_stash_reset();
    }
    printf(failures ? "%d check(s) failed\n" : "rn stash out of memory: all checks passed\n", failures);
    return failures != 0;
}
