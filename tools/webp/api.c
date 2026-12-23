/*
 * WebP for a page that has little room: a picture is never there as a whole. The decoder of libwebp works in rows of 16 pixels; as soon as some are finished they are handed over (strip) and
 * overwritten by the next ones. The caller puts them where they belong at once, so nothing is made that somebody has to copy, and two megabytes do for a picture of any size.
 * GREY: one byte per pixel (the red of what the picture would be in colour). HALF: half the size, the mean of four pixels; the smoothing of block edges is left out then, nobody would see it.
 */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "src/dec/vp8_dec.h"
#include "src/dec/vp8i_dec.h"
#include "src/dec/webpi_dec.h"
#include "src/dsp/cpu.h"
#include "src/dsp/dsp.h"
#include "src/dsp/yuv.h"
#include "src/webp/decode.h"
static int cpu(CPUFeature f) {
#ifdef __SSE2__
  return f == kSSE2;
#else
  return 0;
#endif
}
VP8CPUInfo VP8GetCPUInfo = cpu;
extern void forget(void);
#define OUT(n) __attribute__((export_name(n)))
/** Rows y to y + n of the picture asked for lie at p, w * (GREY ? 1 : 4) bytes each. */
__attribute__((import_module("page"), import_name("strip"))) void strip(const uint8_t* p, int y, int n);
enum { GREY = 1, HALF = 2 };
static int W, H, alphaful, base; static uint8_t* rows; static uint8_t tone[256]; static VP8IoPutHook theirs;

/** Room for a file of n bytes; everything from the picture before is forgotten. */
OUT("room") uint8_t* room(size_t n) { forget(); return (uint8_t*)malloc(n); }
/** Size of what is handed over. */
OUT("width") int width(void) { return W; }
OUT("height") int height(void) { return H; }

static int grey(const VP8Io* io) { const int w = io->mb_w; for (int y = 0; y < io->mb_h; y++) { const uint8_t* a = io->y + y * io->y_stride; uint8_t* o = rows + y * w; for (int x = 0; x < w; x++) o[x] = tone[a[x]]; } strip(rows, io->mb_y, io->mb_h); return 1; }
static int greyHalf(const VP8Io* io) {
  const int w = io->mb_w >> 1, h = io->mb_h >> 1; for (int y = 0; y < h; y++) { const uint8_t *a = io->y + y * 2 * io->y_stride, *b = a + io->y_stride; uint8_t* o = rows + y * w; for (int x = 0; x < w; x++, a += 2, b += 2) o[x] = tone[(a[0] + a[1] + b[0] + b[1] + 2) >> 2]; }
  strip(rows, io->mb_y >> 1, h); return 1;
}
/** Colour lies at half size in the file anyway: one pixel of it per pixel wanted. */
static int colourHalf(const VP8Io* io) {
  const int w = io->mb_w >> 1, h = io->mb_h >> 1; for (int y = 0; y < h; y++) {
    const uint8_t *a = io->y + y * 2 * io->y_stride, *b = a + io->y_stride, *u = io->u + y * io->uv_stride, *v = io->v + y * io->uv_stride, *c = io->a ? io->a + y * 2 * io->width : 0, *d = c + io->width; uint8_t* o = rows + y * w * 4;
    for (int x = 0; x < w; x++, a += 2, b += 2, o += 4) { VP8YuvToRgb((a[0] + a[1] + b[0] + b[1] + 2) >> 2, u[x], v[x], o); o[3] = 255; } if (c) { o = rows + y * w * 4; for (int x = 0; x < w; x++, c += 2, d += 2, o += 4) o[3] = (c[0] + c[1] + d[0] + d[1] + 2) >> 2; }
  }
  strip(rows, io->mb_y >> 1, h); return 1;
}
/** Colour in full size by libwebp's own hand, which blends the colour between pixels and so stays one row behind: its rows are always written to the same place. */
static int colour(const VP8Io* io) {
  WebPDecParams* p = (WebPDecParams*)io->opaque; WebPRGBABuffer* b = &p->output->u.RGBA; const int from = p->last_y, stride = b->stride;
  b->rgba = rows - (ptrdiff_t)from * stride; if (!theirs(io)) return 0; strip(rows, from, p->last_y - from); return 1;
}

/** Pictures without loss refer to rows far above, so they have to be there as a whole. We have three, all small. */
static int lossless(const uint8_t* in, size_t n) {
  WebPDecoderConfig c; if (!WebPInitDecoderConfig(&c) || WebPGetFeatures(in, n, &c.input) != VP8_STATUS_OK) return 0; W = c.input.width; H = c.input.height; size_t size = (size_t)W * H * 4; uint8_t* px = (uint8_t*)malloc(size); if (!px) return 0;
  c.output.colorspace = MODE_RGBA; c.output.is_external_memory = 1; c.output.u.RGBA.rgba = px; c.output.u.RGBA.stride = W * 4; c.output.u.RGBA.size = size; if (WebPDecode(in, n, &c) != VP8_STATUS_OK) return 0; strip(px, 0, H); return 1;
}

/** Hands the picture over, row by row, with how = GREY, HALF, both or 0. The answer is 0 if it cannot: not a picture, no memory, half of an odd size, or anything but the plain way with one that was packed without loss. */
OUT("decode") int decode(const uint8_t* in, size_t n, int how) {
  if (n < 20 || memcmp(in, "RIFF", 4) || memcmp(in + 8, "WEBP", 4)) return 0; const uint8_t *px = 0, *al = 0; size_t pn = 0, an = 0;
  for (size_t i = 12; i + 8 <= n;) { const uint8_t* c = in + i; size_t s = c[4] | c[5] << 8 | c[6] << 16 | (size_t)c[7] << 24; if (s > n - i - 8) return 0; if (!memcmp(c, "VP8 ", 4)) { px = c + 8; pn = s; } else if (!memcmp(c, "ALPH", 4)) { al = c + 8; an = s; } i += 8 + s + (s & 1); }
  if (!px) return how ? 0 : lossless(in, n); VP8Io io; if (!VP8InitIo(&io)) return 0; io.data = px; io.data_size = pn; VP8Decoder* d = VP8New(); if (!d) return 0; if (al && !(how & GREY)) { d->alpha_data_ = al; d->alpha_data_size_ = an; }
  if (!VP8GetHeaders(d, &io)) return 0; const int half = !!(how & HALF), w = io.width, h = io.height; if (half && (w & 1 || h & 1)) return 0; W = w >> half; H = h >> half;
  for (int i = 0; i < 256; i++) tone[i] = VP8YUVToR(i, 128);
  rows = (uint8_t*)malloc((size_t)W * (how & GREY ? 1 : 4) * 40); if (!rows) return 0; static WebPDecBuffer out; static WebPDecParams p;
  if (how & GREY) io.put = half ? greyHalf : grey; else if (half) io.put = colourHalf; else { memset(&out, 0, sizeof out); memset(&p, 0, sizeof p); out.colorspace = MODE_RGBA; out.width = w; out.height = h; out.is_external_memory = 1; out.u.RGBA.stride = w * 4; out.u.RGBA.size = (size_t)w * h * 4; p.output = &out; WebPInitCustomIo(&p, &io); theirs = io.put; io.put = colour; }
  if (half) io.bypass_filtering = 1; return VP8Decode(d, &io);
}
