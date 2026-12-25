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

/* Packing by hand, as docs/interface-schema.md specifies it. */
typedef struct { uint8_t *p; size_t n, cap; } Pack;

static void put(Pack *w, const void *bytes, size_t n) {
    if (w->n + n > w->cap) {
        w->cap = (w->n + n) * 2;
        w->p = realloc(w->p, w->cap);
        if (!w->p) abort();
    }
    if (n) memcpy(w->p + w->n, bytes, n);
    w->n += n;
}
static void put_varint(Pack *w, uint64_t x) {
    uint8_t b;
    for (; x > 127; x >>= 7) { b = (uint8_t)(x | 128); put(w, &b, 1); }
    b = (uint8_t)x;
    put(w, &b, 1);
}
static void put_i32(Pack *w, int32_t x) { put_varint(w, x < 0 ? ~((uint64_t)(int64_t)x << 1) : (uint64_t)x << 1); }
static void put_str(Pack *w, const char *s) { put_varint(w, strlen(s)); put(w, s, strlen(s)); }
static void put_f64(Pack *w, double x) {
    uint64_t bits;
    memcpy(&bits, &x, 8);
    for (int i = 0; i < 8; i++) { uint8_t b = (uint8_t)(bits >> (8 * i)); put(w, &b, 1); }
}
static Pack point(double x, double y, const char *label) {
    Pack w = {0};
    put_f64(&w, x); put_f64(&w, y); put_str(&w, label);
    return w;
}
static uint64_t get_varint(const uint8_t **p) {
    uint64_t x = 0;
    for (int shift = 0;; shift += 7) {
        uint8_t b = *(*p)++;
        x |= (uint64_t)(b & 127) << shift;
        if (b < 128) return x;
    }
}
static int32_t get_i32(const uint8_t **p) { uint64_t z = get_varint(p); return (int32_t)((z >> 1) ^ (0 - (z & 1))); }
static int64_t i64_le(const uint8_t *p) {
    uint64_t x = 0;
    for (int i = 0; i < 8; i++) x |= (uint64_t)p[i] << (8 * i);
    int64_t out;
    memcpy(&out, &x, 8);
    return out;
}

static int message_is(const char *want) {
    uint8_t out[128];
    uint64_t n = bhello_rn_error(out, sizeof out);
    int same = n == strlen(want) && memcmp(out, want, n) == 0;
    if (!same) fprintf(stderr, "message \"%.*s\", wanted \"%s\"\n", n <= sizeof out ? (int)n : 0, (const char *)out, want);
    return same;
}

#define BYTES(...) (const uint8_t[]){__VA_ARGS__}, sizeof((const uint8_t[]){__VA_ARGS__})
/* `call` must answer `size` bytes and write exactly these. */
#define GIVES(call, ...) \
    do { \
        const uint8_t want[] = {__VA_ARGS__}; \
        memset(out, 0xAA, sizeof out); \
        OK((call) == sizeof want); \
        CHECK(memcmp(out, want, sizeof want) == 0); \
        CHECK(out[sizeof want] == 0xAA); \
    } while (0)

static void structs(void) {
    uint8_t out[64];
    /* {x: 1.0, y: -2.5, label: "hi"} and {x: 3.0, y: 2.5, label: ""}, byte for byte */
    const uint8_t a[] = {0, 0, 0, 0, 0, 0, 0xF0, 0x3F, 0, 0, 0, 0, 0, 0, 4, 0xC0, 2, 'h', 'i'};
    const uint8_t b[] = {0, 0, 0, 0, 0, 0, 8, 0x40, 0, 0, 0, 0, 0, 0, 4, 0x40, 0};
    GIVES(bhello_midpoint(a, sizeof a, b, sizeof b, out, sizeof out),
          0, 0, 0, 0, 0, 0, 0, 0x40, 0, 0, 0, 0, 0, 0, 0, 0, 3, 'h', 'i', '-');

    Pack made = point(1.0, -2.5, "hi");
    CHECK(made.n == sizeof a && memcmp(made.p, a, sizeof a) == 0);
    free(made.p);

    /* A label longer than 127 bytes has a two-byte length, and the result goes through the stash. */
    char label[301];
    memset(label, 'q', 300);
    label[300] = 0;
    Pack w = point(0, 0, label);
    CHECK(w.n == 16 + 2 + 300);
    uint8_t big[16 + 2 + 601];
    OK(bhello_midpoint(w.p, w.n, w.p, w.n, out, sizeof out) == sizeof big);
    OK(bhello_rn_read(big, sizeof big) == sizeof big);
    CHECK(big[16] == 0xD9 && big[17] == 0x04 && big[18] == 'q' && big[18 + 300] == '-' && big[sizeof big - 1] == 'q');

    /* Every truncation fails cleanly; so does one byte too many. */
    for (size_t n = 0; n < sizeof a; n++) {
        OK(bhello_midpoint(a, n, b, sizeof b, out, sizeof out) == FAILED);
        char want[96];
        uint64_t len = bhello_rn_error((uint8_t *)want, sizeof want - 1);
        CHECK(len < sizeof want && strncmp(want, "BadArgument: parameter `a` is malformed at byte ", 48) == 0);
    }
    uint8_t longer[sizeof b + 1] = {0};
    memcpy(longer, b, sizeof b);
    OK(bhello_midpoint(a, sizeof a, longer, sizeof longer, out, sizeof out) == FAILED);
    CHECK(message_is("BadArgument: parameter `b` is malformed at byte 17 of 18"));
    free(w.p);
}

static void lists(void) {
    uint8_t out[64];
    OK(bhello_sum_all(BYTES(0), out, sizeof out) == 8); /* [] */
    CHECK(i64_le(out) == 0);
    OK(bhello_sum_all(BYTES(3, 2, 1, 0xD8, 4), out, sizeof out) == 8); /* [1, -1, 300] */
    CHECK(i64_le(out) == 300);
    /* i32.MIN three times: below what an i32 holds */
    OK(bhello_sum_all(BYTES(3, 255, 255, 255, 255, 15, 255, 255, 255, 255, 15, 255, 255, 255, 255, 15), out, sizeof out) == 8);
    CHECK(i64_le(out) == -6442450944);
    GIVES(bhello_evens(BYTES(0), out, sizeof out), 0);
    GIVES(bhello_evens(BYTES(1, 2), out, sizeof out), 0);
    GIVES(bhello_evens(BYTES(5, 2, 4, 7, 0, 0xD8, 4), out, sizeof out), 4, 4, 7, 0, 0xD8, 4); /* [1, 2, -4, 0, 300] */
}

static void large_lists(void) {
    enum { N = 1000000 };
    uint8_t out[16];
    Pack w = {0};
    int64_t sum = 0;
    put_varint(&w, N);
    for (int32_t i = 0; i < N; i++) {
        int32_t x = (i % 2 ? 1 : -1) * i * 2000;
        put_i32(&w, x);
        sum += x;
    }
    OK(bhello_sum_all(w.p, w.n, out, sizeof out) == 8);
    CHECK(i64_le(out) == sum);
    OK(bhello_evens(w.p, w.n, out, sizeof out) == w.n); /* all are even: same bytes back, stashed */
    uint8_t *back = malloc(w.n);
    if (!back) abort();
    OK(bhello_rn_read(back, w.n) == w.n);
    CHECK(memcmp(back, w.p, w.n) == 0);
    const uint8_t *at = back;
    CHECK(get_varint(&at) == N);
    CHECK(get_i32(&at) == 0 && get_i32(&at) == 2000 && get_i32(&at) == -4000);
    free(back);
    free(w.p);
}

static void options_and_enums(void) {
    uint8_t out[64];
    Pack names = {0};
    put_varint(&names, 4);
    put_str(&names, "Ada"); put_str(&names, ""); put_str(&names, "Zo\xC3\xAB"); put_str(&names, "Zoltan");
    GIVES(bhello_find_name(names.p, names.n, U8("Zo"), 2, out, sizeof out), 1, 4, 'Z', 'o', 0xC3, 0xAB);
    GIVES(bhello_find_name(names.p, names.n, U8("x"), 1, out, sizeof out), 0); /* None */
    GIVES(bhello_find_name(BYTES(0), NULL, 0, out, sizeof out), 0); /* no names at all */
    GIVES(bhello_find_name(BYTES(1, 0), NULL, 0, out, sizeof out), 1, 0); /* Some("") is not None */
    /* `prefix` is a plain str, so it stays lossy; text inside a packed value must be UTF-8. */
    GIVES(bhello_find_name(names.p, names.n, U8("\xFF"), 1, out, sizeof out), 0);
    OK(bhello_find_name(BYTES(1, 1, 0xFF), NULL, 0, out, sizeof out) == FAILED);
    CHECK(message_is("BadArgument: parameter `names` is malformed at byte 2 of 3"));
    free(names.p);

    GIVES(bhello_next_color(BYTES(0), out, sizeof out), 1);
    GIVES(bhello_next_color(BYTES(1), out, sizeof out), 2);
    GIVES(bhello_next_color(BYTES(2), out, sizeof out), 0);
}

static void bad_bytes(void) {
    uint8_t out[16];
#define BAD(message, ...) \
    do { \
        memset(out, 0xAA, sizeof out); \
        OK(bhello_sum_all(BYTES(__VA_ARGS__), out, sizeof out) == FAILED); \
        CHECK(message_is("BadArgument: parameter `xs` is malformed at byte " message)); \
        CHECK(out[0] == 0xAA); \
        CHECK(bhello_rn_read(out, sizeof out) == FAILED); \
    } while (0)
    OK(bhello_sum_all(NULL, 0, out, sizeof out) == FAILED); /* no bytes is not an empty list */
    CHECK(message_is("BadArgument: parameter `xs` is malformed at byte 0 of 0"));
    BAD("2 of 2", 3, 2);                               /* two items short */
    BAD("2 of 3", 1, 2, 9);                            /* a byte too many */
    BAD("1 of 1", 255);                                /* a cut-off count */
    OK(bhello_sum_all(BYTES(255, 255, 255, 255, 255, 255, 255, 255, 255, 1), out, sizeof out) == FAILED); /* 2^64-1 items */
    OK(bhello_sum_all(BYTES(1, 0x80, 0), out, sizeof out) == FAILED); /* 0 in two bytes */
    OK(bhello_sum_all(BYTES(1, 0x80, 0x80, 0x80, 0x80, 16), out, sizeof out) == FAILED); /* 2^31 is no i32 */
    OK(bhello_next_color(BYTES(3), out, sizeof out) == FAILED); /* no such variant */
    OK(bhello_rn_error(NULL, 0) != FAILED);
    OK(bhello_next_color(NULL, 0, out, sizeof out) == FAILED);
    CHECK(message_is("BadArgument: parameter `c` is malformed at byte 0 of 0"));
    OK(bhello_next_color(BYTES(0), out, sizeof out) == 1);
    OK(bhello_rn_error(out, sizeof out) == FAILED); /* the next buffered call dropped it */

    /* Random bytes give a result or a message, never a trap. */
    uint32_t seed = 1;
    for (int round = 0; round < 20000; round++) {
        uint8_t noise[24];
        for (size_t i = 0; i < sizeof noise; i++) {
            seed = seed * 1664525u + 1013904223u;
            noise[i] = (uint8_t)(seed >> 24) & (round % 2 ? 0xFF : 0x07);
        }
        size_t n = seed >> 8 & 15;
        uint64_t got[] = {
            bhello_sum_all(noise, n, out, sizeof out), (uint64_t)bhello_rt_last_trap_code(),
            bhello_find_name(noise, n, NULL, 0, out, sizeof out), (uint64_t)bhello_rt_last_trap_code(),
            bhello_midpoint(noise, sizeof noise, noise, n, out, sizeof out), (uint64_t)bhello_rt_last_trap_code(),
        };
        CHECK(got[1] == 0 && got[3] == 0 && got[5] == 0);
        CHECK((got[0] == 8 || got[0] == FAILED) && got[2] != 0 && got[4] != 0);
    }
}

static void big_ints(void) {
    uint8_t out[16];
    GIVES(bhello_big_mul(-2, 3, out, sizeof out), 0xFA, 255, 255, 255, 255, 255, 255, 255);
    const int64_t cases[][3] = {
        {INT64_MAX, 1, INT64_MAX}, {INT64_MIN, 1, INT64_MIN}, {INT64_MAX, -1, -INT64_MAX}, {0, INT64_MIN, 0},
        {INT64_C(4294967296), INT64_C(-2147483648), INT64_MIN}, {INT64_C(3037000499), INT64_C(3037000499), INT64_C(9223372030926249001)},
    };
    for (size_t i = 0; i < sizeof cases / sizeof *cases; i++) {
        OK(bhello_big_mul(cases[i][0], cases[i][1], out, sizeof out) == 8);
        CHECK(i64_le(out) == cases[i][2]);
    }
    const int64_t over[][2] = {
        {INT64_MIN, -1}, {-1, INT64_MIN}, {INT64_MAX, 2}, {INT64_MAX, INT64_MAX}, {INT64_C(3037000500), INT64_C(3037000500)},
    };
    for (size_t i = 0; i < sizeof over / sizeof *over; i++) {
        OK(bhello_big_mul(over[i][0], over[i][1], out, sizeof out) == FAILED);
        CHECK(message_is("Overflow: Overflow {}"));
    }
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
    structs();
    lists();
    large_lists();
    options_and_enums();
    bad_bytes();
    big_ints();
    traps();
    threads();
    bhello_rt_thread_leave();
    int failed = atomic_load(&failures);
    if (failed) printf("%d check(s) failed\n", failed);
    else puts("hello C ABI: all checks passed");
    return failed != 0;
}
