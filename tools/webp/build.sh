#!/bin/bash
# build.sh [folder for the sources]: makes src/boot/webp/webp.wasm, the decoder half of libwebp (BSD licence, Google) for WebAssembly with SIMD. Needs clang and wasm-ld 16 or later, nothing else.
# Its SSE2 code is used as it stands: Emscripten's emmintrin.h translates it. Checked against the reference decoder: every picture of the game comes out the same, byte for byte.
set -e; here=$(cd "$(dirname "$0")" && pwd); d=${1:-$(mktemp -d)}; mkdir -p "$d/inc"; cd "$d"
[ -d libwebp-1.5.0 ] || curl -fsSL https://codeload.github.com/webmproject/libwebp/tar.gz/refs/tags/v1.5.0 | tar xz
for h in emmintrin.h xmmintrin.h; do [ -f inc/$h ] || curl -fsSL -o inc/$h https://raw.githubusercontent.com/emscripten-core/emscripten/3.1.74/system/include/compat/$h; done
# there is no C library: these few lines are all the decoder wants to know of one
printf '#pragma once\n#include <stddef.h>\nvoid* malloc(size_t); void* calloc(size_t, size_t); void free(void*); int abs(int); void abort(void);\n' > inc/stdlib.h
printf '#pragma once\n#include <stddef.h>\nvoid* memcpy(void*, const void*, size_t); void* memmove(void*, const void*, size_t); void* memset(void*, int, size_t); int memcmp(const void*, const void*, size_t);\n' > inc/string.h
printf '#pragma once\n' > inc/stdio.h; printf '#pragma once\n#include <stdint.h>\n' > inc/inttypes.h; printf '#pragma once\n#define assert(x) ((void)0)\n' > inc/assert.h
printf '#pragma once\nfloat roundf(float); double round(double); float rintf(float); double rint(double);\n' > inc/math.h
cd libwebp-1.5.0; S=src/dsp; U=src/utils
clang --target=wasm32-unknown-unknown -Os -msimd128 -mbulk-memory -msign-ext -mnontrapping-fptoint -D__SSE__ -D__SSE2__ -DNDEBUG -DWEBP_REDUCE_CSP -DWEBP_DISABLE_STATS -nostdlib -nostdlibinc -isystem ../inc -I. -Isrc -ffunction-sections -fdata-sections -fno-math-errno \
  "$here/shim.c" "$here/api.c" src/dec/*.c $S/alpha_processing.c $S/alpha_processing_sse2.c $S/dec.c $S/dec_clip_tables.c $S/dec_sse2.c $S/filters.c $S/filters_sse2.c $S/lossless.c $S/lossless_sse2.c $S/rescaler.c $S/rescaler_sse2.c $S/upsampling.c $S/upsampling_sse2.c $S/yuv.c $S/yuv_sse2.c \
  $U/bit_reader_utils.c $U/color_cache_utils.c $U/filters_utils.c $U/huffman_utils.c $U/quant_levels_dec_utils.c $U/random_utils.c $U/rescaler_utils.c $U/thread_utils.c $U/utils.c \
  -Wl,--no-entry -Wl,--gc-sections -Wl,--strip-all -Wl,-z,stack-size=131072 -Wl,--export=__heap_base -o "$here/../../src/boot/webp/webp.wasm"
ls -l "$here/../../src/boot/webp/webp.wasm"
