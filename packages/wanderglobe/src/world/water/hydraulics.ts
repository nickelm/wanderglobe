/**
 * Hydraulic geometry: a channel's size and form from the water it carries, its slope and its
 * sediment. Pure functions in SI units.
 *
 * Regime equations relate a channel to its **bankfull** discharge, the flood that shapes it and
 * returns every year or two, not to the annual mean the global grid routes. The ratio of the two
 * falls downstream, as tributaries' floods stop coinciding, and rises in dry climates, whose
 * rivers live by storms. Width then grows with about the square root of the bankfull discharge and
 * depth with about its cube root (Leopold and Maddock 1953; the coefficients lie inside the range
 * Andreadis et al. 2013 give for the world's rivers).
 */

import * as exact from '../../core/exact';

export const HYDRAULICS = {
  /** Bankfull over mean discharge at 10 m³/s, its exponent in Q/10, and its range. */
  floodRatio: 6,
  floodExponent: -0.15,
  floodRange: [2.5, 10] as [number, number],
  /** Extra ratio in the driest climate for rivers below `flashy[1]` m³/s, gone above `flashy[0]`. */
  floodArid: 2,
  flashy: [60, 5] as [number, number],
  /** Width = a · Qbf^0.5 (m). */
  widthCoefficient: 5,
  widthExponent: 0.5,
  /** Depth = c · Qbf^f (m). */
  depthCoefficient: 0.35,
  depthExponent: 0.32,
  /** Bank height over the mean water = b · Qbf^e (m). */
  bankCoefficient: 0.45,
  bankExponent: 0.27,
  /** Width by channel type, as a factor: steep, meandering lowland, braided, anastomosing, wash. */
  steepWidth: 0.6,
  lowlandWidth: 1.2,
  braidedWidth: 3,
  anastomosingWidth: 3.2,
  washWidth: 2.2,
  /**
   * The slope that parts meandering from braiding: S* = k · Qbf^−0.44 (Leopold and Wolman 1957 give
   * k = 0.0125 in SI units). This planet's rivers are a tenth as long as Earth's for the same
   * relief, so their slopes, and k, are higher.
   */
  braidSlope: 0.035,
  braidSlopeExponent: -0.44,
  /** Slopes over which a channel turns into a cascade (m/m). */
  steep: [0.012, 0.035] as [number, number],
  /** Manning's roughness: smooth lowland beds to boulders. */
  roughness: [0.03, 0.07] as [number, number],
};

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** The bankfull discharge (m³/s) of a river with mean discharge `q`; `arid` 0 to 1. */
export function bankfullDischarge(q: number, arid = 0): number {
  if (!(q > 0)) return 0;
  const h = HYDRAULICS;
  const ratio = Math.min(
    h.floodRange[1],
    Math.max(h.floodRange[0], h.floodRatio * exact.pow(q / 10, h.floodExponent)),
  );
  const flashy = 1 - smoothstep(h.flashy[1], h.flashy[0], q);
  return q * ratio * (1 + h.floodArid * arid * flashy);
}

/** The width (m) of a plain single channel at bankfull discharge `qbf`. */
export function channelWidth(qbf: number): number {
  return HYDRAULICS.widthCoefficient * exact.pow(qbf, HYDRAULICS.widthExponent);
}

/** The depth (m) of the bed's lowest line under the mean water. */
export function bankfullDepth(qbf: number): number {
  return HYDRAULICS.depthCoefficient * exact.pow(qbf, HYDRAULICS.depthExponent);
}

/** The depth (m) of a plain channel `width` m wide. */
export function depthOfWidth(width: number): number {
  const { widthCoefficient: a, widthExponent: b } = HYDRAULICS;
  return bankfullDepth(exact.pow(width / a, 1 / b));
}

/** The height (m) of the floodplain over the mean water. */
export function bankHeight(qbf: number): number {
  return HYDRAULICS.bankCoefficient * exact.pow(qbf, HYDRAULICS.bankExponent);
}

/** The slope above which a river with bed gravel braids. */
export function braidingSlope(qbf: number): number {
  return HYDRAULICS.braidSlope * exact.pow(Math.max(qbf, 1), HYDRAULICS.braidSlopeExponent);
}

/** Manning's mean speed (m/s) of water `depth` m deep on slope `s`, at most `cap`. */
export function flowSpeed(depth: number, s: number, cap = 5): number {
  const [lo, hi] = HYDRAULICS.roughness;
  const n = lo + (hi - lo) * smoothstep(0.002, 0.04, s);
  // The hydraulic radius of a parabola is about two thirds of its depth.
  const v = (exact.pow(0.66 * Math.max(depth, 0.05), 2 / 3) * Math.sqrt(Math.max(s, 1e-5))) / n;
  return Math.min(cap, Math.max(0.05, v));
}
