/**
 * The art loop's depth bands (WP-2.110a, P-046, Section 3): near, middle, far, horizon and sky,
 * each pixel of a shot assigned from its own depth and sky mask.
 *
 * Locked code (P-046, Section 3): the loop's iterations never edit this file.
 */

/** A band, in depth order, the sky last. */
export type Band = 'near' | 'middle' | 'far' | 'horizon' | 'sky';

/** All bands, in the sheet's order. */
export const BANDS: readonly Band[] = ['near', 'middle', 'far', 'horizon', 'sky'];

/** The bands that carry ground, in depth order. */
export const GROUND_BANDS: readonly Band[] = ['near', 'middle', 'far', 'horizon'];

/** Each ground band's upper depth bound (m); the horizon band is open. */
export const BAND_TOP: Readonly<Record<'near' | 'middle' | 'far', number>> = {
  near: 50,
  middle: 1000,
  far: 10_000,
};

/** A band's label for the sheets. */
export const BAND_LABEL: Readonly<Record<Band, string>> = {
  near: 'NEAR 0-50M',
  middle: 'MIDDLE 50M-1KM',
  far: 'FAR 1-10KM',
  horizon: 'HORIZON 10KM+',
  sky: 'SKY',
};

/** The band a pixel at `meters` of view depth under `sky` belongs to. */
export function bandOf(meters: number, sky: boolean): Band {
  if (sky) return 'sky';
  if (meters < BAND_TOP.near) return 'near';
  if (meters < BAND_TOP.middle) return 'middle';
  if (meters < BAND_TOP.far) return 'far';
  return 'horizon';
}

/**
 * Every pixel's band as its ordinal in `BANDS` (0 to 4). `depth` holds meters (the sky's
 * sentinel reads as horizon; `sky` decides those pixels first).
 */
export function bandIndex(depth: Float32Array, sky: Uint8Array): Uint8Array {
  const out = new Uint8Array(depth.length);
  for (let i = 0; i < out.length; i++) {
    const band = bandOf(depth[i]!, sky[i]! !== 0);
    out[i] = BANDS.indexOf(band);
  }
  return out;
}
