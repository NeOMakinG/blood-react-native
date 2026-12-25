/* Many traps in a row against the real hello library, through its C ABI. */
#include "bhello.h"
#include "common.h"
#include <pthread.h>

#define NONE UINT64_MAX /* bhello_rn_read: nothing is stored */
enum { THREADS = 8, BIG = 1 << 20 };

static uint8_t big_name[BIG], big_out[BIG + 16];

/* Every healthy call must give the right answer and report no trap. */
static void healthy(void) {
    uint8_t out[16];
    CHECK(bhello_add(40, 2) == 42 && bhello_rt_last_trap_code() == 0);
    CHECK(bhello_fnv1a((const uint8_t *)"a", 1) == 3826002220u && bhello_rt_last_trap_code() == 0);
    CHECK(bhello_greet((const uint8_t *)"Neo", 3, out, sizeof out) == 11 && bhello_rt_last_trap_code() == 0);
    CHECK(memcmp(out, "Hello, Neo!", 11) == 0);
    CHECK(bhello_checked_div(1, 0, out, sizeof out) == NONE && bhello_rt_last_trap_code() == 0); /* an error, no trap */
}

static void trap_overflow(void) { CHECK(bhello_add(INT32_MAX, 1) == 0 && bhello_rt_last_trap_code() != 0); }

static void trap_argument(void) {
    uint8_t out[16];
    CHECK(bhello_greet(NULL, 5, out, sizeof out) == 0 && bhello_rt_last_trap_code() != 0);
}

/* A 1 MiB result waits in the stash when the next call on this thread traps. */
static void trap_with_stash(void) {
    CHECK(bhello_greet(big_name, BIG, NULL, 0) == BIG + 8 && bhello_rt_last_trap_code() == 0);
    trap_overflow();
}

static void measure(const char *name, void (*trap)(void), long count) {
    trap();
    healthy();
    long before = rss_kib();
    double start = now_ns();
    for (long i = 0; i < count; i++) trap();
    double ns = (now_ns() - start) / (double)count;
    long after = rss_kib();
    healthy();
    printf("| %s | %ld | %ld | %ld | %+ld | %.0f |\n", name, count, before, after, after - before, ns);
}

static long per_thread;

static void *worker(void *arg) {
    (void)arg;
    bhello_rt_thread_enter();
    for (long i = 0; i < per_thread; i++) {
        if (i % 2) trap_overflow(); else trap_argument();
        if (i % 1000 == 0) healthy();
    }
    healthy();
    bhello_rt_thread_leave();
    return NULL;
}

static void eight_threads(long count) {
    pthread_t t[THREADS];
    per_thread = count / THREADS;
    long before = rss_kib();
    double start = now_ns();
    for (int i = 0; i < THREADS; i++) CHECK(pthread_create(&t[i], NULL, worker, NULL) == 0);
    for (int i = 0; i < THREADS; i++) CHECK(pthread_join(t[i], NULL) == 0);
    double ns = (now_ns() - start) / (double)count;
    long after = rss_kib();
    healthy();
    printf("| 8 threads, both kinds, healthy calls between | %ld | %ld | %ld | %+ld | %.0f |\n", count, before, after,
           after - before, ns);
}

int main(void) {
    memset(big_name, 'x', BIG);
    bhello_rt_thread_enter();
    puts("| trap | count | RSS before (KiB) | RSS after (KiB) | growth (KiB) | ns per trap |");
    puts("|---|---|---|---|---|---|");
    measure("`add(INT32_MAX, 1)`", trap_overflow, 10000);
    measure("`add(INT32_MAX, 1)`", trap_overflow, 1000000);
    measure("`greet(NULL, 5)`, refused at entry", trap_argument, 10000);
    measure("`greet(NULL, 5)`, refused at entry", trap_argument, 1000000);
    eight_threads(10000);
    eight_threads(1000000);
    measure("1 MiB result in the stash, then `add` traps", trap_with_stash, 10000);

    /* What a trap does to a waiting result. */
    puts("");
    trap_with_stash();
    printf("stash after a trap in `add`: %s\n", bhello_rn_read(NULL, 0) == BIG + 8 ? "the old result is still there" : "empty");
    trap_argument();
    uint64_t n = bhello_rn_read(big_out, sizeof big_out);
    printf("stash after a trap at the entry of `greet`: %s\n", n == NONE ? "empty" : "the old result is still there");
    if (n != NONE) CHECK(n == BIG + 8 && memcmp(big_out, "Hello, xxx", 10) == 0);
    CHECK(bhello_rn_read(NULL, 0) == NONE);
    healthy();
    bhello_rt_thread_leave();
    puts("all calls after the traps gave correct results");
}
