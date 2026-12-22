/**
 * The rivers near a tile as the placement rules read them: stretches with their widths and
 * surfaces, and the distance to their water. Trees, cover, grass and fords keep to these.
 */
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { RiverIndex } from '../riverIndex';

/** A stretch of river for the woods along it. */
export interface RiverStretch {
  /** Unit directions of its ends. */
  a: Vec3d;
  b: Vec3d;
  /** Width of the water (m), the mean of its ends'. */
  width: number;
  /** The segment's index, for its draws. */
  id: number;
  /** The widths (m) and the water surfaces (m; above `NO_SURFACE / 2` none) at its ends. */
  widthA?: number;
  widthB?: number;
  surfaceA?: number;
  surfaceB?: number;
}

/** The river segments that may reach a level-9 tile, as stretches. */
export function riverStretches(rivers: RiverIndex, k: TileKey, radius: number): RiverStretch[] {
  const seg = rivers.segments.data;
  const f = rivers.segments.fields ?? RIVER_SEGMENT_FIELDS;
  return rivers.forTile(k, 80, radius).map((s) => ({
    a: new Vec3d(seg[s * f]!, seg[s * f + 1]!, seg[s * f + 2]!),
    b: new Vec3d(seg[s * f + 3]!, seg[s * f + 4]!, seg[s * f + 5]!),
    width: (seg[s * f + 6]! + seg[s * f + 7]!) / 2,
    id: s,
    widthA: seg[s * f + 6]!,
    widthB: seg[s * f + 7]!,
    surfaceA: f > 8 ? seg[s * f + 8]! : NO_SURFACE,
    surfaceB: f > 9 ? seg[s * f + 9]! : NO_SURFACE,
  }));
}

/**
 * Distance (m) from unit direction `p` to the nearest stretch's water (negative inside it), or
 * Infinity with none; `radius` the planet's (m). With the ground's raw `height` (m), ground under
 * a river's surface within its flood band counts as in the water.
 */
export function riverGap(
  stretches: readonly RiverStretch[],
  p: Readonly<Vec3d>,
  radius: number,
  height?: number,
): number {
  let gap = Infinity;
  for (const o of stretches) {
    const abx = o.b.x - o.a.x;
    const aby = o.b.y - o.a.y;
    const abz = o.b.z - o.a.z;
    const len2 = Math.max(abx * abx + aby * aby + abz * abz, 1e-30);
    const k = Math.min(
      1,
      Math.max(0, ((p.x - o.a.x) * abx + (p.y - o.a.y) * aby + (p.z - o.a.z) * abz) / len2),
    );
    const dx = o.a.x + abx * k - p.x;
    const dy = o.a.y + aby * k - p.y;
    const dz = o.a.z + abz * k - p.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) * radius;
    const w = o.widthA !== undefined ? o.widthA + ((o.widthB ?? o.widthA) - o.widthA) * k : o.width;
    gap = Math.min(gap, d - w / 2);
    // Ground under the river's surface near its bed is water the terrain draws too: a channel
    // wider than its width where the banks are low.
    const sa = o.surfaceA ?? NO_SURFACE;
    if (height !== undefined && sa < NO_SURFACE / 2 && d < 1.5 * w + RIVER_FLOOD) {
      const surface = sa + ((o.surfaceB ?? sa) - sa) * k;
      if (height < surface) gap = Math.min(gap, height - surface);
    }
  }
  return gap;
}

/** How far beyond a river's width (m) ground under its surface counts as its water. */
const RIVER_FLOOD = 10;
