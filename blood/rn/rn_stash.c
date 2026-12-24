/* Per-thread stash behind `rn.Stash.PerThread` (stash.blood). C because Blood 0.0.22 has no
   global or thread-local state, and a result must outlive the export call that produced it.
   One slot per OS thread, malloc-backed, freed by the pthread key destructor on thread exit.
   No locks: a slot is only ever touched by its own thread. */
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

/* What a read answers when nothing is stored, also because storing it failed. Never a size. */
#define NOTHING UINT64_MAX

typedef struct { uint8_t *data; size_t len; } Entry; /* data == NULL: nothing stored */
typedef struct { Entry result, error; } Slot;

static pthread_once_t once = PTHREAD_ONCE_INIT;
static pthread_key_t key;
static int key_ok;

static void slot_free(void *p) {
    Slot *s = p;
    free(s->result.data);
    free(s->error.data);
    free(s);
}

static void key_make(void) { key_ok = pthread_key_create(&key, slot_free) == 0; }

static Slot *slot_get(int create) {
    pthread_once(&once, key_make);
    if (!key_ok) return NULL;
    Slot *s = pthread_getspecific(key);
    if (s || !create) return s;
    s = calloc(1, sizeof *s);
    if (s && pthread_setspecific(key, s) != 0) { free(s); s = NULL; }
    return s;
}

static void entry_clear(Entry *e) { free(e->data); e->data = NULL; e->len = 0; }

static uint32_t entry_set(Entry *e, const uint8_t *p, size_t n) {
    entry_clear(e);
    e->data = malloc(n ? n : 1);
    if (!e->data) return 0;
    if (n) memcpy(e->data, p, n);
    e->len = n;
    return 1;
}

/* Total size, copied only when it fits. */
static uint64_t entry_read(const Entry *e, uint8_t *out, size_t cap) {
    if (!e->data) return NOTHING;
    if (e->len && e->len <= cap) memcpy(out, e->data, e->len);
    return e->len;
}

void blood_rn_stash_reset(void) {
    Slot *s = slot_get(0);
    if (s) { entry_clear(&s->result); entry_clear(&s->error); }
}

uint32_t blood_rn_stash_put_result(const uint8_t *p, size_t n) {
    Slot *s = slot_get(1);
    return s ? entry_set(&s->result, p, n) : 0;
}

uint32_t blood_rn_stash_put_error(const uint8_t *p, size_t n) {
    Slot *s = slot_get(1);
    return s ? entry_set(&s->error, p, n) : 0;
}

/* A complete read hands the result over and frees it. */
uint64_t blood_rn_stash_read_result(uint8_t *out, size_t cap) {
    Slot *s = slot_get(0);
    if (!s) return NOTHING;
    uint64_t n = entry_read(&s->result, out, cap);
    if (n != NOTHING && n <= cap) entry_clear(&s->result);
    return n;
}

uint64_t blood_rn_stash_read_error(uint8_t *out, size_t cap) {
    Slot *s = slot_get(0);
    return s ? entry_read(&s->error, out, cap) : NOTHING;
}
