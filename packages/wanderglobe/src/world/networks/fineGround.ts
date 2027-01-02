/**
 * The ground the profile reads (WP-2.93a, D-554): the router plans over the level-5 tiles'
 * relief (96 m samples, `tileHeights.ts`), but the profile and the structures read the ground
 * at the plan's points from the drawn ground before the edits — the finest baked data tiles
 * (level 6, 48 m samples) through Catmull-Rom and the render detail's default octaves
 * (`tileSurface.ts`), the ground the meshes draw at the finest levels — so cut and fill
 * balance on what is drawn. The detail's noise is the renderer's own
 * (`rng(seed, 'render-detail')`), read, never drawn from.
 *
 * `planGroundTiles` lists the data tiles under a plan's points; the stage synthesizes them on
 * the GPU (as it does the router's) and hands their heights to the worker, which reads the
 * plan's ground again (`regroundPlan`) before it designs the profile.
 */
import { directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import { Noise3 } from '../../core/noise';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import {
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
  tileForDirection,
  tileKey,
  tileKeyString,
} from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { drawnBaseHeightAt, drawnDetailOctaves } from '../tileSurface';
import type { TileHeights } from '../tileSurface';
import type { AlignedLink, LinkPlan } from './link';
import { classOfCode, crossingDeck, NETWORK, profileLink } from './link';
import { STRUCTURE } from './alignment';
import { applyOffsets, maskRuns, pinField, planPins, RAMP, wobbleOffsets } from './organicRoads';
import type { OrganicSwitches } from './organicRoads';
import { groundCover } from './tileHeights';

/**
 * The level of the data tiles the profile's ground reads: the finest baked, `MAX_BAKED_LEVEL`
 * (48 m samples; a test holds them equal, so the worker need not load the synthesizer).
 */
export const PROFILE_GROUND_LEVEL = 6;

/** The data tiles (level PROFILE_GROUND_LEVEL) under a plan's points (xyz interleaved). */
export function planGroundTiles(points: Float64Array): TileKey[] {
  const keys = new Map<string, TileKey>();
  const d = new Vec3d();
  let last = '';
  for (let i = 0; i < points.length; i += 3) {
    d.set(points[i]!, points[i + 1]!, points[i + 2]!);
    const k = tileForDirection(d, PROFILE_GROUND_LEVEL);
    const s = tileKeyString(k);
    if (s === last) continue;
    last = s;
    keys.set(s, k);
  }
  return [...keys.values()];
}

/** The render detail's noise of a world, as the renderer seeds it. */
export function renderDetailNoise(seed: WorldSeed): Noise3 {
  return new Noise3(rng(seed, 'render-detail'));
}

/**
 * The drawn ground before the edits at a unit direction, from data tiles by key string
 * (their heights, TILE_STRIDE² each); `missing` counts lookups outside the tiles given
 * (they read 0). `lambdas`, the render detail's octaves, are the drawn ground's by default;
 * none reads the data alone (the tools' comparison, D-560).
 */
export function drawnGroundSampler(
  tiles: ReadonlyMap<string, Float32Array>,
  radius: number,
  noise: Noise3,
  lambdas: readonly number[] = drawnDetailOctaves(radius),
): { height: (d: Readonly<Vec3d>) => number; missing: () => number } {
  let missing = 0;
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const size = 1 << PROFILE_GROUND_LEVEL;
  // The last tile read: consecutive points of a plan mostly share one (tileForDirection's key).
  let last: TileHeights | null = null;
  return {
    missing: () => missing,
    height(d) {
      directionToCubeFace(d, uv);
      const x = Math.min(size - 1, Math.max(0, Math.floor(uv.u * size)));
      const y = Math.min(size - 1, Math.max(0, Math.floor(uv.v * size)));
      if (!last || last.key.face !== uv.face || last.key.x !== x || last.key.y !== y) {
        const key = tileKey(uv.face, PROFILE_GROUND_LEVEL, x, y);
        const height = tiles.get(tileKeyString(key));
        if (!height) {
          missing++;
          return 0;
        }
        last = { key, height };
      }
      return drawnBaseHeightAt(last, uv, d, radius, lambdas, noise);
    },
  };
}

/**
 * A data tile as the profile's trip carries it: its heights (TILE_STRIDE²), and its lakes' levels
 * where a lake is drawn on it (WP-2.111): the drawn surface stands at a lake's level over its
 * bed, so a crossing's water is the lake's where one stands over the span.
 */
export interface DrawnTile {
  height: Float32Array;
  /** TILE_STRIDE² lake levels (m), the synthesizer's NO_LAKE where none; absent on a dry tile. */
  lake?: Float32Array;
  /**
   * TILE_STRIDE² cover bytes (`groundCover`), for the router (WP-2.112); the profile's trip
   * leaves them behind (`profileTile`).
   */
  cover?: Uint8Array;
}

/**
 * Lake levels at or under this are the synthesizer's NO_LAKE (−1e30, `tileSynth.ts`; a test
 * holds them apart): the worker reads them without loading the synthesizer.
 */
export const NO_LAKE_BELOW = -1e29;

/**
 * A synthesized data tile for the profile's trip: its heights, and its lakes where it has one;
 * with its packed materials, also the router's cover bytes (WP-2.112).
 */
export function drawnTileOf(t: {
  height: Float32Array;
  lake: Float32Array;
  material?: Uint32Array;
}): DrawnTile {
  const out: DrawnTile = t.lake.some((l) => l > NO_LAKE_BELOW)
    ? { height: t.height, lake: t.lake }
    : { height: t.height };
  if (t.material) out.cover = groundCover(t.material);
  return out;
}

/** A data tile as the profile's trip carries it: the router's cover bytes left behind. */
export function profileTile(t: DrawnTile): DrawnTile {
  return t.lake ? { height: t.height, lake: t.lake } : { height: t.height };
}

/**
 * The router's ground (WP-2.112, D-667, D-669): the roads choose their line over the drawn
 * ground's data before the edits, the level-6 data tiles under the search bands through
 * Catmull-Rom, without the render detail's octaves (`detail` false: with them the four seeds'
 * unwarranted valley bridges were more and the routing slower, D-669's study), so the plan's
 * ground is the profile's within the detail's few meters. The tools switch both; the app keeps
 * the defaults.
 */
export const ROUTER_GROUND = { drawn: true, detail: false };

/**
 * The router's ground over data tiles by key string: the drawn ground's height (with the render
 * detail when `detail`), the cover byte of the nearest sample of the same tiles, and the
 * lookups outside them.
 */
export function drawnRouterGround(
  tiles: ReadonlyMap<string, DrawnTile>,
  radius: number,
  noise: Noise3,
  detail = ROUTER_GROUND.detail,
): {
  height: (d: Readonly<Vec3d>) => number;
  cover: (d: Readonly<Vec3d>) => number;
  missing: () => number;
} {
  const heights = new Map<string, Float32Array>();
  for (const [k, t] of tiles) heights.set(k, t.height);
  const ground = drawnGroundSampler(heights, radius, noise, detail ? undefined : []);
  // The cover byte of the nearest sample, as `tileHeightSampler` reads it, with the last tile
  // kept (the router asks it at every node, as it asks the height).
  let missing = 0;
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const size = 1 << PROFILE_GROUND_LEVEL;
  const n = TILE_TEXELS * size;
  let last: { face: number; x: number; y: number; cover: Uint8Array | null } | null = null;
  const cover = (d: Readonly<Vec3d>): number => {
    directionToCubeFace(d, uv);
    const x = Math.min(size - 1, Math.max(0, Math.floor(uv.u * size)));
    const y = Math.min(size - 1, Math.max(0, Math.floor(uv.v * size)));
    if (!last || last.face !== uv.face || last.x !== x || last.y !== y) {
      const t = tiles.get(tileKeyString(tileKey(uv.face, PROFILE_GROUND_LEVEL, x, y)));
      if (!t) {
        missing++;
        return 0;
      }
      last = { face: uv.face, x, y, cover: t.cover ?? null };
    }
    if (!last.cover) return 0;
    const fx = Math.min(TILE_TEXELS + 1, Math.max(-1, uv.u * n - x * TILE_TEXELS)) + TILE_BORDER;
    const fy = Math.min(TILE_TEXELS + 1, Math.max(-1, uv.v * n - y * TILE_TEXELS)) + TILE_BORDER;
    return last.cover[Math.round(fy) * TILE_STRIDE + Math.round(fx)]!;
  };
  return { height: ground.height, cover, missing: () => ground.missing() + missing };
}

/**
 * The drawn lake's level (m) at a unit direction from data tiles by key string, or null where
 * no lake is drawn: the highest of the four samples round the point, as the meshes flatten a
 * lake at its level (`lakeLevel` in `tileMesh.ts`).
 */
export function drawnLakeSampler(
  tiles: ReadonlyMap<string, DrawnTile>,
): (d: Readonly<Vec3d>) => number | null {
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const size = 1 << PROFILE_GROUND_LEVEL;
  const n = TILE_TEXELS * size;
  return (d) => {
    directionToCubeFace(d, uv);
    const x = Math.min(size - 1, Math.max(0, Math.floor(uv.u * size)));
    const y = Math.min(size - 1, Math.max(0, Math.floor(uv.v * size)));
    const lake = tiles.get(tileKeyString(tileKey(uv.face, PROFILE_GROUND_LEVEL, x, y)))?.lake;
    if (!lake) return null;
    const hi = TILE_TEXELS + TILE_BORDER;
    const fx = Math.min(hi - 1, Math.max(-TILE_BORDER, Math.floor(uv.u * n - x * TILE_TEXELS)));
    const fy = Math.min(hi - 1, Math.max(-TILE_BORDER, Math.floor(uv.v * n - y * TILE_TEXELS)));
    const i = (fy + TILE_BORDER) * TILE_STRIDE + fx + TILE_BORDER;
    const l = Math.max(lake[i]!, lake[i + 1]!, lake[i + TILE_STRIDE]!, lake[i + TILE_STRIDE + 1]!);
    return l > NO_LAKE_BELOW ? l : null;
  };
}

/**
 * The plan with its ground read again from `height` at every point, and its crossings'
 * decks set again over that ground (the river's surface and the class's clearance kept, the
 * water held to the drawn bed under the span, D-660, D-666, or a lake's level where `lake`
 * draws one over it). The line, the classes and the spans are the router's, untouched.
 */
export function regroundPlan(
  plan: LinkPlan,
  height: (d: Readonly<Vec3d>) => number,
  lake: ((d: Readonly<Vec3d>) => number | null) | null = null,
): LinkPlan {
  const n = plan.s.length;
  const ground = new Float64Array(n);
  const d = new Vec3d();
  for (let i = 0; i < n; i++) {
    d.set(plan.points[i * 3]!, plan.points[i * 3 + 1]!, plan.points[i * 3 + 2]!);
    ground[i] = height(d);
  }
  const crossings = plan.crossings.map((c) => {
    if (c.clearance === undefined) return c;
    const width = c.record[5]!;
    // A lake drawn over the span: its level, the highest over the span's points where it
    // stands over the drawn ground.
    let drawnLake: number | null = null;
    if (lake)
      for (let k = c.lo; k <= c.hi; k++) {
        d.set(plan.points[k * 3]!, plan.points[k * 3 + 1]!, plan.points[k * 3 + 2]!);
        const l = lake(d);
        if (l !== null && l > ground[k]! && (drawnLake === null || l > drawnLake)) drawnLake = l;
      }
    const { deck, surface } = crossingDeck(ground, c.lo, c.hi, c.water ?? null, c.clearance, {
      width,
      lake: drawnLake,
    });
    const record = c.record.slice();
    record[7] = deck;
    record[9] = deck - surface;
    return { ...c, deck, lake: drawnLake, record };
  });
  return { ...plan, ground, crossings };
}

/** A plan's buffers, to transfer between the stage and its workers. */
export function planBuffers(plan: LinkPlan): ArrayBuffer[] {
  const all = [plan.points, plan.s, plan.ground, plan.cls, plan.forced];
  return (plan.water ? [...all, plan.water] : all).map((a) => a.buffer as ArrayBuffer);
}

/** What `organicProfile` reports besides the link: whether it designed the profile twice. */
export interface OrganicProfileStats {
  /** The wobble's pins grew by the profile's structures and the profile was designed again. */
  again: boolean;
  /** The most the wobble moved a point (m). */
  most: number;
}

/**
 * A plan's profile with the organic roads (WP-2.104a, organicRoads.ts): the wobble moves the
 * plan's points sideways, pinned at its ends and its crossings, the ground is read again at the
 * moved points and the profile designed over it. Where the profile puts a
 * bore (with its mouth's ramp) or arches within reach of the wobble, the wobble is drawn again
 * pinned there too and the profile designed once more, so no portal or abutment moves. With the
 * wobble off, the plan's ground is read again as before.
 */
export function organicProfile(
  plan: LinkPlan,
  height: (d: Readonly<Vec3d>) => number,
  lake: ((d: Readonly<Vec3d>) => number | null) | null,
  radius: number,
  seed: WorldSeed,
  switches: Pick<OrganicSwitches, 'wobble'>,
  stats: OrganicProfileStats | null = null,
): { plan: LinkPlan; link: AlignedLink } {
  const structure = { value: null as Uint8Array | null };
  const organic = { structure };
  const road = plan.network === NETWORK.Road;
  if (!switches.wobble || !road || plan.s.length < 3) {
    const grounded = regroundPlan(plan, height, lake);
    return { plan: grounded, link: profileLink(grounded, radius, null, organic) };
  }
  const runs = planPins(plan.s, plan.crossings);
  const pin = pinField(plan.s, plan.cls, classOfCode, runs);
  const off = wobbleOffsets(plan, seed, radius, classOfCode, pin);
  let moved = regroundPlan(applyOffsets(plan, off, radius), height, lake);
  let link = profileLink(moved, radius, null, organic);
  let most = 0;
  for (let i = 0; i < off.length; i++) most = Math.max(most, Math.abs(off[i]!));
  let again = false;
  // The profile's bores and arches pin the wobble too: the structure is per plan point, and the
  // wobble keeps the points, so their runs are taken on the unmoved plan's stations, as the pins.
  const st = structure.value;
  if (st && st.some((c) => c === STRUCTURE.Tunnel || c === STRUCTURE.Arches)) {
    const bores = st.map((c) => (c === STRUCTURE.Tunnel ? 1 : 0));
    const arches = st.map((c) => (c === STRUCTURE.Arches ? 1 : 0));
    const more = [...maskRuns(plan.s, bores, RAMP), ...maskRuns(plan.s, arches, 0)];
    const pin2 = pinField(plan.s, plan.cls, classOfCode, [...runs, ...more]);
    let differs = false;
    for (let i = 0; i < off.length && !differs; i++)
      if (Math.abs(off[i]! * (1 - pin2[i]! / Math.max(pin[i]!, 1e-9))) > 0.01) differs = true;
    if (differs) {
      const p2 = new Float64Array(pin.length);
      for (let i = 0; i < p2.length; i++) p2[i] = Math.min(pin[i]!, pin2[i]!);
      const off2 = wobbleOffsets(plan, seed, radius, classOfCode, p2);
      moved = regroundPlan(applyOffsets(plan, off2, radius), height, lake);
      link = profileLink(moved, radius, null, organic);
      again = true;
      most = 0;
      for (let i = 0; i < off2.length; i++) most = Math.max(most, Math.abs(off2[i]!));
    }
  }
  if (stats) {
    stats.again = again;
    stats.most = most;
  }
  return { plan: moved, link };
}
