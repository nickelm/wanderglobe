/**
 * Where no wood grows (P-099, D-1540): what the people of a place build with follows the forest
 * within a day's haul of it. In warm, dry land most ordinary houses are earthen ones among the
 * people's own; in cold or wet treeless land they build their own of stone under turf.
 */
import * as exact from '../../core/exact';
import { directionToCubeFace } from '../../core/coords';
import { Vec3d } from '../../core/vec3d';
import { Biome } from '../biomes';
import type { WorldGraph } from '../graph/graph';
import { dryLand } from './grown/dryLands';
import { PACKS, packForStyle } from './grown/packs';
import type { SettlementInput } from './types';

export const TREELESS = {
  /** How far a cart hauls a beam and is home by night (m). */
  haul: 8_000,
  /** Under this share of forest nobody builds in wood; under the second every other house does. */
  none: 0.05,
  little: 0.15,
  /** The share of a warm place's ordinary houses that are earthen where there is no forest. */
  earthen: 0.75,
} as const;

/** Places round a settlement where its forest is asked: how many, how far out (shares of the haul). */
const RINGS = [
  [6, 0.5],
  [12, 0.94],
] as const;

/**
 * The share of forest (0..1) within a haul of a place, by the biomes' own cover: `forest` is the
 * world's map (0..255 a cell, `n` cells along a face's edge).
 */
export function forestNear(
  forest: ArrayLike<number>,
  n: number,
  center: readonly [number, number, number],
  radius: number,
): number {
  const at = new Vec3d(...center).normalize();
  const east = new Vec3d(at.z, 0, -at.x);
  // At a pole every way is south.
  if (east.lengthSq() < 1e-12) east.set(1, 0, 0);
  east.normalize();
  const north = new Vec3d(
    at.y * east.z - at.z * east.y,
    at.z * east.x - at.x * east.z,
    at.x * east.y - at.y * east.x,
  );
  const p = new Vec3d();
  const cover = (x: number, y: number): number => {
    p.set(
      at.x + (x * east.x + y * north.x) / radius,
      at.y + (x * east.y + y * north.y) / radius,
      at.z + (x * east.z + y * north.z) / radius,
    ).normalize();
    const f = directionToCubeFace(p);
    const i = Math.min(n - 1, Math.floor(f.u * n));
    const j = Math.min(n - 1, Math.floor(f.v * n));
    return (forest[(f.face * n + j) * n + i] ?? 0) / 255;
  };
  let sum = cover(0, 0);
  let count = 1;
  for (const [k, out] of RINGS)
    for (let i = 0; i < k; i++) {
      const a = (2 * Math.PI * i) / k;
      sum += cover(out * TREELESS.haul * exact.cos(a), out * TREELESS.haul * exact.sin(a));
      count++;
    }
  return sum / count;
}

/** `forestNear` of settlement `i`, by the world's finished maps. */
export const forestAt = (
  global: { n: number; finish: { forest: ArrayLike<number> } },
  graph: Pick<WorldGraph, 'settlements' | 'radius'>,
  i: number,
): number => {
  const p = graph.settlements.points;
  const center: [number, number, number] = [p[3 * i]!, p[3 * i + 1]!, p[3 * i + 2]!];
  return forestNear(global.finish.forest, global.n, center, graph.radius);
};

/** Hot and wet: what its forest lacks in shade it has in poles, reed and leaf. */
const WET: ReadonlySet<number> = new Set([Biome.Mangrove, Biome.TropicalRainforest]);

/**
 * What a settlement's input takes from the want of wood round it; nothing where wood grows, where it
 * builds in earth or on posts already, and on piles. `forest` is `forestNear`.
 */
export function withoutWood(
  input: SettlementInput,
  forest: number,
  biome: number,
  moisture: number,
): Pick<SettlementInput, 'treeless' | 'guests'> {
  const share = forest < TREELESS.none ? 1 : forest < TREELESS.little ? 0.5 : 0;
  const pack = input.pack ? PACKS[input.pack] : packForStyle(input.style);
  if (!share || !pack || pack.massive || pack.damp || input.piles || WET.has(biome)) return {};
  const warm = biome !== Biome.ColdDesert && dryLand(biome, moisture);
  return {
    treeless: { share, warm },
    ...(warm ? { guests: { pack: 'earthen-courts', share: TREELESS.earthen * share } } : {}),
  };
}
