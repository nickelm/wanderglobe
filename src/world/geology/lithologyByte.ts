/**
 * The lithology byte derived from the rock function (WP-2.69, D-395): the rock at the surface,
 * mapped onto the ten values today's readers know (`lithology.ts`), with `LAYERED` where the
 * surface rock is bedded sedimentary rock whose beds lie within `LAYERED_DIP` of level.
 *
 * A cover the byte knows (loess, till, ash fall) shows where it is at least
 * `GEOLOGY_TUNING.byteCover` thick; elsewhere, and under alluvium and dune sand, the byte takes
 * the bedrock under the cover.
 */
import { DEG } from '../../core/units';
import { cubeFaceUvToDirection } from '../../core/coords';
import type { CubeFace } from '../../core/coords';
import { Vec3d } from '../../core/vec3d';
import { LAYERED, Rock } from '../lithology';
import { GEOLOGY_TUNING } from './geologyStage';
import { newRockSample } from './rockAt';
import type { RockFunction, RockSample } from './rockAt';
import { GeoSetting } from './record';
import { BEDDED, LEGACY_ROCK, legacyCover } from './rocks';

/** Beds steeper than this are not `LAYERED`: a fold belt's tilted beds make no mesas. */
export const LAYERED_DIP = 6 * DEG;

const scratch = newRockSample();

/**
 * The lithology byte at direction `d` on ground of height `surface` (m). The ocean floor is
 * `Rock.None`; a shelf on continental crust takes its rock, as before the geology.
 */
export function lithologyByteAt(
  rocks: RockFunction,
  d: Readonly<Vec3d>,
  surface: number,
  out: RockSample = scratch,
): number {
  // The cover over the surface's bedrock: the bedrock sits the cover's thickness down.
  rocks.sample(d, surface, out, surface);
  // The ocean floor; an island too small to be a body of its own is basalt.
  if (rocks.record.domainSetting[out.domain] === GeoSetting.Ocean)
    return surface > 0 ? Rock.Basalt : Rock.None;
  const coverRock = out.rock;
  const depth = out.coverDepth;
  if (out.cover && legacyCover(coverRock) && depth >= GEOLOGY_TUNING.byteCover)
    return LEGACY_ROCK[coverRock]!;
  if (out.cover) rocks.sample(d, surface - depth, out);
  const rock = out.bedrock;
  const layered = out.intrusion < 0 && BEDDED.has(rock) && out.dip < LAYERED_DIP;
  return LEGACY_ROCK[rock]! | (layered ? LAYERED : 0);
}

/**
 * The lithology byte per cell of an `n`-per-face grid whose ground stands at `surface` (m): the
 * coarse grid at its estimate of the eroded surface, the global grid at its eroded heights.
 */
export function lithologyMap(rocks: RockFunction, n: number, surface: Float32Array): Uint8Array {
  const out = new Uint8Array(surface.length);
  const d = new Vec3d();
  const s = newRockSample();
  const nn = n * n;
  for (let c = 0; c < surface.length; c++) {
    const face = Math.floor(c / nn) as CubeFace;
    const r = c - face * nn;
    const j = Math.floor(r / n);
    const i = r - j * n;
    cubeFaceUvToDirection(face, (i + 0.5) / n, (j + 0.5) / n, d);
    out[c] = lithologyByteAt(rocks, d, surface[c]!, s);
  }
  return out;
}
