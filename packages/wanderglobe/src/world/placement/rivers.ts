/**
 * The rivers near a tile as the placement rules read them: stretches with their widths and
 * surfaces, and the distance to their water. Trees, cover, grass and fords keep to these.
 */
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { RiverIndex, RiverSegments } from '../riverIndex';
import {
  EDGE_REACH,
  edgeFactor,
  plannedNear,
  plannedSource,
  widestHalf,
} from '../water/plannedWater';
import type { SectionSource } from '../water/channelSection';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../water/types';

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
  /**
   * With a water plan: the patterns' clock at its ends and its phase, for the ragged edge the water
   * is drawn with (`edgeFactor`) in place of the natural banks' noise.
   */
  edge?: { turnsA: number; turnsB: number; phase: number };
  /** A small stream, or a dry wash: no rows of trees are planted along it. */
  bare?: boolean;
}

/** How far beyond a tile (m) a planned channel is listed: the landmark trees' margin and more. */
const PLAN_MARGIN = 40;
const widest = new WeakMap<RiverIndex, number>();

/** The river segments that may reach a level-9 tile, as stretches. */
export function riverStretches(rivers: RiverIndex, k: TileKey, radius: number): RiverStretch[] {
  const source = plannedSource(rivers);
  if (source) return plannedStretches(rivers, source, k, radius);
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
 * The planned rivers and streams that may reach tile `k`. The ids of rivers are the plan's, so a
 * river's draws are the same in every session; those of streams follow the order their regions
 * were asked for in, and nothing may be drawn from them.
 */
function plannedStretches(
  rivers: RiverIndex,
  source: SectionSource,
  k: TileKey,
  radius: number,
): RiverStretch[] {
  let half = widest.get(rivers);
  if (half === undefined) widest.set(rivers, (half = widestHalf(rivers.segments)));
  const ids = plannedNear(source, k, PLAN_MARGIN, half, radius);
  const { data }: RiverSegments = source.segments;
  const { extra } = source;
  return ids.map((s) => {
    const o = s * RIVER_SEGMENT_FIELDS;
    const x = s * EXTRA_FIELDS;
    const type = extra[x + EX.type]!;
    const dry = (type & EX_FLAGS.dry) !== 0;
    return {
      a: new Vec3d(data[o]!, data[o + 1]!, data[o + 2]!),
      b: new Vec3d(data[o + 3]!, data[o + 4]!, data[o + 5]!),
      width: (data[o + 6]! + data[o + 7]!) / 2,
      id: s,
      widthA: data[o + 6]!,
      widthB: data[o + 7]!,
      surfaceA: dry ? NO_SURFACE : data[o + 10]!,
      surfaceB: dry ? NO_SURFACE : data[o + 11]!,
      edge: {
        turnsA: extra[x + EX.turnsA]!,
        turnsB: extra[x + EX.turnsB]!,
        phase: extra[x + EX.phase]!,
      },
      bare: dry || (type & EX_FLAGS.stream) !== 0,
    };
  });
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
    let w = o.widthA !== undefined ? o.widthA + ((o.widthB ?? o.widthA) - o.widthA) * k : o.width;
    // A planned channel's ragged edge, where it can matter.
    if (o.edge && d - (w / 2) * (1 + EDGE_REACH) < gap)
      w *= edgeFactor(o.edge.turnsA + (o.edge.turnsB - o.edge.turnsA) * k, o.edge.phase);
    gap = Math.min(gap, d - w / 2);
    // Ground under the river's surface near its bed is water the terrain draws too: a channel
    // wider than its width where the banks are low.
    const sa = o.surfaceA ?? NO_SURFACE;
    if (height !== undefined && sa < NO_SURFACE / 2 && d < (o.edge ? 0.5 : 1.5) * w + RIVER_FLOOD) {
      const surface = sa + ((o.surfaceB ?? sa) - sa) * k;
      if (height < surface) gap = Math.min(gap, height - surface);
    }
  }
  return gap;
}

/** How far beyond a river's width (m) ground under its surface counts as its water. */
const RIVER_FLOOD = 10;
