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
  gold: { el: 27, az: 118, sun: [7.6, 5.3, 2.75], zenith: [0.055, 0.165, 0.5], horizon: [0.62, 0.82, 1.06], under: [1.35, 1.05, 0.7], glow: [1.0, 0.72, 0.40], ground: [0.24, 0.20, 0.16], haze: 0.00012, hazeTop: 620, night: 0, wet: 0, exposure: 1, clouds: 0.42 },
  /** Clean morning sun between tall buildings. New York. */
  crisp: { el: 36, az: 62, sun: [7, 6, 4.6], zenith: [0.05, 0.16, 0.53], horizon: [0.54, 0.8, 1.12], under: [1.05, 0.98, 0.86], glow: [0.9, 0.78, 0.58], ground: [0.22, 0.21, 0.20], haze: 0.00008, hazeTop: 700, night: 0, wet: 0, exposure: 1, clouds: 0.38 },
  /** High sun over a blue bay. San Diego. */
  bay: { el: 46, az: 140, sun: [6.9, 6.2, 5.1], zenith: [0.04, 0.15, 0.53], horizon: [0.5, 0.8, 1.16], under: [0.95, 0.95, 0.92], glow: [0.85, 0.78, 0.62], ground: [0.25, 0.23, 0.20], haze: 0.00007, hazeTop: 760, night: 0, wet: 0, exposure: 1, clouds: 0.34 },
  /** Hard light on a white dry lake. Nevada. */
  desert: { el: 50, az: 205, sun: [7.4, 6.5, 5.1], zenith: [0.035, 0.125, 0.47], horizon: [0.66, 0.84, 1.02], under: [1.05, 1, 0.88], glow: [0.9, 0.80, 0.62], ground: [0.42, 0.35, 0.27], haze: 0.00006, hazeTop: 900, night: 0, wet: 0, exposure: 0.9, clouds: 0.22 },
  /** Low winter sun over fields and a lake. CERN. */
  winter: { el: 20, az: 212, sun: [6.6, 5, 3.1], zenith: [0.075, 0.185, 0.47], horizon: [0.66, 0.83, 1.04], under: [1.25, 1.08, 0.82], glow: [1.0, 0.80, 0.50], ground: [0.20, 0.21, 0.15], haze: 0.00016, hazeTop: 420, night: 0, wet: 0.15, exposure: 1, clouds: 0.5 },
  /** The last hour of the day. Paris. */
  sunset: { el: 12, az: 262, sun: [7.6, 3.9, 1.5], zenith: [0.055, 0.12, 0.35], horizon: [0.42, 0.46, 0.7], under: [1.7, 0.85, 0.36], glow: [1.3, 0.66, 0.26], ground: [0.22, 0.19, 0.16], haze: 0.00011, hazeTop: 520, night: 0.35, wet: 0.1, exposure: 1, clouds: 0.46 },
  /** Just after sunset: blue sky, all lamps on. Tokyo. */
  blue: { el: 5, az: 250, sun: [1.8, 0.72, 0.28], zenith: [0.018, 0.075, 0.25], horizon: [0.08, 0.18, 0.4], under: [0.75, 0.36, 0.22], glow: [0.9, 0.42, 0.18], ground: [0.16, 0.15, 0.17], haze: 0.0001, hazeTop: 520, night: 2.2, wet: 0.8, exposure: 0.95, clouds: 0.4 },
  /** What versions 1 and 2 looked like. */
  dusk: { el: 8.6, az: 321.2, sun: [3.6, 1.9, 0.9], zenith: [0.018, 0.06, 0.2], horizon: [0.1, 0.13, 0.3], under: [1.1, 0.46, 0.18], glow: [1.0, 0.5, 0.2], ground: [0.10, 0.08, 0.08], haze: 0.00012, hazeTop: 520, night: 2, wet: 1, exposure: 0.9, clouds: 0.4 },
  /** Above it all: a hard sun, a black sky, and the blue light of the Earth from below. `ground` is what the Earth sends back. */
  space: { el: 30, az: 118, sun: [5.2, 5.0, 4.7], zenith: [0, 0, 0], horizon: [0, 0, 0], under: [0, 0, 0], glow: [0, 0, 0], ground: [0.16, 0.22, 0.34], haze: 0, hazeTop: 700, night: 0, wet: 0, exposure: 0.8, clouds: 0 },
  /** Grey dust under a black sky. */
  moon: { el: 14, az: 140, sun: [5.2, 5.0, 4.75], zenith: [0, 0, 0], horizon: [0, 0, 0], under: [0, 0, 0], glow: [0, 0, 0], ground: [0.12, 0.118, 0.112], haze: 0, hazeTop: 700, night: 0, wet: 0, exposure: 0.85, clouds: 0 },
};
