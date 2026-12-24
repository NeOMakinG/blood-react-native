/* Two Blood modules, each with its own runtime and `rn` stash, in one program. */
#include <pthread.h>
#include <stdio.h>
#include <string.h>
#include "aa.h"
#include "bb.h"

static int failures;
#define CHECK(cond) \
    do { if (!(cond)) { failures++; fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); } } while (0)
#define FAILED UINT64_MAX
#define U8(s) ((const uint8_t *)(s))

static void both_work(void) {
    uint8_t out[32];
    CHECK(aa_add(40, 2) == 42);
    CHECK(bb_double(21) == 42);
    CHECK(aa_greet(U8("Neo"), 3, out, sizeof out) == 13);
    CHECK(memcmp(out, "aa greets Neo", 13) == 0);
    CHECK(bb_stars(3, out, sizeof out) == 3);
    CHECK(memcmp(out, "***", 3) == 0);
    CHECK(aa_rt_last_trap_code() == 0 && bb_rt_last_trap_code() == 0);
}

static void stashes_are_separate(void) {
    uint8_t out[64];
    CHECK(aa_greet(U8("Neo"), 3, NULL, 0) == 13);
    CHECK(bb_rn_read(out, sizeof out) == FAILED); /* aa's result is not bb's */
    CHECK(bb_stars(5, NULL, 0) == 5);             /* and bb's next call does not drop it */
    CHECK(aa_rn_read(out, sizeof out) == 13);
    CHECK(memcmp(out, "aa greets Neo", 13) == 0);
    CHECK(bb_rn_read(out, sizeof out) == 5);
    CHECK(memcmp(out, "*****", 5) == 0);

    CHECK(aa_greet(NULL, 0, out, sizeof out) == FAILED);
    CHECK(bb_rn_error(out, sizeof out) == FAILED);
    CHECK(bb_stars(-4, out, sizeof out) == FAILED);
    const char *aa = "Empty: Empty {}", *bb = "Negative: Negative { value: -4 }";
    CHECK(aa_rn_error(out, sizeof out) == strlen(aa));
    CHECK(memcmp(out, aa, strlen(aa)) == 0);
    CHECK(bb_rn_error(out, sizeof out) == strlen(bb));
    CHECK(memcmp(out, bb, strlen(bb)) == 0);
}

static void trap_records_are_separate(void) {
    CHECK(aa_add(INT32_MAX, 1) == 0);
    CHECK(aa_rt_last_trap_code() != 0);
    CHECK(bb_rt_last_trap_code() == 0);
    CHECK(bb_double(2) == 4); /* a good bb call does not clear aa's record */
    CHECK(aa_rt_last_trap_code() != 0);
    printf("aa trap %d: %s\n", aa_rt_last_trap_code(), aa_rt_last_trap_msg());

    CHECK(bb_double(INT32_MAX) == 0);
    CHECK(aa_add(1, 1) == 2); /* clears aa's record only */
    CHECK(aa_rt_last_trap_code() == 0);
    CHECK(bb_rt_last_trap_code() != 0);
    printf("bb trap %d: %s\n", bb_rt_last_trap_code(), bb_rt_last_trap_msg());
    CHECK(bb_double(1) == 2);
    CHECK(bb_rt_last_trap_code() == 0);
}

/* A thread registers with each runtime it calls. */
static void *all(void *arg) {
    (void)arg;
    CHECK(aa_rt_thread_enter() == 0);
    CHECK(bb_rt_thread_enter() == 0);
    both_work();
    stashes_are_separate();
    trap_records_are_separate();
    bb_rt_thread_leave();
    aa_rt_thread_leave();
    return NULL;
}

int main(void) {
    all(NULL);
    pthread_t t; /* joined before anything else runs, so `failures` is never shared */
    if (pthread_create(&t, NULL, all, NULL) != 0) return 1;
    pthread_join(t, NULL);
    printf(failures ? "%d check(s) failed\n" : "two Blood libraries: all checks passed\n", failures);
    return failures != 0;
}
