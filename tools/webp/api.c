#include <stdint.h>
#include <stdlib.h>
#include "src/webp/decode.h"
#include "src/dsp/cpu.h"
static int cpu(CPUFeature f) {
#ifdef __SSE2__
  return f == kSSE2;
#else
  return 0;
#endif
}
VP8CPUInfo VP8GetCPUInfo = cpu;
extern void forget(void);
static int W, H;
#define OUT(n) __attribute__((export_name(n)))
/** Room for a file of n bytes; everything from the picture before is forgotten. */
OUT("room") uint8_t* room(size_t n) { forget(); return (uint8_t*)malloc(n); }
OUT("width") int width(void) { return W; }
OUT("height") int height(void) { return H; }
/** Red, green, blue, alpha (not multiplied in), from the top down or, with flip, from the bottom up. 0 = not a WebP picture, or no memory. */
OUT("decode") uint8_t* decode(const uint8_t* in, size_t n, int flip) {
  WebPDecoderConfig c; if (!WebPInitDecoderConfig(&c) || WebPGetFeatures(in, n, &c.input) != VP8_STATUS_OK) return 0; W = c.input.width; H = c.input.height;
  size_t size = (size_t)W * H * 4; uint8_t* px = (uint8_t*)malloc(size); if (!px) return 0;
  c.output.colorspace = MODE_RGBA; c.output.is_external_memory = 1; c.output.u.RGBA.rgba = flip ? px + (size_t)(H - 1) * W * 4 : px; c.output.u.RGBA.stride = flip ? -W * 4 : W * 4; c.output.u.RGBA.size = size;
  return WebPDecode(in, n, &c) == VP8_STATUS_OK ? px : 0;
}
