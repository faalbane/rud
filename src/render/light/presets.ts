/**
 * What the light is like, place by place. Radiance and irradiance are linear HDR; a sunlit white wall comes out near 1, which is where
 * the lens (post.ts) expects "bright". Directions: elevation above the horizon, azimuth clockwise from local -Z (map north), in degrees.
 */
export type LightName = 'gold' | 'crisp' | 'bay' | 'desert' | 'winter' | 'sunset' | 'blue' | 'dusk' | 'space' | 'moon';
type RGB = readonly [number, number, number];

export interface LightPreset {
  /** Where the sun stands. */
  el: number; az: number;
  /** Irradiance on a surface facing the sun. A white wall in it sends back 1/PI of this. */
  sun: RGB;
  /** Radiance of the clear sky: straight up, at the horizon away from the sun, at the horizon under the sun, and the glow around the sun itself. */
  zenith: RGB; horizon: RGB; under: RGB; glow: RGB;
  /** Average colour (albedo) of the sunlit ground: what comes back up from it lights the undersides. */
  ground: RGB;
  /** Haze per metre at sea level (0.0001 = clear, 0.0004 = hazy), and the height (m) at which it has thinned to a third. */
  haze: number; hazeTop: number;
  /** Lamps, headlights, windows, neon: 0 = off, 1 = all on. */
  night: number;
  /** Streets: 0 = dry, 1 = just rained. */
  wet: number;
  /** Lens: multiplier on top of the automatic exposure. */
  exposure: number;
  /** Cumulus: share of the sky they cover, 0..1. */
  clouds: number;
}

export const PRESETS: Record<LightName, LightPreset> = {
  /** Late golden afternoon. Los Angeles. */
  gold: { el: 27, az: 118, sun: [5.0, 3.95, 2.65], zenith: [0.105, 0.215, 0.47], horizon: [0.50, 0.60, 0.74], under: [1.02, 0.80, 0.54], glow: [1.0, 0.72, 0.40], ground: [0.24, 0.20, 0.16], haze: 0.00017, hazeTop: 620, night: 0.06, wet: 0, exposure: 1, clouds: 0.42 },
  /** Clean morning sun between tall buildings. New York. */
  crisp: { el: 36, az: 62, sun: [4.7, 4.25, 3.55], zenith: [0.085, 0.20, 0.50], horizon: [0.50, 0.65, 0.84], under: [0.86, 0.80, 0.70], glow: [0.9, 0.78, 0.58], ground: [0.22, 0.21, 0.20], haze: 0.00012, hazeTop: 700, night: 0.03, wet: 0, exposure: 1, clouds: 0.38 },
  /** High sun over a blue bay. San Diego. */
  bay: { el: 46, az: 140, sun: [4.7, 4.4, 3.85], zenith: [0.075, 0.19, 0.50], horizon: [0.48, 0.65, 0.86], under: [0.78, 0.78, 0.74], glow: [0.85, 0.78, 0.62], ground: [0.25, 0.23, 0.20], haze: 0.00010, hazeTop: 760, night: 0, wet: 0, exposure: 0.97, clouds: 0.34 },
  /** Hard light on a white dry lake. Nevada. */
  desert: { el: 50, az: 205, sun: [5.1, 4.65, 3.9], zenith: [0.06, 0.155, 0.45], horizon: [0.56, 0.66, 0.78], under: [0.84, 0.80, 0.70], glow: [0.9, 0.80, 0.62], ground: [0.42, 0.35, 0.27], haze: 0.00009, hazeTop: 900, night: 0, wet: 0, exposure: 0.9, clouds: 0.22 },
  /** Low winter sun over fields and a lake. CERN. */
  winter: { el: 20, az: 212, sun: [4.3, 3.6, 2.65], zenith: [0.12, 0.235, 0.46], horizon: [0.56, 0.66, 0.78], under: [0.98, 0.86, 0.66], glow: [1.0, 0.80, 0.50], ground: [0.20, 0.21, 0.15], haze: 0.00024, hazeTop: 420, night: 0.08, wet: 0.15, exposure: 1.04, clouds: 0.5 },
  /** The last hour of the day. Paris. */
  sunset: { el: 12, az: 262, sun: [4.9, 2.95, 1.45], zenith: [0.085, 0.145, 0.33], horizon: [0.40, 0.40, 0.55], under: [1.35, 0.72, 0.32], glow: [1.3, 0.66, 0.26], ground: [0.22, 0.19, 0.16], haze: 0.00022, hazeTop: 520, night: 0.35, wet: 0.1, exposure: 1.08, clouds: 0.46 },
  /** Just after sunset: blue sky, all lamps on. Tokyo. */
  blue: { el: 5, az: 250, sun: [1.9, 0.95, 0.50], zenith: [0.030, 0.070, 0.20], horizon: [0.14, 0.18, 0.36], under: [0.86, 0.42, 0.24], glow: [0.8, 0.36, 0.16], ground: [0.16, 0.15, 0.17], haze: 0.00022, hazeTop: 520, night: 1, wet: 0.8, exposure: 1.25, clouds: 0.4 },
  /** What versions 1 and 2 looked like. */
  dusk: { el: 8.6, az: 321.2, sun: [3.6, 2.02, 1.08], zenith: [0.010, 0.022, 0.070], horizon: [0.075, 0.068, 0.145], under: [0.95, 0.34, 0.12], glow: [1.0, 0.5, 0.2], ground: [0.10, 0.08, 0.08], haze: 0.00026, hazeTop: 520, night: 1, wet: 1, exposure: 1, clouds: 0.4 },
  /** Above it all: a hard sun, a black sky, and the blue light of the Earth from below. `ground` is what the Earth sends back. */
  space: { el: 30, az: 118, sun: [5.2, 5.0, 4.7], zenith: [0, 0, 0], horizon: [0, 0, 0], under: [0, 0, 0], glow: [0, 0, 0], ground: [0.16, 0.22, 0.34], haze: 0, hazeTop: 700, night: 0, wet: 0, exposure: 0.9, clouds: 0 },
  /** Grey dust under a black sky. */
  moon: { el: 14, az: 140, sun: [5.2, 5.0, 4.75], zenith: [0, 0, 0], horizon: [0, 0, 0], under: [0, 0, 0], glow: [0, 0, 0], ground: [0.12, 0.118, 0.112], haze: 0, hazeTop: 700, night: 0, wet: 0, exposure: 1, clouds: 0 },
};
