/* What a trap leaves behind: heap values, defer, state and locks. The Blood side is state/main.blood. */
#include "common.h"
#include "ts.h"
#include <pthread.h>
#include <stdbool.h>
#include <unistd.h>

static const char *outcome(void) {
    static _Thread_local char text[1200];
    int32_t code = ts_rt_last_trap_code();
    if (code == 0) return "no trap";
    snprintf(text, sizeof text, "trap %d: %s", code, ts_rt_last_trap_msg());
    return text;
}

static void leak(uint64_t size, bool crash, long count) {
    for (int i = 0; i < 100; i++) ts_live_vec(size, false);
    long before = rss_kib();
    for (long i = 0; i < count; i++) {
        uint64_t got = ts_live_vec(size, crash);
        CHECK(crash ? got == 0 && ts_rt_last_trap_code() != 0 : got == size && ts_rt_last_trap_code() == 0);
    }
    long growth = rss_kib() - before;
    printf("| %s | %lu B | %ld | %+ld | %.0f |\n", crash ? "trap" : "return", (unsigned long)size, count, growth,
           (double)growth * 1024 / (double)count);
}

static void *leak_and_exit(void *arg) {
    (void)arg;
    ts_rt_thread_enter();
    for (int i = 0; i < 10000; i++) ts_live_vec(1024, true);
    ts_rt_thread_leave();
    return NULL;
}

static void defers(bool crash) {
    uint8_t log[2] = {0, 0};
    ts_defer(log, sizeof log, crash);
    printf("%s: body ran = %d, defer ran = %d\n", crash ? "trap" : "return", log[0], log[1]);
}

static uint64_t lock;
static void *holder(void *arg) { /* takes the lock, then traps while holding it */
    (void)arg;
    ts_lock_bump(lock, 200000, true);
    printf("holder: %s\n", outcome());
    ts_rt_thread_leave();
    return NULL;
}
static void *waiter(void *arg) {
    (void)arg;
    usleep(50000);
    double start = now_ns();
    int64_t seen = ts_lock_bump(lock, 0, false);
    bool waited = now_ns() - start > 50e6;
    printf("waiter: %s, returned %ld, %s\n", waited ? "blocked, then woke" : "did not block", (long)seen, outcome());
    ts_rt_thread_leave();
    return NULL;
}

int main(void) {
    setvbuf(stdout, NULL, _IOLBF, 0);
    ts_rt_thread_enter();

    puts("### Live heap values\n\n| how the call ends | live `Vec<u8>` | calls | RSS growth (KiB) | bytes per call |\n|---|---|---|---|---|");
    leak(1024, false, 100000);
    leak(1024, true, 10000);
    leak(1024, true, 100000);
    leak(65536, false, 1000);
    leak(65536, true, 1000);

    long before = rss_kib();
    for (int i = 0; i < 10; i++) {
        pthread_t t;
        CHECK(pthread_create(&t, NULL, leak_and_exit, NULL) == 0 && pthread_join(t, NULL) == 0);
    }
    printf("\n10 threads, one after the other, 10000 traps with 1024 B each, then exit: %+ld KiB\n", rss_kib() - before);

    puts("\n### defer\n");
    defers(false);
    defers(true);

    puts("\n### State. `a * 1000 + b`; every operation should keep a == b\n");
    printf("layer state, per call: before %ld", (long)ts_percall_bump(false));
    ts_percall_bump(true);
    printf(", after a trap %ld\n", (long)ts_percall_bump(false));
    before = rss_kib();
    for (int i = 0; i < 100000; i++) ts_percall_bump(true);
    printf("layer state, per call: 100000 traps leak %+ld KiB\n", rss_kib() - before);

    int64_t pair[2] = {0, 0};
    ts_host_bump(pair, 2, false);
    ts_host_bump(pair, 2, true);
    printf("host memory: after one good call and one trap a = %ld, b = %ld\n", (long)pair[0], (long)pair[1]);

    uint64_t box = ts_box_new();
    CHECK(ts_box_bump(box, false));
    printf("std.hot box: before %ld", (long)ts_box_look(box));
    ts_box_bump(box, true);
    printf(", after a trap %ld (-1: not available), next bump %s\n", (long)ts_box_look(box),
           ts_box_bump(box, false) ? "works" : "is refused");
    printf("std.hot box: refill on the same thread %s", ts_box_refill(box) ? "works" : "is refused");
    printf(", next bump %s, state %ld\n", ts_box_bump(box, false) ? "works" : "is refused", (long)ts_box_look(box));

    puts("\n### A mutex held by the call that traps\n");
    lock = ts_lock_new();
    CHECK(lock != 0);
    printf("before: %ld\n", (long)ts_lock_bump(lock, 0, false));
    pthread_t h, w;
    CHECK(pthread_create(&h, NULL, holder, NULL) == 0 && pthread_create(&w, NULL, waiter, NULL) == 0);
    CHECK(pthread_join(h, NULL) == 0 && pthread_join(w, NULL) == 0);
    ts_lock_bump(lock, 0, false);
    printf("a later call: %s\n", outcome());
    lock = ts_lock_new();
    printf("a new lock: %ld, %s\n", (long)ts_lock_bump(lock, 0, false), outcome());
    ts_rt_thread_leave();
}
