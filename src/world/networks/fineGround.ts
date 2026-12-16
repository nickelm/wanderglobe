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
import { tileForDirection, tileKey, tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { drawnBaseHeightAt, drawnDetailOctaves } from '../tileSurface';
import type { TileHeights } from '../tileSurface';
import type { LinkPlan } from './link';
import { crossingDeck } from './link';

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
 * The plan with its ground read again from `height` at every point, and its crossings'
 * decks set again over that ground (the river's surface and the class's clearance kept, the
 * water held to the drawn bed under the span, D-660, D-666). The line, the classes and the
 * spans are the router's, untouched.
 */
export function regroundPlan(plan: LinkPlan, height: (d: Readonly<Vec3d>) => number): LinkPlan {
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
    const { deck, surface } = crossingDeck(ground, c.lo, c.hi, c.water ?? null, c.clearance, width);
    const record = c.record.slice();
    record[7] = deck;
    record[9] = deck - surface;
    return { ...c, deck, record };
  });
  return { ...plan, ground, crossings };
}

/** A plan's buffers, to transfer between the stage and its workers. */
export function planBuffers(plan: LinkPlan): ArrayBuffer[] {
  return [plan.points, plan.s, plan.ground, plan.cls, plan.forced].map(
    (a) => a.buffer as ArrayBuffer,
  );
}
