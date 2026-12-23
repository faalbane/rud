/**
 * What the light is like, place by place. Radiance and irradiance are linear HDR; a sunlit white wall comes out between 1.5 and 2, a
 * blue sky at 0.3, the shade of a street at 0.05; the lens (post.ts) makes a photograph of that. Directions: elevation above the horizon, azimuth clockwise from local -Z (map north), in degrees.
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
  /** Lamps, headlights, windows, neon: 0 = off (by day a lamp is a grey thing), 1 = all on, 2 = and the sky so dark that they rule the picture. Only ever multiply with it. */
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
  gold: { el: 23, az: 207, sun: [8.6, 5.9, 3.0], zenith: [0.055, 0.175, 0.5], horizon: [0.56, 0.8, 1.08], under: [1.25, 0.98, 0.70], glow: [1.0, 0.78, 0.5], ground: [0.24, 0.20, 0.16], haze: 0.00007, hazeTop: 620, night: 0, wet: 0, exposure: 1, clouds: 0.42 },
  /** Clean morning sun between tall buildings. New York. */
  crisp: { el: 29, az: 150, sun: [7.6, 6.2, 4.4], zenith: [0.055, 0.185, 0.52], horizon: [0.54, 0.8, 1.12], under: [1.05, 0.98, 0.86], glow: [0.9, 0.78, 0.58], ground: [0.22, 0.21, 0.20], haze: 0.00007, hazeTop: 700, night: 0, wet: 0, exposure: 1, clouds: 0.38 },
  /** High sun over a blue bay. San Diego. */
  bay: { el: 43, az: 158, sun: [6.9, 6.2, 5.1], zenith: [0.05, 0.18, 0.52], horizon: [0.5, 0.8, 1.16], under: [0.95, 0.95, 0.92], glow: [0.85, 0.78, 0.62], ground: [0.25, 0.23, 0.20], haze: 0.00007, hazeTop: 760, night: 0, wet: 0, exposure: 1, clouds: 0.34 },
  /** Hard light on a white dry lake. Nevada. */
  desert: { el: 24, az: 165, sun: [8.6, 6.4, 4.0], zenith: [0.042, 0.155, 0.46], horizon: [0.66, 0.84, 1.02], under: [1.05, 1, 0.88], glow: [0.9, 0.80, 0.62], ground: [0.42, 0.33, 0.24], haze: 0.00006, hazeTop: 900, night: 0, wet: 0, exposure: 0.9, clouds: 0.22 },
  /** Low winter sun over fields and a lake. CERN. */
  winter: { el: 17, az: 138, sun: [7.2, 5.3, 3.2], zenith: [0.075, 0.185, 0.47], horizon: [0.66, 0.83, 1.04], under: [1.25, 1.08, 0.82], glow: [1.0, 0.80, 0.50], ground: [0.20, 0.21, 0.15], haze: 0.0001, hazeTop: 420, night: 0, wet: 0.15, exposure: 1, clouds: 0.5 },
  /** The last hour of the day. Paris. */
  sunset: { el: 12, az: 146, sun: [7.6, 3.9, 1.5], zenith: [0.062, 0.14, 0.34], horizon: [0.44, 0.53, 0.7], under: [1.7, 0.92, 0.4], glow: [1.3, 0.66, 0.26], ground: [0.22, 0.19, 0.16], haze: 0.00008, hazeTop: 520, night: 0.35, wet: 0.1, exposure: 1, clouds: 0.46 },
  /** Just after sunset: blue sky, all lamps on. Tokyo. */
  blue: { el: 3.5, az: 226, sun: [1.3, 0.52, 0.24], zenith: [0.024, 0.074, 0.215], horizon: [0.10, 0.17, 0.36], under: [0.66, 0.31, 0.21], glow: [0.75, 0.36, 0.2], ground: [0.16, 0.15, 0.17], haze: 0.00007, hazeTop: 520, night: 2.9, wet: 0.8, exposure: 1.05, clouds: 0.4 },
  /** What versions 1 and 2 looked like. */
  dusk: { el: 8.6, az: 321.2, sun: [3.6, 1.9, 0.9], zenith: [0.03, 0.075, 0.19], horizon: [0.12, 0.17, 0.28], under: [1.1, 0.52, 0.18], glow: [1.0, 0.5, 0.2], ground: [0.10, 0.08, 0.08], haze: 0.00012, hazeTop: 520, night: 2, wet: 1, exposure: 0.9, clouds: 0.4 },
  /** Above it all: a hard sun, a black sky, and the blue light of the Earth from below. `ground` is what the Earth sends back. */
  space: { el: 30, az: 118, sun: [5.2, 5.0, 4.7], zenith: [0, 0, 0], horizon: [0, 0, 0], under: [0, 0, 0], glow: [0, 0, 0], ground: [0.16, 0.22, 0.34], haze: 0, hazeTop: 700, night: 0, wet: 0, exposure: 0.8, clouds: 0 },
  /** Grey dust under a black sky. */
  moon: { el: 14, az: 140, sun: [5.2, 5.0, 4.75], zenith: [0, 0, 0], horizon: [0, 0, 0], under: [0, 0, 0], glow: [0, 0, 0], ground: [0.12, 0.118, 0.112], haze: 0, hazeTop: 700, night: 0, wet: 0, exposure: 0.85, clouds: 0 },
};
