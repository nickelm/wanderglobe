/**
 * The road profile (P-022, WP-2.30): what a road looks like across and along it, near the
 * camera, as a table per surface. The terrain shader draws it (`roadProfile` in
 * roadShading.ts) from the signed distance across the road and the distance along it; the
 * ground cover keeps to it on the CPU (`profileKeepsOff`). Footpaths and trails (WP-2.6) have
 * an entry here, which the ground cover keeps to; the terrain draws them by `pathTread.ts`.
 *
 * Across a road, from its center line outward (`docs/visual-style.md`, Part I, Roads):
 *
 * - **Ruts** at a cart's gauge (`GAUGE`): one pair astride the center line on a dirt road, a
 *   pair per direction on a gravel road; darker and smoother than the road, their walls tilted
 *   as flat facets. Their depth and their line wander along the road.
 * - **A grass median** between the ruts of a dirt road, its width varying along the road.
 * - **A crown**: the road rises toward its middle, drawn as bands of one tilt each.
 * - **The packed track** to the road's edge, paler than the loose soil of the fields beside it.
 * - **A worn verge** beyond the edge, ragged, and **grass** beyond that, in place of crops or
 *   the forest floor, so a road reads against a tilled field of the same soil.
 * - **Potholes** on dirt (and a few on gravel), and after rain **puddles** in the ruts and
 *   potholes, which mirror the sky.
 * - **Setts** near towns: courses across the road, each sett its own shade and tilt, in joints.
 *
 * Every part fades to the plain road where a pixel outgrows it, and the whole profile fades out
 * by PROFILE_RANGE, so the far road is drawn as before.
 */
import { RoadSurface } from '../../../world/graph/graph';
import type { CoverClass } from '../../../world/groundCover';
import { GROUND_PROFILE } from '../../../profiles/ground';

export { coverClass } from '../../../world/groundCover';
export type { CoverClass } from '../../../world/groundCover';

/** A cart's gauge (m): the distance between a pair of ruts' middles. */
export const GAUGE = 1.4;

/** One surface's profile. Lengths in meters. */
export interface RoadProfile {
  /** The middle of each pair of ruts from the center line (0: one pair astride it); null: no ruts. */
  track: number | null;
  /** A rut's half-width. */
  rutHalf: number;
  /** A rut's albedo factor at its floor. */
  rutShade: number;
  /** A rut wall's slope (rise over run) where the rut is deepest. */
  rutWall: number;
  /** The grass median's half-width where it is widest along the road (0: none). */
  median: number;
  /** How far the crown rises over the half-width. */
  crown: number;
  /** The worn verge's width beyond the road's edge, at its widest. */
  verge: number;
  /** The grass beyond the worn verge. */
  grassVerge: number;
  /** The share of the POTHOLE_CELL lattice's cells that hold a pothole. */
  potholes: number;
  /** The packed track's albedo factor near the camera. */
  packed: number;
  /** Lightness jitter of grit per GRIT_CELL cell (± this share). */
  grit: number;
  /** Setts: the depth of a course along the road and a sett's length across it; null for none. */
  setts: readonly [number, number] | null;
}

/**
 * The profiles by `RoadSurface` (P-022's table): local dirt roads 5 m wide, main gravel roads
 * 8 m (ruts at ±1.3 and ±2.7 m), setts within COBBLE_RANGE of towns. Tuning values.
 */
export const ROAD_PROFILES: Readonly<Record<RoadSurface, RoadProfile>> = {
  [RoadSurface.Paved]: {
    track: null,
    rutHalf: 0.15,
    rutShade: 1,
    rutWall: 0,
    median: 0,
    crown: 0.08,
    verge: 0.6,
    grassVerge: 0.8,
    potholes: 0,
    packed: 1,
    grit: 0,
    setts: [0.15, 0.25],
  },
  [RoadSurface.Gravel]: {
    track: 2,
    rutHalf: 0.17,
    rutShade: 0.78,
    rutWall: 0.45,
    median: 0,
    crown: 0.1,
    verge: 1,
    grassVerge: 1.2,
    potholes: 0.04,
    packed: 1.06,
    grit: 0.1,
    setts: null,
  },
  [RoadSurface.Dirt]: {
    track: 0,
    rutHalf: 0.15,
    rutShade: 0.66,
    rutWall: 0.6,
    median: 0.25,
    crown: 0.04,
    verge: 1,
    grassVerge: 1,
    potholes: 0.22,
    packed: 1.14,
    grit: 0,
    setts: null,
  },
  // The paths' marks (WP-2.6, P-016): a footpath is worn earth walked by feet, not carts —
  // no ruts, no median, a bare line with grass at its ragged edge and the middle trodden
  // paler; a trail is the same, so faint the paint carries it (the profile barely differs
  // from the ground). Neither has potholes.
  [RoadSurface.Footpath]: {
    track: null,
    rutHalf: 0.1,
    rutShade: 1,
    rutWall: 0,
    median: 0,
    crown: 0.03,
    verge: 0.3,
    grassVerge: 0.55,
    potholes: 0,
    packed: 1.16,
    grit: 0.04,
    setts: null,
  },
  [RoadSurface.Trail]: {
    track: null,
    rutHalf: 0.06,
    rutShade: 1,
    rutWall: 0,
    median: 0,
    crown: 0,
    verge: 0.15,
    grassVerge: 0.35,
    potholes: 0,
    packed: 1.08,
    grit: 0,
    setts: null,
  },
};

/**
 * A cart track (WP-2.191a, D-1220): two worn ruts at a cart's gauge with grass between them and grass
 * to their edge, on the ground as it lies. Nothing of it is dug or built, so there is no crown, no
 * verge and no pothole; the terrain draws it by `cartTrack` (pathTread.ts), the ground cover keeps
 * to it: no tuft stands in its middle, where a cart's bed and the beast go, only the short grass.
 */
export const TRACK_PROFILE: RoadProfile = {
  track: 0,
  rutHalf: 0.27,
  rutShade: 0.9,
  rutWall: 0.3,
  median: 0,
  crown: 0,
  verge: 0.4,
  grassVerge: 0.8,
  potholes: 0,
  packed: 1,
  grit: 0,
  setts: null,
};

/** The profiles in surface-code order, for the shader's selection by code. */
export const PROFILE_TABLE: readonly RoadProfile[] = [
  ROAD_PROFILES[RoadSurface.Paved],
  ROAD_PROFILES[RoadSurface.Gravel],
  ROAD_PROFILES[RoadSurface.Dirt],
  ROAD_PROFILES[RoadSurface.Footpath],
  ROAD_PROFILES[RoadSurface.Trail],
];

/** The profile fades out between these distances from the camera (m): beyond, roads are as before. */
export const PROFILE_RANGE = [
  GROUND_PROFILE.layers.roads.bands!.profileFrom!,
  GROUND_PROFILE.layers.roads.bands!.profileTo!,
] as const;

/**
 * The narrowest the median gets along a road, as a share of its widest (the shader varies it
 * between this and 1).
 */
export const MEDIAN_LEAST = 0.6;

/** The pothole lattice (m; a power of two, so it tiles with the wave period). */
export const POTHOLE_CELL = 4;
/** A pothole's radius (m): from the first to the second. */
export const POTHOLE_RADIUS = [0.25, 0.6] as const;

/** Grit cells on gravel (m; a power of two). */
export const GRIT_CELL = 0.125;

/** How far beyond the road's profile reaches outward (m) at most: the shader looks this far. */
export const PROFILE_REACH = Math.max(...PROFILE_TABLE.map((p) => p.verge + p.grassVerge)) + 0.5;

/** Short tufts keep this far (m) beyond the road's edge, where the verge is worn least. */
export const TUFT_EDGE = 0.3;

/**
 * Whether the road profile keeps a cover item of class `cls` off a point `u` m from a road's
 * center line, on a road of half-width `half` and `surface` (or of a profile of its own); `clearing` is the road's whole
 * clearing (half-width and ROAD_CLEARING), which tall cover keeps off as before. The cover mask
 * of P-022: tufts on a dirt road's median and on the verges, flowers and pebbles from the
 * grass verge outward, nothing on the ruts and the packed track.
 */
export function profileKeepsOff(
  cls: CoverClass,
  u: number,
  half: number,
  surface: RoadSurface | RoadProfile,
  clearing: number,
): boolean {
  const p =
    typeof surface === 'object'
      ? surface
      : (ROAD_PROFILES[surface] ?? ROAD_PROFILES[RoadSurface.Dirt]);
  switch (cls) {
    case 'tall':
      return u < clearing;
    case 'low':
      return u < half + p.verge;
    case 'grass':
      // On the median where it is narrowest, or beyond the edge.
      if (u < p.median * MEDIAN_LEAST) return false;
      return u < half + TUFT_EDGE;
  }
}
