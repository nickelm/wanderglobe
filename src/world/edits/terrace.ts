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
import { tileForDirection, tileKey, tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { localFrame } from './frame';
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
  /**
   * A riser's run at least (m): three of the finest drawn level's 3 m between vertices, so the
   * mesh holds the riser instead of drawing it as a saw-tooth (6 m still showed one). A stone face's own near-vertical
   * wall is WP-2.64c's; the ground under it is this ramp.
   */
  minRun: 9,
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

/**
 * The riser's share of a step for a flight of mean slope `slope` and rise `step` (m): the peak
 * gradient's (a smoothstep's peak is 1.5 × its mean), but a run of at least `minRun` m (a step
 * runs `step / slope` m) and at most `maxRiser` of the step.
 */
export function riserShare(slope: number, stone: boolean, step = Infinity): number {
  const g = stone ? TERRACE.stoneGradient : TERRACE.grassGradient;
  const least = Number.isFinite(step) ? (TERRACE.minRun * slope) / step : 0;
  return Math.min(TERRACE.maxRiser, Math.max(0.02, (1.5 * slope) / g, least));
}

/**
 * The terraced height over the ground so far `e` with render detail `det` and high band `hi`
 * (both twins: gpuEdits.ts's `eTerrace`): the ground less its render detail, the data alone, cut
 * into steps of `step` from `z0`, the riser over the last `riser` of each, the treads keeping
 * `keep` of the high band. The data alone, so every reader finds the same steps: the slope's
 * stencil reads the data without the detail, and the steps followed the detail's octaves
 * before, a riser here and its shading's riser meters away (the scallops of WP-2.64b's review).
 */
export function terraceHeight(
  e: number,
  det: number,
  hi: number,
  z0: number,
  step: number,
  riser: number,
  keep: number,
): number {
  const u = (e - det - z0) / step;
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
    footprint: {
      kind: 'polygon',
      center: f.center,
      heading: 0,
      ring: counterclockwise(f.ring),
      cornerRadius: 0,
    },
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

/**
 * The ring wound counterclockwise in its own coordinates (a copy when it was not), as the stack's
 * edge-line distance of a terrace (`convexDistance`) reads it: a field cell is convex.
 */
function counterclockwise(ring: Float64Array): Float64Array {
  let area = 0;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++)
    area += ring[2 * j]! * ring[2 * i + 1]! - ring[2 * i]! * ring[2 * j + 1]!;
  if (area >= 0) return ring;
  const out = new Float64Array(ring.length);
  for (let i = 0; i < n; i++) {
    out[2 * i] = ring[2 * (n - 1 - i)]!;
    out[2 * i + 1] = ring[2 * (n - 1 - i) + 1]!;
  }
  return out;
}

/**
 * The terraces' level of detail (WP-2.64b, D-766): a riser of a few meters is finer than the mesh
 * the screen-space error picks a few hundred meters out, and aliases into dashes along each step.
 * A tile under a flight reports `gain` × the flight's rise as its data's error (the selection
 * counts `dataErrorScale`, 0.05, of it), so it refines to the finest level out to about
 * 500 m at 720 px rows and to the fixed error beyond. 0 turns it off. The tiles draw the flights
 * from level `drawn` (48 m between vertices) on (`TerrainEdits.drawnLists`): coarser, a step is
 * a fraction of the vertex spacing and the far slopes it would draw lie a few kilometers out.
 */
export const TERRACE_LOD = { gain: 12, level: 10, drawn: 8 };

/**
 * The flights' tiles: per tile key at levels 6 to `TERRACE_LOD.level` that a flight reaches,
 * the largest rise of those flights (m). The polygon's ring and its edges every 40 m, padded by
 * the fade, mark the tiles; a flight is smaller than a level-10 tile (about 770 m).
 */
export function terraceTiles(
  flights: readonly TerraceFlight[],
  radius: number,
): Map<string, number> {
  const out = new Map<string, number>();
  const top = TERRACE_LOD.level;
  const d = new Vec3d();
  const mark = (p: Readonly<Vec3d>, rise: number) => {
    const t = tileForDirection(p, top);
    for (let l = top; l >= 6; l--) {
      const k = tileKeyString(tileKey(t.face, l, t.x >> (top - l), t.y >> (top - l)));
      if ((out.get(k) ?? 0) < rise) out.set(k, rise);
    }
  };
  for (const f of flights) {
    const { east, north } = localFrame(f.center);
    const c = f.center;
    const at = (n: number, e: number) =>
      d
        .set(c.x, c.y, c.z)
        .addScaled(north, n / radius)
        .addScaled(east, e / radius)
        .normalize();
    mark(c, f.step);
    const r = f.ring;
    const m = r.length / 2;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const [a0, a1, b0, b1] = [r[2 * i]!, r[2 * i + 1]!, r[2 * j]!, r[2 * j + 1]!];
      const len = Math.hypot(b0 - a0, b1 - a1);
      const n = Math.max(1, Math.ceil(len / 40));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        const pn = a0 + (b0 - a0) * t;
        const pe = a1 + (b1 - a1) * t;
        // Out from the center by the fade's outer half.
        const l = Math.hypot(pn, pe) || 1;
        const pad = 1 + TERRACE.fade / 2 / l;
        mark(at(pn * pad, pe * pad), f.step);
      }
    }
  }
  return out;
}

/** The error a tile under flights reports to the selection (m), 0 where none reaches it. */
export function terraceTileError(tiles: ReadonlyMap<string, number>, t: TileKey): number {
  if (TERRACE_LOD.gain <= 0 || tiles.size === 0 || t.level < 6) return 0;
  const top = TERRACE_LOD.level;
  const k =
    t.level <= top ? t : tileKey(t.face, top, t.x >> (t.level - top), t.y >> (t.level - top));
  return (tiles.get(tileKeyString(k)) ?? 0) * TERRACE_LOD.gain;
}
