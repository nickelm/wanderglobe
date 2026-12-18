/**
 * Terraces (P-039 section 5, D-313 (a), WP-2.64b): steps along the contour on the slopes round a
 * settlement whose field system is terraces (farmland/systems.ts), an operator of the edit stack's
 * landform layer (Rule 12, D-766).
 *
 * **The step function.** A flight carries a datum `z0`, a step height `step` (the riser's rise, 1 to
 * 4 m), the riser's share `riser` of a step in height (its width on the ground over the tread's
 * spacing) and the share `keep` of the ground's high band the treads keep. Over the ground so far
 * `e` with its high band `hi` (the render detail's share at the edits' cutoff, stack.ts's
 * `DETAIL`), the low ground `e − hi` is cut into steps of `step`: within each, the tread holds the
 * height halfway up the ground it covers and the riser climbs a whole step over its share, eased at
 * its crest and toe by a smoothstep (`terraceHeight`). The function is continuous (the riser ends
 * where the next tread begins), its cut and fill balance over a step, and the treads follow the
 * contours of the low ground, so the flights meander with the hillside. Grassy risers take a share
 * that makes them about 1 : 1 at the flight's slope; stone-faced ones (hard rock, or a boundary of
 * walls) a quarter of it, near-vertical, their faces WP-2.64c's wall kit (`stone`).
 *
 * **The operator.** A polygon footprint, the field cell of the flight (a Voronoi cell of the fields'
 * lattice, canopy.ts's `FIELD_CELL`), faded across its edge by a smoothstep symmetric about it
 * (`TERRACE.fade`), so two neighboring cells of one settlement, carrying the same steps, sum to one
 * flight across their shared edge, and a cell's edge with untouched ground eases out over the fade;
 * the stack's `add` blend in layer 1 (landform), so the formations above it (the roads' corridors,
 * the mouths' cones, the pads) paint their designs over the steps and their banks meet the stepped
 * ground at their catch lines, and the protection (the river channels) is last. Its records are the
 * stack's (`TARGET_CODE.terrace`), so the detail kernel (gpuEdits.ts), its CPU twin and the height
 * service read the same.
 */
import type { Vec3d } from '../../core/vec3d';
import { LAYER } from './stack';
import type { EditOperator } from './stack';

/** The terraces' tuning values (m unless noted; D-766, D-767). */
export const TERRACE = {
  /** The fade across a flight's edge, centered on it: half inside, half beyond. */
  fade: 16,
  /** The share of the ground's high band the treads keep (the rest is leveled). */
  keep: 0.3,
  /** A grassy riser's peak gradient (m per m; 1 : 1) and a stone face's. */
  grassGradient: 1,
  stoneGradient: 4,
  /** The riser's share of a step at most. */
  maxRiser: 0.6,
} as const;

/** One flight: a field cell's terraces. */
export interface TerraceFlight {
  /** The polygon's center (unit direction) and its ring, (along, across) pairs in meters in the
   * frame at the center turned to heading 0 (along north, across east). */
  center: Readonly<Vec3d>;
  ring: Float64Array;
  /** The steps: datum (m), rise per step (m), the riser's share of a step (0..1). */
  z0: number;
  step: number;
  riser: number;
  /** Stone-faced risers (WP-2.64c's walls stand on them); grassy otherwise. */
  stone: boolean;
  /** The settlement whose fields these are (its index in the graph's settlements). */
  settlement: number;
  /** The flight's mean slope (m per m) on the ground it was planned on. */
  slope: number;
}

/** The riser's share of a step for a flight of mean slope `slope` (a smoothstep's peak is 1.5 ×). */
export function riserShare(slope: number, stone: boolean): number {
  const g = stone ? TERRACE.stoneGradient : TERRACE.grassGradient;
  return Math.min(TERRACE.maxRiser, Math.max(0.02, (1.5 * slope) / g));
}

/**
 * The terraced height over the ground so far `e` with high band `hi` (both twins: gpuEdits.ts's
 * `eTerrace`): the low ground cut into steps of `step` from `z0`, the riser over the last `riser`
 * of each, the treads keeping `keep` of the high band.
 */
export function terraceHeight(
  e: number,
  hi: number,
  z0: number,
  step: number,
  riser: number,
  keep: number,
): number {
  const u = (e - hi - z0) / step;
  const k = Math.floor(u);
  const f = u - k;
  const a = 1 - riser;
  const t = f <= a ? 0 : Math.min(1, (f - a) / riser);
  const ramp = t * t * (3 - 2 * t);
  return z0 + step * (k + ramp + a / 2) + keep * hi;
}

/** A flight as an operator of the stack's landform layer (`add`, its edge faded symmetrically). */
export function terraceOperator(f: TerraceFlight, ref: number): EditOperator {
  return {
    layer: LAYER.landform,
    priority: 0,
    source: { kind: 'terrace', ref },
    footprint: { kind: 'polygon', center: f.center, heading: 0, ring: f.ring, cornerRadius: 0 },
    target: {
      kind: 'terrace',
      z0: f.z0,
      step: f.step,
      riser: f.riser,
      stone: f.stone,
      keep: TERRACE.keep,
    },
    blend: 'add',
    falloff: { inner: -TERRACE.fade / 2, outer: TERRACE.fade / 2 },
  };
}
