/**
 * Where the settle pass runs (WP-2.94b part 3, D-578 (b)): the raster's blocks (`edits/settle.ts`)
 * that lie on a bank, from the alignment record, and the blocks an opening holds.
 *
 * - **Banks**: beside every stretch of road on the ground whose design stands more than
 *   `SETTLE.deep` m off its ground (the larger of its two points'), the blocks whose centers lie
 *   within `BANK_REACH` of the stretch: the widest formation, a bank's run at the longest an
 *   organic and aged shape draws it, and a margin.
 * - **Openings**: the blocks within `OPEN_REACH` m of an opening's segment (a tunnel's mouth, its
 *   cutting's boxes): their nodes are held, as the spike check skips the ground an opening leaves
 *   open; the portals belong to WP-2.96 and WP-2.97 (D-575).
 *
 * Blocks are found on the face of a stretch's first point; a stretch across a face's edge marks
 * only that face's blocks (the face's rim is held anyway, `SETTLE.faceMargin`).
 */
import * as exact from '../../core/exact';
import { directionToCubeFace, projectToCubeFace } from '../../core/coords';
import type { CubeFace } from '../../core/coords';
import { Vec3d } from '../../core/vec3d';
import type { Openings } from '../edits/openings';
import { OPENING_FIELDS } from '../edits/openings';
import { blockKey, rasterDir, RASTER_BLOCKS, SETTLE } from '../edits/settle';
import { STRUCTURE } from './alignment';
import type { Alignments } from './alignments';

/** How far from a stretch a bank's blocks reach (m), by its depth `d` (m). */
export function bankReach(d: number): number {
  // The widest half-width (7 m), the longest run (1.5 · 1.4 by age · 1.25 by the waves, about
  // 2.7 per m of height), the warp and the edge (3.3 m) and a margin.
  return 7 + 2.7 * d + 3.3 + 4;
}

/** Around an opening's segment (m). */
export const OPEN_REACH = 30;

/** Half a block's diagonal (m, the raster's node spacing about a meter). */
const BLOCK_HALF = (SETTLE.block / 2) * Math.SQRT2 + 0.5;

/** The blocks on banks and the blocks openings hold, as sets of `blockKey`. */
export function settleBlocks(
  al: Alignments,
  radius: number,
  openings: Openings | null,
): { bank: Set<number>; opened: Set<number> } {
  const bank = new Set<number>();
  const opened = new Set<number>();
  const a = new Vec3d();
  const b = new Vec3d();
  const p = new Vec3d();
  for (let k = 0; k < al.count; k++) {
    const ox = al.origin[k * 3]!;
    const oy = al.origin[k * 3 + 1]!;
    const oz = al.origin[k * 3 + 2]!;
    for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++) {
      if (al.structure[i] !== STRUCTURE.Corridor) continue;
      const d = Math.max(
        Math.abs(al.design[i]! - al.ground[i]!),
        Math.abs(al.design[i - 1]! - al.ground[i - 1]!),
      );
      if (!(d > SETTLE.deep)) continue;
      a.set(
        ox + al.offset[i * 3 - 3]!,
        oy + al.offset[i * 3 - 2]!,
        oz + al.offset[i * 3 - 1]!,
      ).normalize();
      b.set(
        ox + al.offset[i * 3]!,
        oy + al.offset[i * 3 + 1]!,
        oz + al.offset[i * 3 + 2]!,
      ).normalize();
      markNear(bank, a, b, bankReach(d), radius, p);
    }
  }
  if (openings) {
    const F = openings.fields ?? OPENING_FIELDS;
    for (let i = 0; i < openings.count; i++) {
      a.set(
        openings.data[i * F]!,
        openings.data[i * F + 1]!,
        openings.data[i * F + 2]!,
      ).normalize();
      b.set(
        openings.data[i * F + 3]!,
        openings.data[i * F + 4]!,
        openings.data[i * F + 5]!,
      ).normalize();
      markNear(opened, a, b, OPEN_REACH, radius, p);
    }
  }
  return { bank, opened };
}

/** Marks the blocks whose centers lie within `reach` m (plus half a block) of the chord a–b. */
function markNear(
  set: Set<number>,
  a: Readonly<Vec3d>,
  b: Readonly<Vec3d>,
  reach: number,
  radius: number,
  c: Vec3d,
): void {
  const ua = directionToCubeFace(a);
  const face = ua.face;
  const ub = projectToCubeFace(b, face as CubeFace);
  const N = SETTLE.cells;
  const B = SETTLE.block;
  const r = reach + BLOCK_HALF;
  // The bounding box in blocks, the reach in nodes (a node is about a meter; 1.5 for the warp).
  const pad = (1.5 * r) / B;
  const x0 = Math.max(0, Math.floor((Math.min(ua.u, ub.u) * N) / B - pad));
  const x1 = Math.min(RASTER_BLOCKS - 1, Math.floor((Math.max(ua.u, ub.u) * N) / B + pad));
  const y0 = Math.max(0, Math.floor((Math.min(ua.v, ub.v) * N) / B - pad));
  const y1 = Math.min(RASTER_BLOCKS - 1, Math.floor((Math.max(ua.v, ub.v) * N) / B + pad));
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const ab2 = abx * abx + aby * aby + abz * abz;
  const lim = exact.pow(r / radius, 2);
  for (let by = y0; by <= y1; by++)
    for (let bx = x0; bx <= x1; bx++) {
      rasterDir(face, bx * B + B / 2, by * B + B / 2, c);
      const t =
        ab2 > 0
          ? Math.max(
              0,
              Math.min(1, ((c.x - a.x) * abx + (c.y - a.y) * aby + (c.z - a.z) * abz) / ab2),
            )
          : 0;
      const dx = c.x - a.x - t * abx;
      const dy = c.y - a.y - t * aby;
      const dz = c.z - a.z - t * abz;
      if (dx * dx + dy * dy + dz * dz <= lim) set.add(blockKey(face, bx, by));
    }
}
