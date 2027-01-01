/**
 * Where a laid road runs in a river, from the alignment record and the river index alone: what
 * `tools/roadsInRivers.preview.ts` counts. Plain geometry, without a GPU and without the ground.
 */
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { CHANNEL_PROTECTION } from '../src/world/edits/channels';
import { STRUCTURE } from '../src/world/networks/alignment';
import { alignedPoint } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, CROSSING_FIELDS, NETWORK, UNROUTED } from '../src/world/networks/link';
import { FORMATION_HALF_WIDTH } from '../src/world/networks/pieces';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import type { RiverIndex } from '../src/world/riverIndex';

/** The nearest river to a point of a road. */
export interface RiverAt {
  /** Segment of the index, or −1 with none within the reach. */
  id: number;
  /** Meters from the channel's line, and from the water's edge (negative in the channel). */
  line: number;
  edge: number;
  width: number;
  /** The level the water is drawn at (m). */
  level: number;
  /** |sin| of the angle between the road and the river. */
  sin: number;
  /** The side of the river: 1 left of its flow, −1 right. */
  side: number;
}

/** A point of a road, every few meters along it. */
export interface RoadPoint extends RiverAt {
  s: number;
  dir: Vec3d;
  design: number;
  /** The ground stored with the road: before its own edits and under the water (m). */
  ground: number;
  /** On a bridge, on arches or in a tunnel. */
  carried: boolean;
}

/** A stretch of a road within a channel. */
export interface RiverRun {
  link: number;
  from: number;
  to: number;
  /** The stretch's points. */
  points: RoadPoint[];
  /** Meters along the road to the nearest crossing in the record; Infinity with none. */
  crossing: number;
  /** Whether it comes out on the other bank. */
  across: boolean;
}

const LIST_LEVEL = 9;
/** How far from the road a river is looked for (m), past its half width. */
export const RIVER_LOOK = 60;

/** Looks up the rivers near a road's points, by level-9 tile. */
export class RiverLook {
  private readonly lists = new Map<string, number[]>();

  constructor(
    readonly index: RiverIndex,
    readonly radius: number,
  ) {}

  /** The river whose water's edge lies nearest `p`; `t` is the road's direction there. */
  at(p: Readonly<Vec3d>, t: Readonly<Vec3d>): RiverAt {
    const key = tileForDirection(p, LIST_LEVEL);
    const name = tileKeyString(key);
    let ids = this.lists.get(name);
    if (!ids) {
      const reach = CHANNEL_PROTECTION.listMargin;
      this.lists.set(name, (ids = this.index.forTile(key, reach, this.radius)));
    }
    const d = this.index.segments.data;
    const R = this.radius;
    const out: RiverAt = {
      id: -1,
      line: Infinity,
      edge: Infinity,
      width: 0,
      level: -Infinity,
      sin: 1,
      side: 0,
    };
    for (const id of ids) {
      const o = id * RIVER_SEGMENT_FIELDS;
      if (d[o + 8]! > NO_SURFACE * 0.5) continue;
      const [ax, ay, az] = [d[o]!, d[o + 1]!, d[o + 2]!];
      const [ux, uy, uz] = [d[o + 3]! - ax, d[o + 4]! - ay, d[o + 5]! - az];
      const [px, py, pz] = [p.x - ax, p.y - ay, p.z - az];
      const len2 = ux * ux + uy * uy + uz * uz;
      const u = len2 > 0 ? Math.min(1, Math.max(0, (px * ux + py * uy + pz * uz) / len2)) : 0;
      const line = Math.hypot(px - u * ux, py - u * uy, pz - u * uz) * R;
      const width = d[o + 6]! + (d[o + 7]! - d[o + 6]!) * u;
      const edge = line - 0.5 * width;
      if (edge >= out.edge || edge > RIVER_LOOK) continue;
      const len = Math.sqrt(len2) || 1;
      const cos = (ux * t.x + uy * t.y + uz * t.z) / len;
      out.id = id;
      out.line = line;
      out.edge = edge;
      out.width = width;
      out.level = d[o + 10]! + (d[o + 11]! - d[o + 10]!) * u;
      out.sin = Math.sqrt(Math.max(0, 1 - cos * cos));
      out.side = Math.sign(
        px * (ay * uz - az * uy) + py * (az * ux - ax * uz) + pz * (ax * uy - ay * ux),
      );
    }
    return out;
  }
}

/** Link `k` every `step` m at most, with the river beside each point. */
export function roadPoints(al: Alignments, k: number, look: RiverLook, step: number): RoadPoint[] {
  const out: RoadPoint[] = [];
  const end = al.offsets[k + 1]!;
  const onFoot = (i: number) =>
    al.structure[i] === STRUCTURE.Corridor || al.structure[i] === STRUCTURE.Sea;
  let s = 0;
  const b = new Vec3d();
  for (let i = al.offsets[k]!; i + 1 < end; i++) {
    const a = alignedPoint(al, k, i);
    alignedPoint(al, k, i + 1, b);
    const len = a.distanceTo(b) * al.radius;
    if (len < 1e-3) continue;
    const t = b.clone().sub(a).normalize();
    const n = Math.max(1, Math.ceil(len / step));
    // A bridge's deck takes the ground's next point at either end (`bridgeRecords`).
    const carried = !onFoot(i) || !onFoot(i + 1);
    for (let q = i === al.offsets[k]! ? 0 : 1; q <= n; q++) {
      const f = q / n;
      const dir = a
        .clone()
        .addScaled(t, (f * len) / al.radius)
        .normalize();
      out.push({
        s: s + f * len,
        dir,
        design: al.design[i]! + (al.design[i + 1]! - al.design[i]!) * f,
        ground: al.ground[i]! + (al.ground[i + 1]! - al.ground[i]!) * f,
        carried,
        ...look.at(dir, t),
      });
    }
    s += len;
  }
  return out;
}

/** The half width of link `k`'s bed (m), by its first point's class. */
export function bedHalf(al: Alignments, k: number): number {
  const c = al.cls[al.offsets[k]!]!;
  return FORMATION_HALF_WIDTH[c === UNROUTED ? 'local' : CLASS_KEYS[c]!];
}

/**
 * The stretches of `points` for which `bad` holds, longer than `least` m, those within `join` m of
 * each other counted as one.
 */
export function riverRuns(
  al: Alignments,
  k: number,
  points: readonly RoadPoint[],
  bad: (p: RoadPoint, i: number) => boolean,
  least: number,
  join = 6,
): RiverRun[] {
  const at: number[] = [];
  al.crossingLink.forEach((l, c) => l === k && at.push(al.crossings[c * CROSSING_FIELDS]!));
  const out: RiverRun[] = [];
  let first = -1;
  let last = -1;
  const close = () => {
    if (first < 0) return;
    const part = points.slice(first, last + 1);
    const [from, to] = [part[0]!.s, part[part.length - 1]!.s];
    if (to - from > least) {
      const near = at.map((c) => Math.max(0, from - c, c - to));
      const before = points[Math.max(0, first - 1)]!;
      const after = points[Math.min(points.length - 1, last + 1)]!;
      out.push({
        link: k,
        from,
        to,
        points: part,
        crossing: Math.min(Infinity, ...near),
        across: before.side * after.side < 0,
      });
    }
    first = -1;
  };
  points.forEach((p, i) => {
    if (!bad(p, i)) return;
    if (first >= 0 && p.s - points[last]!.s > join) close();
    if (first < 0) first = i;
    last = i;
  });
  close();
  return out;
}

/** Whether link `k` is a road, not a path, a trail or a track. */
export const isRoad = (al: Alignments, k: number): boolean => al.network[k] === NETWORK.Road;
