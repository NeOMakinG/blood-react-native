/* Every bhello_* export through the real C ABI, against the header Blood generates. */
#include <limits.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "bhello.h"

static atomic_int failures; /* both threads check */
#define CHECK(cond) \
    do { if (!(cond)) { failures++; fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); } } while (0)
/* A call that must not trap. */
#define OK(cond) do { CHECK(cond); CHECK(bhello_rt_last_trap_code() == 0); } while (0)

#define FAILED UINT64_MAX
#define U8(s) ((const uint8_t *)(s))

static uint64_t greet(const char *name, uint8_t *out, size_t cap) {
    return bhello_greet(U8(name), strlen(name), out, cap);
}

static int32_t i32_le(const uint8_t *p) {
    return (int32_t)((uint32_t)p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24);
}

static void scalars(void) {
    OK(bhello_add(40, 2) == 42);
    OK(bhello_add(-5, 2) == -3);
    OK(bhello_noop() == 0);
    OK(bhello_fnv1a(U8("a"), 1) == 3826002220u);
    OK(bhello_fnv1a(NULL, 0) == 2166136261u);
    OK(bhello_is_even(-4) == true);
    OK(bhello_is_even(7) == false);
}

static void results_that_fit(void) {
    uint8_t out[64];
    OK(greet("Neo", out, sizeof out) == 11);
    CHECK(memcmp(out, "Hello, Neo!", 11) == 0);
    OK(greet("Neo", out, 11) == 11); /* exact fit */
    CHECK(bhello_rn_read(out, sizeof out) == FAILED); /* nothing was stashed */
    OK(greet("", out, sizeof out) == 8);
    CHECK(memcmp(out, "Hello, !", 8) == 0);
    OK(bhello_greet(NULL, 0, out, sizeof out) == 8);

    const char *utf8 = "Zo\xC3\xAB \xE6\x97\xA5\xE6\x9C\xAC \xF0\x9F\xA9\xB8"; /* 2, 3 and 4 byte sequences */
    size_t n = strlen(utf8);
    OK(greet(utf8, out, sizeof out) == n + 8);
    CHECK(memcmp(out + 7, utf8, n) == 0);
    OK(greet("\xFF", out, sizeof out) == 11); /* invalid: U+FFFD */
    CHECK(memcmp(out + 7, "\xEF\xBF\xBD", 3) == 0);

    const uint8_t data[] = {1, 0, 2, 255};
    OK(bhello_reverse(data, sizeof data, out, sizeof out) == 4);
    CHECK(memcmp(out, "\xFF\x02\x00\x01", 4) == 0);
    OK(bhello_reverse(NULL, 0, out, sizeof out) == 0);
    OK(bhello_reverse(NULL, 0, NULL, 0) == 0);
}

static void large_results(void) {
    uint8_t out[16];
    memset(out, 0xAA, sizeof out);
    OK(greet("a longer name", out, 4) == 21);
    CHECK(out[0] == 0xAA); /* too small: untouched */
    OK(bhello_rn_read(out, 4) == 21); /* still too small: kept */
    uint8_t fit[21];
    OK(bhello_rn_read(fit, sizeof fit) == 21);
    CHECK(memcmp(fit, "Hello, a longer name!", 21) == 0);
    OK(bhello_rn_read(fit, sizeof fit) == FAILED); /* handed over once */

    size_t n = 3u << 20;
    uint8_t *in = malloc(n), *big = malloc(n);
    if (!in || !big) abort();
    for (size_t i = 0; i < n; i++) in[i] = (uint8_t)(i * 31 + (i >> 8));
    OK(bhello_reverse(in, n, NULL, 0) == n);
    OK(bhello_rn_read(big, n) == n);
    size_t wrong = 0;
    for (size_t i = 0; i < n; i++) wrong += big[i] != in[n - 1 - i];
    CHECK(wrong == 0);
    free(in);
    free(big);

    OK(greet("someone", NULL, 0) == 15);
    OK(greet("Neo", out, sizeof out) == 11);
    OK(bhello_rn_read(out, sizeof out) == FAILED); /* the next buffered call dropped it */
}

static void failures_and_messages(void) {
    uint8_t out[64];
    OK(bhello_checked_div(-7, 2, out, sizeof out) == 4);
    CHECK(i32_le(out) == -3);
    OK(bhello_checked_div(9, 3, NULL, 0) == 4);
    OK(bhello_rn_read(out, sizeof out) == 4);
    CHECK(i32_le(out) == 3);

    const char *want = "DivByZero: DivByZero {}";
    size_t n = strlen(want);
    OK(bhello_checked_div(1, 0, out, sizeof out) == FAILED); /* a failure is not a trap */
    OK(bhello_rn_error(NULL, 0) == n);
    OK(bhello_rn_error(out, sizeof out) == n);
    CHECK(memcmp(out, want, n) == 0);
    OK(bhello_add(1, 2) == 3);
    OK(bhello_rn_error(out, sizeof out) == n); /* direct calls leave it alone */
    OK(bhello_rn_read(out, sizeof out) == FAILED);
    OK(bhello_checked_div(4, 2, out, sizeof out) == 4);
    OK(bhello_rn_error(out, sizeof out) == FAILED); /* the next buffered call dropped it */
}

/* How glue turns a failure into text. The size is checked before it is used as one. */
static void message_or_fallback(char *buf, size_t cap) {
    uint64_t n = bhello_rn_error(NULL, 0);
    if (n == FAILED || n >= cap) { snprintf(buf, cap, "unknown Blood error"); return; }
    bhello_rn_error((uint8_t *)buf, cap);
    buf[n] = 0;
}

static void missing_message(void) {
    char text[64];
    uint8_t out[16];
    OK(bhello_checked_div(1, 0, out, sizeof out) == FAILED);
    message_or_fallback(text, sizeof text);
    CHECK(strcmp(text, "DivByZero: DivByZero {}") == 0);
    OK(greet("Neo", out, sizeof out) == 11);
    OK(bhello_rn_error(NULL, 0) == FAILED); /* nothing stored, as when storing it failed */
    message_or_fallback(text, sizeof text);
    CHECK(strcmp(text, "unknown Blood error") == 0);
}

/* A trapped call returns zero, which is also a valid result: only the trap code tells. */
#define TRAPS(call) \
    do { \
        CHECK((call) == 0); \
        CHECK(bhello_rt_last_trap_code() != 0); \
        CHECK(bhello_rt_last_trap_msg() && *bhello_rt_last_trap_msg()); \
        printf("trap %d (%s): %s\n", bhello_rt_last_trap_code(), bhello_rt_last_trap_msg(), #call); \
        OK(bhello_add(1, 1) == 2); /* the next call works and clears the code */ \
    } while (0)

static void traps(void) {
    uint8_t out[16] = "abcdefgh";
    TRAPS(bhello_add(INT32_MAX, 1));
    TRAPS(bhello_checked_div(INT32_MIN, -1, out, sizeof out));
    OK(bhello_checked_div(1, 0, out, sizeof out) == FAILED); /* the stash works again after a trap */
    OK(bhello_rn_error(NULL, 0) == strlen("DivByZero: DivByZero {}"));
    TRAPS(bhello_fnv1a(NULL, 5));
    TRAPS(bhello_greet(NULL, 5, out, sizeof out));
    TRAPS(bhello_reverse(out, 8, out, sizeof out)); /* input overlaps output */
    OK(greet("Neo", out, sizeof out) == 11);
}

/* A two-thread barrier: macOS and old Android have no pthread_barrier_t. */
static pthread_mutex_t step_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t step_done = PTHREAD_COND_INITIALIZER;
static int step_waiting;
static unsigned step_count;

static void step(void) {
    pthread_mutex_lock(&step_lock);
    if (++step_waiting == 2) {
        step_waiting = 0;
        step_count++;
        pthread_cond_broadcast(&step_done);
    } else {
        for (unsigned now = step_count; now == step_count;) pthread_cond_wait(&step_done, &step_lock);
    }
    pthread_mutex_unlock(&step_lock);
}

static void *other_thread(void *arg) {
    (void)arg;
    uint8_t out[32];
    CHECK(bhello_rt_thread_enter() == 0);
    step(); /* the main thread has stashed */
    OK(bhello_rn_read(out, sizeof out) == FAILED);
    OK(bhello_rn_error(out, sizeof out) == FAILED);
    OK(greet("worker", NULL, 0) == 14);
    step(); /* both have; main reads its own */
    step();
    OK(bhello_rn_read(out, sizeof out) == 14);
    CHECK(memcmp(out, "Hello, worker!", 14) == 0);
    OK(greet("left behind", NULL, 0) == 19); /* freed when the thread exits */
    bhello_rt_thread_leave();
    return NULL;
}

static void threads(void) {
    uint8_t out[32];
    pthread_t t;
    if (pthread_create(&t, NULL, other_thread, NULL) != 0) abort();
    OK(greet("main", NULL, 0) == 12);
    step();
    step();
    OK(bhello_rn_read(out, sizeof out) == 12);
    CHECK(memcmp(out, "Hello, main!", 12) == 0);
    step();
    pthread_join(t, NULL);
}

int main(void) {
    CHECK(bhello_rt_thread_enter() == 0);
    scalars();
    results_that_fit();
    large_results();
    failures_and_messages();
    missing_message();
    traps();
    threads();
    bhello_rt_thread_leave();
    int failed = atomic_load(&failures);
    if (failed) printf("%d check(s) failed\n", failed);
    else puts("hello C ABI: all checks passed");
    return failed != 0;
}
