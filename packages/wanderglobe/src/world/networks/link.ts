/**
 * One link of the network tier aligned whole: its pieces routed
 * between fixed anchors, then one plan, one profile and one set of earthworks
 * along the link, so the anchors leave no kink and no level step.
 *
 * - **Pieces.** The link's polyline is cut at anchors (`linkTasks`); each
 *   piece is routed in its own gnomonic plane (`routePiece`) with the link's
 *   class, or its fallbacks in turn (down to the mountain class) where the
 *   class finds no route; near the anchors any ground may be cut or filled.
 *   Where no class finds one, the last is routed again over ground of any
 *   steepness at a high price (`forced`, counted for review); a forced piece's
 *   cut threshold eases where the ground's climb ahead passes its class's
 *   grade (`easedTunnelCut`, D-472), so the bore takes the steep climb under
 *   the hill and the road on the ground keeps its class's grade — where its
 *   ground climbs steeper still, it goes into a carved tunnel along the
 *   routed plan (or onto arches across a drop) instead of climbing it
 *   (D-102). A piece neither class can route keeps its straight chord, follows
 *   the ground and carries no corridor (`UNROUTED`).
 * - **Steep tunnels** (D-104). Inside a tunnel the profile may climb at TUNNEL_GRADE
 *   whatever the class, as the dwarven roads do: the profile is designed with the class's
 *   grades, the points it tunnels take TUNNEL_GRADE and it is designed again, and points
 *   no longer tunneled go back to their class's grade until none leaves
 *   (`steepTunnelProfile`). Tunnels follow the mountain more directly and are shorter; a
 *   road on the ground keeps its class's grade.
 * - **Plan.** The pieces' corners join into one list of unit directions; each
 *   corner, the anchors' included, is rounded in a gnomonic frame at the
 *   corner (`roundCorner`; arcs are under a kilometer, so a local frame is
 *   exact enough), and the line is resampled every `step` m.
 * - **Profile and earthworks** run along the whole link, the grade bound and
 *   the thresholds per point from its piece's class; the ends are pinned to
 *   the ground at the link's ends, which all links meeting there share.
 * - **Thinning.** The samples are thinned for storage: a point goes where the
 *   line stays within `tolerance.plan` m across and `tolerance.profile` m
 *   in elevation of the chord without it, and no segment exceeds
 *   CORRIDOR_MAX_SEGMENT. Changes of structure or class are kept.
 *
 * Pure and deterministic: a link depends only on its anchors, its class and
 * the ground in its pieces' bands.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { CORRIDOR_MAX_SEGMENT } from '../edits/terrainEdits';
import {
  ARCH_FILL,
  boreHalfWidth,
  crownHeight,
  EARTHWORK_LIMITS,
  easedTunnelCut,
  joinTunnels,
  roundCorner,
  steepestAhead,
  STRUCTURE,
  underSea,
  structureAt,
  TUNNEL_CUT,
  TUNNEL_SOON_WINDOW,
  GRADE_HOLD,
} from './alignment';
import type { EarthworkLimits, Structure } from './alignment';
import { linkProfile } from './profile';
import { FORMATION_HALF_WIDTH, gnomonic, routePiece } from './pieces';
import type { RoutedPiece } from './pieces';
import { Noise3 } from '../../core/noise';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { crossingCost, CROSSING_TUNING, PlaneRivers, riverSurface, spanOf } from './riverCrossings';
import { TASK_RIVER_FIELDS } from './riverCrossings';
import type { TaskRivers } from './riverCrossings';
import { BANK_TUNING, bankClear, Banks, fillOver, keepOffBanks, waterBeside } from './banks';
import { COVER_WATER, coverForest } from './tileHeights';
import { channelDepth } from '../riverIndex';
import { ROAD_KINDS, ROUTE_CLASSES } from './router';
import type { RoadKindFigures } from './router';

export type ClassKey = keyof typeof ROUTE_CLASSES;
/**
 * Class codes stored per point (`AlignedLink.cls`); UNROUTED marks a piece no class could route.
 * Footpaths and trails (WP-2.93) take the codes after the four the road network routes today, so
 * the stored codes of the roads are unchanged; the paths of WP-2.6 will store them.
 */
export const CLASS_KEYS: readonly ClassKey[] = [
  'main',
  'local',
  'mountainRoad',
  'track',
  'footpath',
  'trail',
];
export const UNROUTED = 255;
/** The share of its bound the profile holds a road to (D-552, D-731): `alignment.ts`. */
export { GRADE_HOLD };
/** The grade bound (m/m) of a profile that follows the ground: unrouted pieces. */
export const FOLLOW_GROUND = 10;

/**
 * Router lattice spacing per class (m): the spike's coarsened
 * for the whole world; the ground is 96 m samples, and the plan
 * rounds what the lattice leaves angular.
 */
export const ROUTE_SPACING: Record<ClassKey, number> = {
  main: 60,
  local: 40,
  mountainRoad: 25,
  track: 20,
  footpath: 10,
  trail: 10,
};

/**
 * Networks a link comes from: the roads, the paths (WP-2.6), the tracks to the hamlets (WP-2.191a),
 * and the old ways a host lays (WP-3.8b, `oldWays.ts`), which are in no stored record.
 */
export const NETWORK = { Road: 0, Path: 1, Track: 2, Old: 3 } as const;
export type Network = (typeof NETWORK)[keyof typeof NETWORK];

/** Whether links of `network` lie on the ground as it is: every one but a road (D-066, D-1220). */
export const onGround = (network: number): boolean => network !== NETWORK.Road;

/** Whether links of `network` are laid out for carts on the ground as it is: the tracks and the old ways. */
export const isCartWay = (network: number): boolean =>
  network === NETWORK.Track || network === NETWORK.Old;

export const LINK_TUNING = {
  /** Plan sample step (m). */
  step: 10,
  /**
   * Search band half-width by class: at least `min` m, else `share` of the
   * piece's chord. The band is the alignment's cost driver (the router
   * precomputes the whole bounds box), so the roads keep the wide corridor
   * their cheapest line needs, and the paths (WP-2.6, P-016), which hug the
   * ground rather than search a corridor for the cheapest line, take a
   * narrow one.
   */
  band: {
    main: { min: 1500, share: 0.3 },
    local: { min: 1500, share: 0.3 },
    mountainRoad: { min: 1500, share: 0.3 },
    // A track hugs the ground too (D-1220): room to climb in bends, no corridor to search.
    track: { min: 600, share: 0.2 },
    footpath: { min: 150, share: 0.06 },
    trail: { min: 250, share: 0.03 },
  } as Record<ClassKey, { min: number; share: number }>,
  /** Router budget per piece (expansions). */
  maxExpansions: 3_000_000,
  /** Around each anchor, ground of any steepness may be cut or filled (m). */
  relax: 250,
  /** Weighted A*: paths at most this factor dearer, for a fraction of the search. */
  greed: 1.5,
  /** Thinning tolerances (m). */
  tolerance: { plan: 1, profile: 0.25 },
  /**
   * A track's own (WP-2.191a): its two ruts show every bend, so the plan is finer than a road's, and
   * nothing is built on its heights, so the profile is coarser. The paint rounds what corners the
   * thinning leaves (`roundedTrack`): 0.2 m would keep twice the points, 30 MB of a world's record.
   */
  track: { step: 5, plan: 0.6, profile: 5, soft: 60, cut: 10 },
  /**
   * The deficit check on a road's routed piece (D-670, WP-2.112b): a piece whose corner line
   * holds more than `limit` m of deficit at its class's grade (`pieceDeficit`, read every
   * `step` m) is routed again with the class's `maxOver` at `maxOver`, then by the next class
   * in its fallback list; the first route stands if none comes within the limit.
   */
  deficit: { limit: 25, maxOver: 1.5, step: 10 },
};

/** The band half-width (m) for a piece of chord `chord` m, by class. */
export function bandFor(cls: ClassKey, chord: number): number {
  const b = LINK_TUNING.band[cls];
  return Math.max(b.min, b.share * chord);
}

/** The widest band a piece of `task` may search: its own class's or a fallback's. */
export function bandForTask(task: Pick<LinkTask, 'cls' | 'fallback'>, chord: number): number {
  let band = bandFor(task.cls, chord);
  for (const k of task.fallback) band = Math.max(band, bandFor(k, chord));
  return band;
}

export interface LinkTask {
  /** Index in the task list: results are stored in this order. */
  id: number;
  network: Network;
  /** Polyline in its network. */
  line: number;
  /** Anchors, unit directions, xyz interleaved (at least two). */
  anchors: Float64Array;
  cls: ClassKey;
  /** Tried in order where `cls` finds no route. */
  fallback: readonly ClassKey[];
  /** How far (m) the settlement at the first and at the last anchor reaches along it; 0 for none. */
  towns?: readonly [number, number];
}

/**
 * The ground a link is aligned over. Only `height` is needed;
 * the rest make roads wander and bridge rivers.
 */
export interface AlignGround {
  /** Height (m) at a unit direction. */
  height: (d: Readonly<Vec3d>) => number;
  /** Cover byte (tileHeights.ts) at a unit direction. */
  cover?: (d: Readonly<Vec3d>) => number;
  /** The rendered rivers near the task. */
  rivers?: TaskRivers;
  /** The seeded ground field, 0..1, at a unit direction. */
  field?: (d: Readonly<Vec3d>) => number;
  /** The world's seed: with it, roads that wind wander (`WANDER_TUNING`). */
  seed?: WorldSeed;
}

/**
 * The lateral wander of the classes that wind: amplitudes (m) and
 * wavelengths (m) of a seeded 1D noise along the link, a short octave and a long
 * one, inside each class's curve radius (the two octaves' amplitude × (2π / wavelength)²
 * sum to under a fifth of 1 / radius). Main roads wander as much as local ones since
 * WP-2.2b (D-100): no road keeps a straight.
 */
export const WANDER_TUNING: Record<
  ClassKey,
  { amp: number; wave: number; long: number; longWave: number }
> = {
  main: { amp: 70, wave: 1100, long: 350, longWave: 5000 },
  local: { amp: 50, wave: 600, long: 250, longWave: 3500 },
  mountainRoad: { amp: 8, wave: 500, long: 0, longWave: 1 },
  // A track's by the paths' rule and its own 8 m radius (WP-2.191a): carts go round soft ground.
  track: { amp: 9, wave: 260, long: 20, longWave: 900 },
  // The paths' own wobble (WP-2.6, P-043's winding lane, D-541): a few meters
  // either side, inside the footpath's 3 m radius of curvature by the roads'
  // rule — amp × (2π / wavelength)², both octaves, under a fifth of 1 / minRadius.
  footpath: { amp: 3, wave: 90, long: 6, longWave: 240 },
  trail: { amp: 2.5, wave: 70, long: 5, longWave: 200 },
};
/** Where the wander fades: within this of a link's ends and of a river crossing (m), and on side slopes steeper than `slope`. */
export const WANDER_FADE = {
  /**
   * By class: a road holds its ends 400 m out, meeting its junctions squarely;
   * a path meets a settlement, a lane or a trailhead within 25 m (WP-2.6) — a
   * walker's line, not a road's approach.
   */
  ends: {
    main: 400,
    local: 400,
    mountainRoad: 400,
    track: 60,
    footpath: 25,
    trail: 25,
  } as Record<ClassKey, number>,
  crossing: 450,
  slope: 0.08,
  smooth: 250,
  /** A shift's way is asked for river banks at least this often (m). */
  bank: 25,
  /** Radii of the routed line, as multiples of the widest shift, between which the wander comes in. */
  curve: [1.5, 3] as const,
  /** How far either way the tightest curve is looked for (m). */
  curveReach: 400,
};

/**
 * The bends of a road inside a settlement (WP-2.255, D-1436), where the wander is faded out: two
 * seeded sines across the routed line, from the settlement's middle to past its edge.
 */
export const TOWN_BEND = {
  /** The widest shift (m) in a village and in a city, whose reaches (m) are `of`. */
  amp: [9, 17] as const,
  of: [250, 1000] as const,
  /** The first sine's wavelengths (m) in a village, `wide` times them in a city. */
  wave: [180, 260] as const,
  wide: 1.6,
  /** The second sine's wavelength is `second` of the first's, its height `less` of it. */
  second: 0.57,
  less: 0.35,
  /** It comes in between these distances from the middle (m), and ends this far past the edge. */
  from: [20, 75] as const,
  past: 110,
  /** Nothing within the first distance (m) of a river crossing, all from the second. */
  crossing: [50, 130] as const,
  /** Its curvature and the routed line's stay under 1 / the class's tightest radius, over this. */
  spare: 1.15,
  /** How far either way (m) the routed line's own curve and open water are looked for. */
  reach: 40,
  /** The masks are smoothed over this (m). */
  smooth: 40,
  /** The plan's thinning tolerance there (m): a street shows its corners. */
  plan: 0.25,
};

/** Ground costs per meter on top of 1. */
export const GROUND_TUNING = {
  /**
   * At full forest density, by class (P-016): a footpath avoids the dense
   * canopy and keeps to the edges, a trail does not mind it, the roads pay
   * to cut a way through.
   */
  forest: {
    main: 0.25,
    local: 0.25,
    mountainRoad: 0.25,
    track: 0.25,
    footpath: 1.5,
    trail: 0.05,
  } as Record<ClassKey, number>,
  /** Open water (lakes, the sea) and river channels, per meter. */
  water: 60,
  /**
   * What a hillside costs a track per meter (WP-2.191a): so much for each unit its slope over
   * 2 × `over` m stands above `from`, whichever way the track crosses it. The drawn ground has banks
   * the level-5 relief does not show, and on a steep hill they are too steep to climb. A track whose
   * line meets a hill over `drawn` is routed again over the drawn ground (`PathLayer`).
   */
  hill: { from: 0.25, weight: 14, over: 48, drawn: 0.3 },
  /** The seeded field's share: 0..`field` on top. */
  field: 0.3,
  /** Its wavelengths (m): two octaves. */
  wavelength: 2500,
};

/** The seeded ground field (0..1) of a world: soil, field patterns and property lines, in one stream. */
export function groundField(seed: WorldSeed, radius: number): (d: Readonly<Vec3d>) => number {
  const noise = new Noise3(rng(seed, 'alignment').fork('ground'));
  const k = radius / GROUND_TUNING.wavelength;
  return (d) => {
    const n =
      noise.noise(d.x * k, d.y * k, d.z * k) +
      0.5 * noise.noise(d.x * k * 2.7, d.y * k * 2.7, d.z * k * 2.7);
    return Math.min(1, Math.max(0, 0.5 + 0.5 * n));
  };
}

/**
 * Values per crossing record: s, point xyz, river (index segment id), width, span, deck
 * elevation, |sin|, and the deck's height over the water (m).
 */
export const CROSSING_FIELDS = 10;

export interface AlignedLink {
  id: number;
  network: Network;
  line: number;
  /** Thinned points: unit directions, xyz interleaved. */
  points: Float64Array;
  /** Design and ground elevation (m), structure (STRUCTURE) and class code at each point. */
  design: Float32Array;
  ground: Float32Array;
  structure: Uint8Array;
  cls: Uint8Array;
  /** Pieces routed by a fallback class, by the last resort, and left on their chord. */
  fellBack: number;
  forced: number;
  unrouted: number;
  /** Corners rounded tighter than their class allows. */
  violations: number;
  expansions: number;
  /** Length (m). */
  length: number;
  /** The rivers it bridges (CROSSING_FIELDS each), along it. */
  crossings: Float64Array;
  /** Time the profile and the structures took (ms): P-042's stages 2 and 3. */
  profileMs?: number;
  /** Time reading the profile's ground at the plan's points took (ms; WP-2.93a). */
  groundMs?: number;
  /**
   * The ground's rise across the road at each point, left then right (m/m outward; `linkSides`,
   * WP-2.103), for the berms' bake; absent before generator 35.
   */
  sides?: Float32Array;
}

/** A river crossing found on a link's plan: its deck and the record it stores (CROSSING_FIELDS). */
export interface PlannedCrossing {
  /** The plan's samples the deck spans, from the one before to the one after. */
  lo: number;
  hi: number;
  /**
   * Deck elevation (m): the water plus the class's clearance, or the banks', whichever is higher;
   * over the drawn ground, the water no higher than the drawn bed allows (`crossingDeck`).
   */
  deck: number;
  /**
   * The river index's surface at the crossing (m), or null where the river has none (the lowest
   * ground under the deck stands in), and the class's clearance over it (m): the deck is
   * set again from these when the profile's ground is read again (`regroundPlan`, WP-2.93a),
   * the water held to the drawn bed there (WP-2.111).
   * Absent on plans saved before generator 28.
   */
  water?: number | null;
  clearance?: number;
  /** The level of a lake drawn over the span (m), or null; set by `regroundPlan` (WP-2.111). */
  lake?: number | null;
  /** The record's fields (CROSSING_FIELDS). */
  record: number[];
}

/**
 * A link's plan: the routed, rounded, resampled and wandered line with the ground along it,
 * everything the profile and the structures are designed from (P-042's stage 1). The router
 * makes it; `profileLink` designs the rest, so the profile can be designed again over a
 * stored plan (`tools/profile.preview.ts`).
 */
export interface LinkPlan {
  id: number;
  network: Network;
  line: number;
  /** Samples every `LINK_TUNING.step` m or less: unit directions, xyz interleaved. */
  points: Float64Array;
  /** Arc length (m), ground elevation (m), class code and whether its piece was forced, per sample. */
  s: Float64Array;
  ground: Float64Array;
  cls: Uint8Array;
  forced: Uint8Array;
  /** A road's: the level of the river beside it (m), −Infinity per sample with none; absent with none at all. */
  water?: Float64Array;
  /** The rivers it bridges, in the order the pieces crossed them. */
  crossings: PlannedCrossing[];
  fellBack: number;
  forcedPieces: number;
  /**
   * Road pieces whose first route held more deficit than `LINK_TUNING.deficit.limit`, and of
   * them those a stricter search or a fallback class routed within it (D-670).
   */
  deficitPieces?: number;
  rerouted?: number;
  unrouted: number;
  violations: number;
  expansions: number;
  /** A track's: the slope of the steepest hillside its line crosses (`GROUND_TUNING.hill`). */
  hill?: number;
  /** How far from its ends (m) a road is in a settlement, where its plan is kept finer (`TOWN_BEND`). */
  towns?: readonly [number, number];
}

/** Whether a track's line meets ground that the level-5 relief does not tell well enough. */
export const wantsDrawnGround = (p: Pick<LinkPlan, 'hill'>): boolean =>
  (p.hill ?? 0) > GROUND_TUNING.hill.drawn;

/** The slope at `d` of the hillside, over 2 × `GROUND_TUNING.hill.over` m, from `height`. */
function hillAt(
  d: Readonly<Vec3d>,
  height: (d: Readonly<Vec3d>) => number,
  radius: number,
): number {
  const f = gnomonic(d, radius);
  return hillSlope((x, y) => height(f.toSphere(x, y)), 0, 0);
}

function hillSlope(at: (x: number, y: number) => number, x: number, y: number): number {
  const { over } = GROUND_TUNING.hill;
  const dx = at(x + over, y) - at(x - over, y);
  const dy = at(x, y + over) - at(x, y - over);
  return Math.sqrt(dx * dx + dy * dy) / (2 * over);
}

/**
 * The deficit of a routed piece's corner line at grade `g` (m/m), over `height` read every
 * `step` m along it (D-670): the most by which the ground between two points of the line climbs
 * (or falls) more than the grade allows over the length between them. A profile held to the
 * grade must take it as fill below and cut above; past ARCH_FILL the fill is arches.
 */
export function pieceDeficit(
  piece: Pick<RoutedPiece, 'plane' | 'frame'>,
  height: (d: Readonly<Vec3d>) => number,
  g: number,
  step = LINK_TUNING.deficit.step,
): number {
  let best = 0;
  let lowUp = Infinity;
  let highDown = -Infinity;
  let s = 0;
  const at = new Vec3d();
  const { plane, frame } = piece;
  const visit = (x: number, y: number, sk: number) => {
    const z = height(frame.toSphere(x, y, at));
    const up = z - g * sk;
    const down = z + g * sk;
    best = Math.max(best, up - lowUp, highDown - down);
    lowUp = Math.min(lowUp, up);
    highDown = Math.max(highDown, down);
  };
  if (plane.length) visit(plane[0]![0], plane[0]![1], 0);
  for (let i = 1; i < plane.length; i++) {
    const [x0, y0] = plane[i - 1]!;
    const [x1, y1] = plane[i]!;
    const L = exact.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.ceil(L / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      visit(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, s + L * t);
    }
    s += L;
  }
  return best;
}

/** Aligns link `task` over `ground` (or a height function) on a planet of `radius` m. */
export function alignLink(
  task: LinkTask,
  groundIn: AlignGround | ((d: Readonly<Vec3d>) => number),
  radius: number,
): AlignedLink {
  return profileLink(planLink(task, groundIn, radius), radius);
}

/** The plan of link `task` (P-042's stage 1): its pieces routed, rounded, resampled, wandered. */
export function planLink(
  task: LinkTask,
  groundIn: AlignGround | ((d: Readonly<Vec3d>) => number),
  radius: number,
): LinkPlan {
  const G: AlignGround = typeof groundIn === 'function' ? { height: groundIn } : groundIn;
  const height = G.height;
  /** Crossings the routed pieces made: river index, and a point near it. */
  const routedCrossings: { river: number; at: Vec3d; width: number }[] = [];
  const banks = new Banks();
  const anchors: Vec3d[] = [];
  for (let i = 0; i < task.anchors.length; i += 3)
    anchors.push(new Vec3d(task.anchors[i]!, task.anchors[i + 1]!, task.anchors[i + 2]!));
  // 1. Route each piece; collect corners with the class code of the straight they end.
  const verts: Vec3d[] = [anchors[0]!];
  const vcls: number[] = [CLASS_KEYS.indexOf(task.cls)];
  const vforced: boolean[] = [false];
  let fellBack = 0;
  let unrouted = 0;
  let forced = 0;
  let deficitRoutes = 0;
  let deficitPieces = 0;
  let expansions = 0;
  for (let p = 0; p + 1 < anchors.length; p++) {
    const a = anchors[p]!;
    const b = anchors[p + 1]!;
    const chord = a.distanceTo(b) * radius;
    if (chord < 1) continue;
    // Each class in turn; where none finds a route, the last over ground of any
    // steepness at a high price (forced: cut and filled).
    const classes = [task.cls, ...task.fallback];
    // The ground's costs and the rivers in the piece's plane (the frame routePiece uses).
    const mid = new Vec3d(a.x + b.x, a.y + b.y, a.z + b.z).normalize();
    const frame = gnomonic(mid, radius);
    const band = bandForTask(task, chord);
    const rivers =
      G.rivers && G.rivers.ids.length
        ? new PlaneRivers(G.rivers, frame, mid, 0.5 * chord + band + 2000, radius)
        : null;
    if (rivers) banks.add(rivers, frame, mid, (0.5 * chord + band + 1000) / radius);
    const at = new Vec3d();
    let r: ReturnType<typeof routePiece> = null;
    let code = CLASS_KEYS.indexOf(task.cls);
    let isForced = false;
    // The first route found whose line holds more deficit than the limit (D-670): it stands if
    // neither a stricter search nor a fallback class comes within the limit. A road's only;
    // a path follows the ground.
    const checked = task.network === NETWORK.Road;
    let first: { r: RoutedPiece; c: number } | null = null;
    // The hills' slopes at a lattice of `over` m: the router asks at every node, 20 m apart.
    const { from, weight, over } = GROUND_TUNING.hill;
    const hills = new Map<number, number>();
    const lattice = new Map<number, number>();
    const lie = (x: number, y: number): number => {
      const k = Math.round(x / over) * 65_536 + Math.round(y / over);
      let z = lattice.get(k);
      if (z === undefined) lattice.set(k, (z = height(frame.toSphere(x, y, at))));
      return z;
    };
    const hillNear = (x: number, y: number): number => {
      const [i, j] = [Math.round(x / over), Math.round(y / over)];
      const k = i * 65_536 + j;
      let slope = hills.get(k);
      if (slope === undefined) hills.set(k, (slope = hillSlope(lie, i * over, j * over)));
      return slope;
    };
    for (let c = 0; c <= classes.length && !r; c++) {
      if (c === classes.length && first) break;
      const key = classes[Math.min(c, classes.length - 1)]!;
      // The ground's costs and the crossings, by the class at hand: the
      // canopy a footpath shuns (`GROUND_TUNING`), the stream it wades on
      // stepping stones or crosses on a footbridge (riverCrossings.ts, P-016).
      const factor =
        G.cover || G.field || rivers
          ? (x: number, y: number) => {
              frame.toSphere(x, y, at);
              let f = 1;
              if (G.cover) {
                const cov = G.cover(at);
                if (cov & COVER_WATER) return 1 + GROUND_TUNING.water;
                f += GROUND_TUNING.forest[key]! * coverForest(cov);
              }
              if (rivers?.inside(x, y)) return 1 + GROUND_TUNING.water;
              if (G.field) f += GROUND_TUNING.field * G.field(at);
              if (key === 'track') f += weight * Math.max(0, hillNear(x, y) - from);
              return f;
            }
          : undefined;
      const { cover } = G;
      const water =
        cover || rivers
          ? (x: number, y: number) =>
              rivers?.inside(x, y) === true ||
              (cover !== undefined && (cover(frame.toSphere(x, y, at)) & COVER_WATER) !== 0)
          : undefined;
      const extra = rivers
        ? (x0: number, y0: number, x1: number, y1: number) => {
            const cr = rivers.crossing(x0, y0, x1, y1);
            return cr ? crossingCost(key, cr) : 0;
          }
        : undefined;
      const routeAs = (cls: (typeof ROUTE_CLASSES)[ClassKey]) =>
        routePiece(a, b, height, radius, {
          cls,
          spacing: ROUTE_SPACING[key],
          band: bandFor(key, chord),
          maxExpansions: LINK_TUNING.maxExpansions,
          // A track cuts nothing, so its ends must be on ground it can climb too.
          relax: key === 'track' ? 0 : LINK_TUNING.relax,
          greed: LINK_TUNING.greed,
          anyGrade: c === classes.length,
          factor,
          extra,
          water,
        });
      r = routeAs(ROUTE_CLASSES[key]);
      if (r && checked && c < classes.length) {
        const { limit, maxOver } = LINK_TUNING.deficit;
        const g = ROUTE_CLASSES[key].maxGrade * GRADE_HOLD;
        if (pieceDeficit(r, height, g) > limit) {
          expansions += r.expansions;
          if (!first) deficitPieces++;
          first ??= { r, c };
          const again =
            maxOver < ROUTE_CLASSES[key].maxOver
              ? routeAs({ ...ROUTE_CLASSES[key], maxOver })
              : null;
          if (again) expansions += again.expansions;
          r = again && pieceDeficit(again, height, g) <= limit ? again : null;
          if (r) {
            code = CLASS_KEYS.indexOf(key);
            if (c > 0) fellBack++;
            deficitRoutes++;
          }
          continue;
        }
      }
      if (!r) continue;
      expansions += r.expansions;
      code = CLASS_KEYS.indexOf(key);
      isForced = c === classes.length;
      if (isForced) forced++;
      else if (c > 0) fellBack++;
      if (first) deficitRoutes++;
    }
    if (!r && first) {
      // Nothing came within the limit: the first route stands.
      r = first.r;
      code = CLASS_KEYS.indexOf(classes[first.c]!);
      if (first.c > 0) fellBack++;
    }
    if (r && rivers)
      for (let i = 1; i < r.plane.length; i++) {
        const [x0, y0] = r.plane[i - 1]!;
        const [x1, y1] = r.plane[i]!;
        // Every river the clockplified path crosses between these corners.
        let from = 0;
        for (;;) {
          const fx = x0 + (x1 - x0) * from;
          const fy = y0 + (y1 - y0) * from;
          const cr = crossAlong(rivers, fx, fy, x1, y1);
          if (!cr) break;
          const t = from + (1 - from) * cr.t;
          routedCrossings.push({
            river: cr.river,
            at: frame.toSphere(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t),
            width: cr.width,
          });
          from = t + 1e-6;
          if (from >= 1) break;
        }
      }
    const piece = r ? r.vertices : [a, b];
    if (!r) {
      code = UNROUTED;
      unrouted++;
    }
    for (let i = 1; i < piece.length; i++) {
      verts.push(piece[i]!);
      vcls.push(code);
      vforced.push(isForced);
    }
  }
  if (verts.length < 2) {
    verts.push(anchors[anchors.length - 1]!);
    vcls.push(vcls[0]!);
    vforced.push(false);
  }
  // 2. The plan: round each corner in a frame at it, then resample.
  const minRadius = (code: number) =>
    code === UNROUTED ? 0 : ROUTE_CLASSES[CLASS_KEYS[code]!].minRadius;
  const dense: Vec3d[] = [verts[0]!];
  const dcls: number[] = [vcls[1]!];
  const dforced: boolean[] = [vforced[1]!];
  let used = 0;
  let violations = 0;
  const isTrack = isCartWay(task.network);
  const step = isTrack ? LINK_TUNING.track.step : LINK_TUNING.step;
  for (let i = 1; i + 1 < verts.length; i++) {
    const frame = gnomonic(verts[i]!, radius);
    const r = Math.min(minRadius(vcls[i]!), minRadius(vcls[i + 1]!));
    const before = frame.toPlane(verts[i - 1]!);
    const after = frame.toPlane(verts[i + 1]!);
    const c =
      r > 0
        ? roundCorner(before, [0, 0], after, isTrack ? softRadius(before, after, r) : r, used, step)
        : null;
    if (!c) {
      dense.push(verts[i]!);
      dcls.push(vcls[i + 1]!);
      dforced.push(vforced[i + 1]!);
      used = 0;
      continue;
    }
    // The tangent point ends the straight into the corner; the arc takes the next straight's class.
    dense.push(frame.toSphere(c.points[0]![0], c.points[0]![1]));
    dcls.push(vcls[i]!);
    dforced.push(vforced[i]!);
    for (let k = 1; k < c.points.length; k++) {
      dense.push(frame.toSphere(c.points[k]![0], c.points[k]![1]));
      dcls.push(vcls[i + 1]!);
      dforced.push(vforced[i + 1]!);
    }
    if (c.violation !== null && c.violation < r) violations++;
    used = c.tangent;
  }
  dense.push(verts[verts.length - 1]!);
  dcls.push(vcls[vcls.length - 1]!);
  dforced.push(vforced[vforced.length - 1]!);
  // Resample every `step` m (chords: under a millimeter short of the arc at these lengths).
  const s0 = [0];
  for (let i = 1; i < dense.length; i++)
    s0.push(s0[i - 1]! + dense[i]!.distanceTo(dense[i - 1]!) * radius);
  const total = s0[s0.length - 1]!;
  const n = Math.max(1, Math.ceil(total / step));
  const points: Vec3d[] = [];
  const s: number[] = [];
  const cls: number[] = [];
  const forcedAt: boolean[] = [];
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const sk = (k / n) * total;
    while (j < dense.length - 2 && s0[j + 1]! < sk) j++;
    const span = s0[j + 1]! - s0[j]!;
    const f = span > 0 ? Math.min(1, Math.max(0, (sk - s0[j]!) / span)) : 0;
    const a = dense[j]!;
    const b = dense[j + 1]!;
    points.push(
      new Vec3d(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f).normalize(),
    );
    s.push(sk);
    cls.push(dcls[j + 1]!);
    forcedAt.push(dforced[j + 1]!);
  }
  // 2b. Roads that wind wander a little off the routed line, and none runs in a river (banks.ts).
  const isRoad = task.network === NETWORK.Road;
  const keyAt = (i: number): ClassKey => (cls[i] === UNROUTED ? task.cls : CLASS_KEYS[cls[i]!]!);
  const bed = (i: number): number => FORMATION_HALF_WIDTH[keyAt(i)];
  if (G.seed !== undefined) {
    const bends = townBends(points, s, cls, routedCrossings, G, task, radius);
    wander(points, s, cls, routedCrossings, G, task, radius, isRoad ? banks : null);
    bends?.(points);
  }
  const moved = isRoad && keepOffBanks(points, s, bed, routedCrossings, banks, height, radius);
  if (G.seed !== undefined || moved)
    for (let i = 1; i < points.length; i++)
      s[i] = s[i - 1]! + points[i]!.distanceTo(points[i - 1]!) * radius;
  // 3. The ground along the line, and the rivers it bridges with their decks.
  const ground = points.map((p) => height(p));
  const crossings: PlannedCrossing[] = [];
  if (G.rivers)
    for (const rc of routedCrossings) {
      const found = crossingOnPlan(points, s, rc.river, rc.at, G.rivers, radius);
      if (!found) continue;
      // Two pieces can report one crossing at their shared anchor.
      if (crossings.some((c) => Math.abs(c.record[0]! - found.s) < 1)) continue;
      const key = keyAt(found.i);
      const half = 0.5 * found.span;
      const sAt = (target: number) => {
        let k = found.i;
        while (k > 0 && s[k]! > target) k--;
        while (k + 1 < s.length && s[k + 1]! <= target) k++;
        return k;
      };
      let lo = sAt(found.s - half);
      let hi = Math.min(points.length - 1, sAt(found.s + half) + 1);
      let span = found.span;
      if (isRoad) {
        // Oblique or along a bend, the deck runs on until the bed is on the bank.
        const dry = (i: number, way: 1 | -1): number => {
          for (
            let k = i;
            s[k] !== undefined && Math.abs(s[k]! - s[i]!) <= BANK_TUNING.deck;
            k += way
          )
            if ((banks.at(points[k]!)?.edge ?? Infinity) >= bed(k)) return k;
          return i;
        };
        const ends = [dry(lo, -1), dry(hi, 1)] as const;
        if (ends[0] < lo || ends[1] > hi) span = Math.max(span, s[ends[1]]! - s[ends[0]]!);
        [lo, hi] = ends;
      }
      const water = riverSurface(G.rivers, rc.river, found.u);
      const clearance = CROSSING_TUNING.clearance[key];
      const { deck, surface } = crossingDeck(ground, lo, hi, water, clearance);
      crossings.push({
        lo,
        hi,
        deck,
        water,
        clearance,
        record: [
          found.s,
          found.point.x,
          found.point.y,
          found.point.z,
          G.rivers.ids[rc.river]!,
          found.width,
          span,
          deck,
          found.sin,
          deck - surface,
        ],
      });
    }
  const water = isRoad && !banks.empty ? waterBeside(points, banks) : undefined;
  // Every third sample (24 m) tells the hills of a line.
  const hill = isTrack
    ? points.reduce((m, p, i) => (i % 3 ? m : Math.max(m, hillAt(p, height, radius))), 0)
    : undefined;
  const flat = new Float64Array(points.length * 3);
  points.forEach((p, i) => flat.set([p.x, p.y, p.z], i * 3));
  return {
    id: task.id,
    network: task.network,
    line: task.line,
    points: flat,
    s: Float64Array.from(s),
    ground: Float64Array.from(ground),
    cls: Uint8Array.from(cls),
    forced: Uint8Array.from(forcedAt, (f) => (f ? 1 : 0)),
    ...(water?.some((w) => w > -Infinity) ? { water } : {}),
    crossings,
    fellBack,
    forcedPieces: forced,
    deficitPieces,
    rerouted: deficitRoutes,
    unrouted,
    violations,
    expansions,
    hill,
    ...(task.towns ? { towns: task.towns } : {}),
  };
}

/**
 * The radius (m) a track's corner at the origin between `a` and `c` is rounded by (WP-2.191a): as
 * wide as cuts at most `cut` m off the corner, up to `soft`, and never under the class's `least`. A
 * slight bend is a long one, and a hairpin stays on the slope it was routed on.
 */
function softRadius(
  a: readonly [number, number],
  c: readonly [number, number],
  least: number,
): number {
  const { soft, cut } = LINK_TUNING.track;
  const la = exact.hypot(a[0], a[1]);
  const lc = exact.hypot(c[0], c[1]);
  if (la <= 0 || lc <= 0) return least;
  // The cosine of half the turn, from the straights' directions out of the corner.
  const between = (a[0] * c[0] + a[1] * c[1]) / (la * lc);
  const half = Math.sqrt(Math.max(0, (1 - between) / 2));
  return Math.max(least, half < 1e-6 ? least : Math.min(soft, (cut * half) / (1 - half + 1e-9)));
}

/**
 * A crossing's deck over `ground`'s samples `lo` to `hi`: the river's surface `water` (or the
 * lowest ground there, where the river has none) plus `clearance`, or 1 m over the higher
 * bank, whichever is higher; and the surface it stands over.
 *
 * With `drawn` (the river's width, and the level of a lake drawn over the span or null),
 * `ground` is the drawn ground (WP-2.111, D-666): the river index's surface follows the global
 * grid and can stand far above the drawn valley (D-660, 156 m at seed 1983's `arches-a`), so the
 * water is taken as at most the lowest drawn ground under the span plus the carved channel's
 * depth (`channelDepth`) and `CROSSING_TUNING.waterSlack`, and at least the drawn lake's level.
 * Where the river draws in its channel the index's surface lies within that and stands.
 */
export function crossingDeck(
  ground: ArrayLike<number>,
  lo: number,
  hi: number,
  water: number | null,
  clearance: number,
  drawn?: { width: number; lake: number | null },
): { deck: number; surface: number } {
  const banks = Math.max(ground[lo]!, ground[hi]!);
  let floor = Infinity;
  for (let k = lo; k <= hi; k++) floor = Math.min(floor, ground[k]!);
  let surface = water ?? floor;
  if (drawn) {
    if (water !== null)
      surface = Math.min(water, floor + channelDepth(drawn.width) + CROSSING_TUNING.waterSlack);
    if (drawn.lake !== null) surface = Math.max(surface, drawn.lake);
  }
  return { deck: Math.max(surface + clearance, banks + 1), surface };
}

/**
 * The profile of an unrouted piece: it follows the ground (D-102), as the trail does, at
 * any grade, and carries no corridor.
 */
export const FOLLOW_FIGURES: RoadKindFigures = { ...ROAD_KINDS.trail, name: 'unrouted' };

/**
 * The profile as it was before WP-2.93 (moving averages, D-104's steep tunnels, D-457's
 * short bores): `tests/helpers/legacyProfile.ts` provides it for the tools' before and after.
 */
export interface LegacyProfile {
  steepTunnelProfile: (
    ground: readonly number[],
    s: readonly number[],
    classGrade: readonly number[],
    limits: (i: number) => EarthworkLimits | null,
    opts: { startZ?: number; endZ?: number },
  ) => { design: number[]; grade: number[] };
  openShortBores: (structure: Structure[], s: readonly number[]) => void;
}

/** What the organic roads ask of a link's profile (WP-2.104a, organicRoads.ts). */
export interface ProfileOrganic {
  /** Receives the structure per plan point (before thinning), for the wobble's pins. */
  structure?: { value: Uint8Array | null };
}

/** A class code's key, or null for an unrouted piece. */
export function classOfCode(c: number): ClassKey | null {
  return c === UNROUTED ? null : (CLASS_KEYS[c] ?? null);
}

/**
 * The profile, the bridges and the structures of a planned link (P-042's stages 2 and 3),
 * thinned for storage. Pure: a function of the plan alone (and of `legacy`, the old
 * profile, for the tools).
 */
export function profileLink(
  plan: LinkPlan,
  radius: number,
  legacy: LegacyProfile | null = null,
  organic: ProfileOrganic | null = null,
): AlignedLink {
  const t0 = performance.now();
  const n = plan.s.length;
  const points: Vec3d[] = [];
  for (let i = 0; i < n; i++)
    points.push(new Vec3d(plan.points[i * 3]!, plan.points[i * 3 + 1]!, plan.points[i * 3 + 2]!));
  const s = Array.from(plan.s);
  const ground = Array.from(plan.ground);
  const cls = Array.from(plan.cls);
  const forcedAt = Array.from(plan.forced, (f) => f === 1);
  const key = (c: number) => (c === UNROUTED ? null : CLASS_KEYS[c]!);
  // An unrouted piece follows the ground (D-102); every routed piece, forced ones
  // included, keeps its class's grade in the open (D-472).
  const classGrade = cls.map((c) => {
    const k = key(c);
    return k ? ROUTE_CLASSES[k].maxGrade : FOLLOW_GROUND;
  });
  const limits = cls.map((c) => {
    const k = key(c);
    return k ? EARTHWORK_LIMITS[k] : null;
  });
  // A forced piece's cut threshold eases by how far the ground's climb ahead, either way
  // along the line (WP-2.91), passes its class's grade, from TUNNEL_CUT at the bound to
  // TUNNEL_SOON_FLOOR at TUNNEL_GRADE, so the bore is born where the road would leave its
  // class and the climb goes under the hill (D-472).
  const climb = steepestAhead(ground, s, TUNNEL_SOON_WINDOW);
  const cut = classGrade.map((g, i) => {
    const base = limits[i]?.tunnelCut ?? Infinity;
    return forcedAt[i] && base === TUNNEL_CUT ? easedTunnelCut(climb[i]!, g) : base;
  });
  const ends = { startZ: ground[0], endZ: ground[ground.length - 1] };
  let design: number[];
  let grade: number[];
  let tunnel: Uint8Array | null = null;
  if (legacy) {
    // Inside a tunnel the profile may climb at TUNNEL_GRADE whatever the class (D-104).
    ({ design, grade } = legacy.steepTunnelProfile(
      ground,
      s,
      classGrade,
      (i) => (cls[i] === UNROUTED ? null : { tunnelCut: cut[i]!, archFill: ARCH_FILL }),
      ends,
    ));
  } else {
    // The profile optimization with its bores and gorges (WP-2.93).
    const main = CLASS_KEYS.indexOf('main');
    const lp = linkProfile({
      ground,
      s,
      // The bound held a little under the class's maximum: the record keeps fewer points than
      // the plan, and its chords across a bend are shorter than the plan's arc (D-552).
      grade: classGrade.map((g) => (g === FOLLOW_GROUND ? g : g * GRADE_HOLD)),
      figures: cls.map((c) => {
        const k = key(c);
        return k ? ROAD_KINDS[ROUTE_CLASSES[k].kind] : FOLLOW_FIGURES;
      }),
      tunnelCut: cut,
      crown: cls.map((c) => crownHeight(boreHalfWidth(c === main))),
      floor: plan.water?.map((level, i) => ground[i]! + fillOver(level - ground[i]!)),
      ...ends,
    });
    ({ design, grade, tunnel } = lp);
  }
  // Bridges: the crossings the pieces made, with their decks.
  const bridge = new Uint8Array(n);
  const crossings: number[] = [];
  for (const c of plan.crossings) {
    const { lo, hi, deck } = c;
    for (let k = lo; k <= hi; k++) {
      design[k] = Math.max(design[k]!, deck);
      bridge[k] = 1;
    }
    // The approaches climb to the deck within the grade, on an embankment.
    for (let k = hi + 1; k < n; k++) {
      const z = design[k - 1]! - grade[k]! * (s[k]! - s[k - 1]!);
      if (design[k]! >= z) break;
      design[k] = z;
    }
    for (let k = lo - 1; k >= 0; k--) {
      const z = design[k + 1]! - grade[k]! * (s[k + 1]! - s[k]!);
      if (design[k]! >= z) break;
      design[k] = z;
    }
    crossings.push(...c.record);
  }
  const structure = design.map((z, i): Structure => {
    const c = cls[i]!;
    if (bridge[i]) return STRUCTURE.Bridge;
    if (c === UNROUTED) return STRUCTURE.Corridor;
    if (legacy) return structureAt(z, ground[i]!, { tunnelCut: cut[i]!, archFill: ARCH_FILL });
    // The profile's bores; elsewhere a fill past the class's arch threshold stands on arches.
    if (tunnel![i]) return STRUCTURE.Tunnel;
    return structureAt(z, ground[i]!, { tunnelCut: Infinity, archFill: limits[i]!.archFill });
  });
  if (legacy) {
    // Bores too short to be worth their portals open as cuttings (D-457); then the join
    // takes a demoted stretch back where a deep cleft parts longer bores.
    legacy.openShortBores(structure, s);
    // Tunnels a short, deep cutting would part are one.
    joinTunnels(structure, s, design, ground);
  }
  underSea(structure, ground, design);
  if (organic?.structure) organic.structure.value = Uint8Array.from(structure);
  const profileMs = performance.now() - t0;
  // 4. Thin for storage.
  const keep = thin(
    points,
    s,
    design,
    (i) => structure[i] !== structure[i - 1] || cls[i] !== cls[i - 1],
    radius,
    LINK_TUNING.tolerance,
    plan.towns && inTowns(s, plan.towns),
  );
  const m = keep.length;
  const out: AlignedLink = {
    id: plan.id,
    network: plan.network,
    line: plan.line,
    points: new Float64Array(m * 3),
    design: new Float32Array(m),
    ground: new Float32Array(m),
    structure: new Uint8Array(m),
    cls: new Uint8Array(m),
    fellBack: plan.fellBack,
    forced: plan.forcedPieces,
    unrouted: plan.unrouted,
    violations: plan.violations,
    expansions: plan.expansions,
    length: s[s.length - 1]!,
    crossings: sortCrossings(crossings),
    profileMs,
  };
  keep.forEach((i, k) => {
    out.points[k * 3] = points[i]!.x;
    out.points[k * 3 + 1] = points[i]!.y;
    out.points[k * 3 + 2] = points[i]!.z;
    out.design[k] = design[i]!;
    out.ground[k] = ground[i]!;
    out.structure[k] = structure[i]!;
    out.cls[k] = cls[i]!;
  });
  return out;
}

/**
 * The stored form of a planned footpath, game trail (WP-2.6) or track (WP-2.191a): it edits no
 * ground (D-066, D-1220), so there is no profile to design — its design is the ground it
 * follows, thinned for storage like any link. The one structure a path makes is
 * a footpath's footbridge over a stream wider than the ford width
 * (`CROSSING_TUNING.fordWidth`, P-016): its span keeps the Bridge code the
 * record's bridges use and the deck the plan gave it. A footpath wades the
 * narrower streams on stepping stones and a trail wades them all; every
 * crossing stays in the record — its width tells a ford from a footbridge.
 */

/**
 * The highest a rope footbridge's deck stands over the banks it anchors to (m). The
 * plan's deck comes from the crossing's priced water, which can sit far above the
 * carved channel where the river's two-point profile disagrees with the ground
 * (D-583); a rope bridge's ends are posts on the banks, so its deck is held to this
 * over the highest ground it spans whatever the water says.
 */
export const FOOTBRIDGE_LIFT = 2;

export function pathLink(plan: LinkPlan, radius: number): AlignedLink {
  const t0 = performance.now();
  const n = plan.s.length;
  const points: Vec3d[] = [];
  for (let i = 0; i < n; i++)
    points.push(new Vec3d(plan.points[i * 3]!, plan.points[i * 3 + 1]!, plan.points[i * 3 + 2]!));
  // The first sample always carries the link's own class (unrouted pieces keep
  // it at their start anchor), so a footpath's bridges are told from a trail's fords.
  // A track's cart fords what a footpath wades and takes the same footbridge over wider water (D-1220).
  // Nothing carries an old way over its rivers any more.
  const isTrack = isCartWay(plan.network);
  const bridged = plan.network === NETWORK.Track || plan.cls[0] === CLASS_KEYS.indexOf('footpath');
  const design = Array.from(plan.ground);
  const bridge = new Uint8Array(n);
  const crossings: number[] = [];
  for (const c of plan.crossings) {
    crossings.push(...c.record);
    if (bridged && c.record[5]! > CROSSING_TUNING.fordWidth) {
      let banks = -Infinity;
      for (let k = c.lo; k <= c.hi; k++) banks = Math.max(banks, plan.ground[k]!);
      const deck = Math.min(c.deck, banks + FOOTBRIDGE_LIFT);
      for (let k = c.lo; k <= c.hi; k++) {
        design[k] = Math.max(design[k]!, deck);
        bridge[k] = 1;
      }
    }
  }
  const structure = Array.from(bridge, (b): Structure =>
    b ? STRUCTURE.Bridge : STRUCTURE.Corridor,
  );
  underSea(structure, plan.ground, design);
  const profileMs = performance.now() - t0;
  // Thin for storage, as a road's profile is.
  const keep = thin(
    points,
    Array.from(plan.s),
    design,
    (i) => structure[i] !== structure[i - 1] || plan.cls[i] !== plan.cls[i - 1],
    radius,
    isTrack ? LINK_TUNING.track : LINK_TUNING.tolerance,
  );
  const m = keep.length;
  const out: AlignedLink = {
    id: plan.id,
    network: plan.network,
    line: plan.line,
    points: new Float64Array(m * 3),
    design: new Float32Array(m),
    ground: new Float32Array(m),
    structure: new Uint8Array(m),
    cls: new Uint8Array(m),
    fellBack: plan.fellBack,
    forced: plan.forcedPieces,
    unrouted: plan.unrouted,
    violations: plan.violations,
    expansions: plan.expansions,
    length: plan.s[n - 1]!,
    crossings: sortCrossings(crossings),
    profileMs,
  };
  keep.forEach((i, k) => {
    out.points[k * 3] = points[i]!.x;
    out.points[k * 3 + 1] = points[i]!.y;
    out.points[k * 3 + 2] = points[i]!.z;
    out.design[k] = design[i]!;
    out.ground[k] = plan.ground[i]!;
    out.structure[k] = structure[i]!;
    out.cls[k] = plan.cls[i]!;
  });
  return out;
}

/**
 * Indices of the samples kept (see the module comment): both ends, every `hard`
 * index and the one before it, and as few others as the tolerances allow.
 */
export function thin(
  points: readonly Vec3d[],
  s: readonly number[],
  z: readonly number[],
  hard: (i: number) => boolean,
  radius: number,
  { plan, profile }: { plan: number; profile: number } = LINK_TUNING.tolerance,
  /** The plan's own tolerance at a point, where it is another. */
  planAt: (i: number) => number = () => plan,
): number[] {
  const n = points.length;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  for (let i = 1; i < n; i++)
    if (hard(i)) {
      keep[i] = 1;
      keep[i - 1] = 1;
    }
  const normal = new Vec3d();
  const stack: [number, number][] = [];
  let a = 0;
  for (let b = 1; b < n; b++) {
    if (!keep[b]) continue;
    stack.push([a, b]);
    a = b;
  }
  while (stack.length) {
    const [i0, i1] = stack.pop()!;
    if (i1 - i0 < 2) continue;
    const pa = points[i0]!;
    const pb = points[i1]!;
    normal.copy(pa).cross(pb);
    const nl = normal.length();
    const span = s[i1]! - s[i0]!;
    let worst = 0;
    let at = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const across = nl > 0 ? (Math.abs(points[i]!.dot(normal)) / nl) * radius : 0;
      const t = span > 0 ? (s[i]! - s[i0]!) / span : 0;
      const dz = Math.abs(z[i]! - (z[i0]! + (z[i1]! - z[i0]!) * t));
      const e = Math.max(across / planAt(i), dz / profile);
      if (e > worst) {
        worst = e;
        at = i;
      }
    }
    if (span > CORRIDOR_MAX_SEGMENT && worst <= 1) at = (i0 + i1) >> 1;
    if (at >= 0 && (worst > 1 || span > CORRIDOR_MAX_SEGMENT)) {
      keep[at] = 1;
      stack.push([i0, at], [at, i1]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

/** The first crossing from (x0, y0) toward (x1, y1), split into moves of at most a bucket. */
function crossAlong(rivers: PlaneRivers, x0: number, y0: number, x1: number, y1: number) {
  const L = exact.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.ceil(L / (0.5 * CROSSING_TUNING.cell)));
  for (let k = 0; k < n; k++) {
    const ax = x0 + ((x1 - x0) * k) / n;
    const ay = y0 + ((y1 - y0) * k) / n;
    const bx = x0 + ((x1 - x0) * (k + 1)) / n;
    const by = y0 + ((y1 - y0) * (k + 1)) / n;
    const c = rivers.crossing(ax, ay, bx, by);
    if (c) return { ...c, t: (k + c.t) / n };
  }
  return null;
}

/**
 * Where the plan crosses task river `river` near `at`: the sample before it, the
 * arc length and point of the crossing, where along the river, its width, |sin|
 * and span. Searches the plan within 800 m of `at`, against that river segment
 * and its neighbors in the task's list; null if the plan no longer crosses there.
 */
function crossingOnPlan(
  points: readonly Vec3d[],
  s: readonly number[],
  river: number,
  at: Readonly<Vec3d>,
  rivers: TaskRivers,
  radius: number,
) {
  const frame = gnomonic(at, radius);
  const near = exact.cos(800 / radius);
  const d = rivers.data;
  const F = TASK_RIVER_FIELDS;
  let best: {
    i: number;
    s: number;
    point: Vec3d;
    u: number;
    width: number;
    sin: number;
    span: number;
    dist: number;
  } | null = null;
  const ra = new Vec3d();
  const rb = new Vec3d();
  for (const q of [river - 1, river, river + 1]) {
    if (q < 0 || q >= rivers.ids.length) continue;
    // Neighbors in the list only count if they continue the same river.
    if (q !== river && Math.abs(rivers.ids[q]! - rivers.ids[river]!) !== 1) continue;
    ra.set(d[q * F]!, d[q * F + 1]!, d[q * F + 2]!);
    rb.set(d[q * F + 3]!, d[q * F + 4]!, d[q * F + 5]!);
    const [ax, ay] = frame.toPlane(ra);
    const [bx, by] = frame.toPlane(rb);
    const ex = bx - ax;
    const ey = by - ay;
    let prev: [number, number] | null = null;
    for (let i = 0; i < points.length; i++) {
      if (points[i]!.dot(at) < near) {
        prev = null;
        continue;
      }
      const cur = frame.toPlane(points[i]!);
      if (prev && i > 0) {
        const mx = cur[0] - prev[0];
        const my = cur[1] - prev[1];
        const den = mx * ey - my * ex;
        if (den !== 0) {
          const qx = ax - prev[0];
          const qy = ay - prev[1];
          const t = (qx * ey - qy * ex) / den;
          const u = (qx * my - qy * mx) / den;
          if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
            const px = prev[0] + mx * t;
            const py = prev[1] + my * t;
            const dist = exact.hypot(px, py);
            if (!best || dist < best.dist) {
              const width = d[q * F + 6]! + (d[q * F + 7]! - d[q * F + 6]!) * u;
              const sin = Math.abs(den) / (exact.hypot(mx, my) * exact.hypot(ex, ey));
              best = {
                i: i - 1,
                s: s[i - 1]! + (s[i]! - s[i - 1]!) * t,
                point: frame.toSphere(px, py),
                u,
                width,
                sin,
                span: spanOf(width, sin),
                dist,
              };
            }
          }
        }
      }
      prev = cur;
    }
  }
  return best;
}

/** Crossing records sorted by arc length. */
function sortCrossings(flat: number[]): Float64Array {
  const recs: number[][] = [];
  for (let i = 0; i < flat.length; i += CROSSING_FIELDS)
    recs.push(flat.slice(i, i + CROSSING_FIELDS));
  recs.sort((a, b) => a[0]! - b[0]!);
  return Float64Array.from(recs.flat());
}

/** The plan's tolerance along a road of arc lengths `s` that reaches `towns` m into its settlements. */
function inTowns(s: readonly number[], towns: readonly [number, number]): (i: number) => number {
  const total = s[s.length - 1]!;
  const reach = towns.map((t) => (t > 0 ? t + TOWN_BEND.past : -1));
  return (i) =>
    s[i]! < reach[0]! || total - s[i]! < reach[1]! ? TOWN_BEND.plan : LINK_TUNING.tolerance.plan;
}

/** The routed line's radius of curvature at each point (m), from the turn over its neighbors. */
function bendRadii(points: readonly Vec3d[], radius: number): Float64Array {
  const n = points.length;
  const bend = new Float64Array(n).fill(Infinity);
  for (let i = 1; i + 1 < n; i++) {
    const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!];
    const [ux, uy, uz] = [b.x - a.x, b.y - a.y, b.z - a.z];
    const [vx, vy, vz] = [c.x - b.x, c.y - b.y, c.z - b.z];
    const [lu, lv] = [exact.hypot(ux, uy, uz), exact.hypot(vx, vy, vz)];
    const turn = exact.acos(Math.min(1, (ux * vx + uy * vy + uz * vz) / (lu * lv)));
    if (turn > 1e-9) bend[i] = (((lu + lv) / 2) * radius) / turn;
  }
  return bend;
}

/**
 * The bends of a road in the settlements at its ends (`TOWN_BEND`), as a shift to apply to the
 * plan once it has wandered; null where there is none. It keeps off the middle, where the ways
 * meet, off river crossings and open water, and off curves the routed line has already.
 */
function townBends(
  points: readonly Vec3d[],
  s: readonly number[],
  cls: readonly number[],
  crossings: readonly { at: Vec3d }[],
  G: AlignGround,
  task: LinkTask,
  radius: number,
): ((plan: Vec3d[]) => void) | null {
  const T = TOWN_BEND;
  const n = points.length;
  if (!task.towns || n < 5 || Math.max(...task.towns) <= 0) return null;
  const total = s[n - 1]!;
  const root = rng(G.seed!, 'alignment').fork(`bend/${task.network}/${task.line}`);
  const ends = task.towns.map((reach, e) => {
    const r = root.fork(e === 0 ? 'from' : 'to');
    const city = smooth(T.of[0], T.of[1], reach);
    const wave = r.range(T.wave[0], T.wave[1]) * (1 + (T.wide - 1) * city);
    return {
      // No farther than the link's middle, where the other end's begin.
      reach: Math.min(reach, 0.5 * total - T.past),
      amp: T.amp[0] + (T.amp[1] - T.amp[0]) * city,
      k: [(2 * Math.PI) / wave, (2 * Math.PI) / (T.second * wave)] as const,
      phase: [r.range(0, 2 * Math.PI), r.range(0, 2 * Math.PI)] as const,
    };
  });
  const radii = bendRadii(points, radius);
  const mask = new Float64Array(n);
  const off = new Float64Array(n);
  let any = false;
  for (let i = 0; i < n; i++) {
    const e = s[i]! <= 0.5 * total ? 0 : 1;
    const t = ends[e]!;
    const d = e === 0 ? s[i]! : total - s[i]!;
    if (t.reach <= T.from[1] || d > t.reach + T.past || cls[i] === UNROUTED) continue;
    const tight = ROUTE_CLASSES[CLASS_KEYS[cls[i]!]!].minRadius;
    const curve = t.amp * (t.k[0] * t.k[0] + T.less * t.k[1] * t.k[1]);
    const spare = 1 / (T.spare * tight) - curve;
    let m = smooth(T.from[0], T.from[1], d) * (1 - smooth(t.reach, t.reach + T.past, d));
    if (spare <= 0) m = 0;
    for (const c of crossings)
      m = Math.min(m, smooth(T.crossing[0], T.crossing[1], c.at.distanceTo(points[i]!) * radius));
    let room = 1;
    for (let way = -1; way <= 1 && m > 0; way += 2)
      for (let j = i; j >= 0 && j < n && Math.abs(s[j]! - s[i]!) <= T.reach; j += way) {
        room = Math.min(room, smooth(1, 2, radii[j]! * spare));
        if (G.cover && G.cover(points[j]!) & COVER_WATER) room = 0;
      }
    m *= room;
    mask[i] = m;
    any ||= m > 0;
    off[i] =
      t.amp * (exact.sin(t.k[0] * d + t.phase[0]) + T.less * exact.sin(t.k[1] * d + t.phase[1]));
  }
  if (!any) return null;
  const half = Math.max(1, Math.round(T.smooth / Math.max(1, s[1]! - s[0]!)));
  const even = mask.map((_, i) => {
    let sum = 0;
    for (let j = i - half; j <= i + half; j++) sum += mask[Math.min(n - 1, Math.max(0, j))]!;
    return sum / (2 * half + 1);
  });
  return (plan) => {
    const moved = plan.map((q, i) => {
      if (i === 0 || i === n - 1 || even[i]! <= 0) return q;
      const [a, b] = [plan[i - 1]!, plan[i + 1]!];
      const across = new Vec3d(b.x - a.x, b.y - a.y, b.z - a.z).cross(q).normalize();
      const m = (even[i]! * off[i]!) / radius;
      return new Vec3d(q.x + m * across.x, q.y + m * across.y, q.z + m * across.z).normalize();
    });
    moved.forEach((q, i) => (plan[i] = q));
  };
}

/**
 * Displaces the plan sideways by a seeded noise per link (WANDER_TUNING), faded
 * at the link's ends, near river crossings (bridges stay square), on side slopes
 * (the routed shelf stays where the slope put it) and where it would go into
 * open water or, a road's, over a bank of `banks` (a river would part it from its line), and where
 * the routed line already curves (WANDER_FADE.curve): a shift wider
 * than a curve's radius folds the line into a loop or a cusp (Niklas, 2026-11-30, after
 * WP-2.2b's larger wander), and the router's own curves wind enough. The fade is smoothed
 * over WANDER_FADE.smooth m, so it bends nothing sharply.
 */
function wander(
  points: Vec3d[],
  s: readonly number[],
  cls: readonly number[],
  crossings: readonly { at: Vec3d }[],
  G: AlignGround,
  task: LinkTask,
  radius: number,
  banks: Banks | null,
): void {
  const n = points.length;
  if (n < 3) return;
  const total = s[n - 1]!;
  const r = rng(G.seed!, 'alignment').fork(`wander/${task.network}/${task.line}`);
  // Two octaves of 1D gradient noise, by arc length over the class's wavelength.
  const grads = Array.from({ length: 3 }, () =>
    Float64Array.from({ length: Math.ceil(total / 200) + 4 }, () => r.range(-1, 1)),
  );
  const noise1 = (g: Float64Array, x: number) => {
    const i = Math.floor(x);
    const f = x - i;
    const a = g[i % g.length]! * f;
    const b = g[(i + 1) % g.length]! * (f - 1);
    const t = f * f * (3 - 2 * f);
    return 2 * (a + (b - a) * t);
  };
  const normal = (i: number, out: Vec3d) => {
    const a = points[Math.max(0, i - 1)]!;
    const b = points[Math.min(n - 1, i + 1)]!;
    return out
      .set(b.x - a.x, b.y - a.y, b.z - a.z)
      .cross(points[i]!)
      .normalize();
  };
  const nrm = new Vec3d();
  const q = new Vec3d();
  const side = (p: Readonly<Vec3d>, d: Readonly<Vec3d>, m: number) =>
    q.set(p.x + (d.x * m) / radius, p.y + (d.y * m) / radius, p.z + (d.z * m) / radius).normalize();
  // The routed line's radius of curvature at each point (m), from the turn over its
  // neighbors, and its least within WANDER_FADE.curveReach m either way.
  const bend = new Float64Array(n).fill(Infinity);
  for (let i = 1; i + 1 < n; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const c = points[i + 1]!;
    const u = q.set(b.x - a.x, b.y - a.y, b.z - a.z);
    const lu = u.length();
    const ux = u.x / lu;
    const uy = u.y / lu;
    const uz = u.z / lu;
    const vx = c.x - b.x;
    const vy = c.y - b.y;
    const vz = c.z - b.z;
    const lv = exact.hypot(vx, vy, vz);
    const turn = exact.acos(Math.min(1, (ux * vx + uy * vy + uz * vz) / lv));
    const len = ((lu + lv) / 2) * radius;
    bend[i] = turn > 1e-9 ? len / turn : Infinity;
  }
  const tightest = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let least = Infinity;
    for (let j = i; j >= 0 && s[i]! - s[j]! <= WANDER_FADE.curveReach; j--)
      least = Math.min(least, bend[j]!);
    for (let j = i + 1; j < n && s[j]! - s[i]! <= WANDER_FADE.curveReach; j++)
      least = Math.min(least, bend[j]!);
    tightest[i] = least;
  }
  // The mask: 1 where the road may wander.
  const mask = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const c = cls[i]!;
    const tw = c === UNROUTED ? null : WANDER_TUNING[CLASS_KEYS[c]!];
    const w = tw ? tw.amp + tw.long : 0;
    if (w === 0) continue;
    let m = smooth(0, WANDER_FADE.ends[CLASS_KEYS[c]!]!, Math.min(s[i]!, total - s[i]!));
    // Only on nearly straight routed line: off below `curve[0]` × the widest shift.
    m *= smooth(WANDER_FADE.curve[0] * w, WANDER_FADE.curve[1] * w, tightest[i]!);
    for (const cr of crossings)
      m = Math.min(m, smooth(150, WANDER_FADE.crossing, cr.at.distanceTo(points[i]!) * radius));
    if (m > 0) {
      normal(i, nrm);
      const hl = G.height(side(points[i]!, nrm, -60));
      const hr = G.height(side(points[i]!, nrm, 60));
      m *= Math.max(0, 1 - Math.abs(hr - hl) / 120 / WANDER_FADE.slope);
      if (m > 0 && G.cover) {
        if (G.cover(side(points[i]!, nrm, w)) & COVER_WATER) m = 0;
        else if (G.cover(side(points[i]!, nrm, -w)) & COVER_WATER) m = 0;
      }
    }
    mask[i] = m;
  }
  // The shift where nothing fades it (m).
  const shift = (i: number): number => {
    const t = cls[i] === UNROUTED ? null : WANDER_TUNING[CLASS_KEYS[cls[i]!]!];
    if (!t || t.amp + t.long === 0) return 0;
    const x = s[i]! / t.wave;
    return (
      t.amp * (noise1(grads[0]!, x) + 0.35 * noise1(grads[1]!, 2.3 * x)) +
      t.long * noise1(grads[2]!, s[i]! / t.longWave)
    );
  };
  const k = Math.max(1, Math.round(WANDER_FADE.smooth / Math.max(1, s[1]! - s[0]!)));
  // Where the shift would take a road onto or over a bank, none for the fade's length either way.
  if (banks && !banks.empty) {
    const over = points.map((p, i) => {
      if (mask[i]! <= 0) return false;
      const off = shift(i);
      normal(i, nrm);
      const steps = Math.ceil(Math.abs(off) / WANDER_FADE.bank);
      const own = banks.at(p)?.edge ?? Infinity;
      for (let j = 1; j <= steps; j++) {
        const b = banks.at(side(p, nrm, (off * j) / steps));
        if (b && b.edge < Math.min(own, bankClear(b.width))) return true;
      }
      return false;
    });
    over.forEach((o, i) => o && mask.fill(0, Math.max(0, i - k), i + k + 1));
  }
  // Smooth the mask (a running mean over the fade length), so it never kinks the line.
  const sm = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n + k; i++) {
    if (i < n) acc += mask[i]!;
    if (i - 2 * k - 1 >= 0) acc -= mask[i - 2 * k - 1]!;
    const c = i - k;
    if (c >= 0 && c < n) sm[c] = acc / (Math.min(n - 1, i) - Math.max(0, i - 2 * k) + 1);
  }
  const shifted: Vec3d[] = [];
  for (let i = 0; i < n; i++) {
    const off = sm[i]! * shift(i);
    if (off === 0 || i === 0 || i === n - 1) {
      shifted.push(points[i]!);
      continue;
    }
    normal(i, nrm);
    shifted.push(side(points[i]!, nrm, off).clone());
  }
  for (let i = 0; i < n; i++) points[i] = shifted[i]!;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
