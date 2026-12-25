// The same host for all three languages.
// Usage: driver oob <index> | driver overflow <a> <b>
#include "bugs.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef BLOOD
int32_t bug_rt_last_trap_code(void);
const char *bug_rt_last_trap_msg(void);
static void trap(void) {
  int32_t code = bug_rt_last_trap_code();
  if (code) printf("  trap %d: %s\n", code, bug_rt_last_trap_msg());
  else printf("  no trap\n");
}
#else
static void trap(void) {}
#endif

int main(int argc, char **argv) {
  setvbuf(stdout, NULL, _IONBF, 0);
  uint8_t *data = malloc(4);
  memcpy(data, "\x0a\x0b\x0c\x0d", 4);
  // glibc puts the next small allocation 32 bytes after the first, so index 32 is somebody else's data.
  uint8_t *other = malloc(4);
  memset(other, 99, 4);

  if (argc == 3 && !strcmp(argv[1], "oob")) {
    uint32_t i = (uint32_t)strtoul(argv[2], NULL, 10);
    printf("byte_at([10, 11, 12, 13], %u) = %u\n", i, bug_byte_at(data, 4, i));
  } else if (argc == 4 && !strcmp(argv[1], "overflow")) {
    int32_t a = atoi(argv[2]), b = atoi(argv[3]);
    printf("add(%d, %d) = %d\n", a, b, bug_add(a, b));
  } else {
    return 2;
  }
  trap();

  printf("still running: byte_at(data, 3) = %u, add(40, 2) = %d\n", bug_byte_at(data, 4, 3), bug_add(40, 2));
  trap();
  free(other);
  free(data);
}
