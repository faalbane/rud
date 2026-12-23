/* The few functions of the C library that the decoder calls, for a WebAssembly module without one. Memory only grows; reset() forgets everything at once. */
#include <stddef.h>
#include <stdint.h>
extern unsigned char __heap_base;
static uintptr_t top = 0, last = 0;
void* malloc(size_t n) {
  if (!top) top = (uintptr_t)&__heap_base; uintptr_t p = (top + 31) & ~(uintptr_t)15, end = p + n; size_t have = (size_t)__builtin_wasm_memory_size(0) << 16;
  if (end < p || n > 0x3fffffff) return 0; if (end > have && __builtin_wasm_memory_grow(0, (end - have + 65535) >> 16) == (size_t)-1) return 0;
  *(size_t*)(p - 8) = n; top = end; last = p; return (void*)p;
}
void* memset(void* d, int c, size_t n) { return __builtin_memset(d, c, n); }
void* memcpy(void* d, const void* s, size_t n) { return __builtin_memcpy(d, s, n); }
void* memmove(void* d, const void* s, size_t n) { return __builtin_memmove(d, s, n); }
void* calloc(size_t a, size_t b) { void* p = malloc(a * b); if (p) memset(p, 0, a * b); return p; }
void free(void* p) { if (p && (uintptr_t)p == last) { top = last; last = 0; } }
void forget(void) { top = last = 0; }
int abs(int x) { return x < 0 ? -x : x; }
void abort(void) { __builtin_trap(); }
int memcmp(const void* a, const void* b, size_t n) { const unsigned char *x = a, *y = b; for (; n; n--, x++, y++) if (*x != *y) return *x - *y; return 0; }
