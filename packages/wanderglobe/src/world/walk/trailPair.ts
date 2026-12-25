/**
 * What a trail up a peak is laid from (WP-2.124): the pair of village and peak in its own plane,
 * the data tiles under a part of it, and the roads, paths and tunnel mouths of the world cut to it.
 */
import * as exact from '../../core/exact';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import type { TileData } from '../gpu/tileSynth';
import type { PeakTrails, WorldGraph } from '../graph/graph';
import { STRUCTURE } from '../networks/alignment';
import { alignedPoint, tunnelMouths } from '../networks/alignments';
import type { Alignments } from '../networks/alignments';
import { UNROUTED } from '../networks/link';
import { SettlementFrame } from '../settlements/frame';
import { tilesUnder, WALK_BUILD } from './build';
import type { WalkHost } from './build';
import { LAY } from './lay';
import type { LayAsk } from './lay';
import { planeDistance } from './layNear';

/** One pair's plane: the frame about its middle, and the two points in it. */
export interface Pair {
  k: number;
  from: Vec3d;
  to: Vec3d;
  frame: SettlementFrame;
  a: [number, number];
  b: [number, number];
  distance: number;
}

export function pairOf(graph: WorldGraph, pairs: PeakTrails, k: number, radius: number): Pair {
  // The link's own two points.
  const { points, offsets } = graph.paths;
  const at = (i: number) =>
    new Vec3d(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!).normalize();
  const first = offsets[pairs.path[k]!]!;
  const from = at(first);
  const to = at(offsets[pairs.path[k]! + 1]! - 1);
  const m = from.clone().addScaled(to, 1).normalize();
  const frame = new SettlementFrame([m.x, m.y, m.z], radius);
  const a = frame.toPlane(from.x, from.y, from.z);
  const b = frame.toPlane(to.x, to.y, to.z);
  return { k, from, to, frame, a, b, distance: planeDistance(...a, ...b) };
}

/** The tiles under a box of the pair's plane, a few at a time. */
export async function tilesOf(
  pair: Pair,
  box: LayAsk['box'],
  host: WalkHost,
  check: () => void,
): Promise<TileData[]> {
  const keys: TileKey[] = [...tilesUnder(pair.frame, ...box, WALK_BUILD.margin).values()];
  const tiles: TileData[] = [];
  for (let i = 0; i < keys.length; i += WALK_BUILD.batch) {
    for (const t of await host.synthesize(keys.slice(i, i + WALK_BUILD.batch))) tiles.push(t);
    check();
  }
  return tiles;
}

/** The roads, the paths and the tunnel mouths of a world, cut to a box of a pair's plane. */
export class NearLines {
  private readonly mouths: Vec3d[] = [];
  /** Per link, how far its points lie from its first (m). */
  private readonly reach: Float32Array;

  constructor(private readonly al: Alignments | null) {
    this.reach = new Float32Array(al?.count ?? 0);
    if (!al) return;
    for (const m of tunnelMouths(al)) this.mouths.push(alignedPoint(al, m.link, m.apex));
    for (let k = 0; k < al.count; k++)
      for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
        const [x, y, z] = [al.offset[i * 3]!, al.offset[i * 3 + 1]!, al.offset[i * 3 + 2]!];
        this.reach[k] = Math.max(this.reach[k]!, exact.hypot(x, y, z));
      }
  }

  of(frame: SettlementFrame, box: LayAsk['box']): Pick<LayAsk, 'rails' | 'shut'> {
    const rails: number[] = [];
    const shut: number[] = [];
    const inside = ([x, y]: readonly [number, number], more = 0): boolean =>
      x > box[0] - more && y > box[1] - more && x < box[2] + more && y < box[3] + more;
    // The plane holds only what lies on its side of the globe.
    const ahead = (d: Vec3d) => d.x * frame.cx + d.y * frame.cy + d.z * frame.cz > 0.5;
    const { al } = this;
    const p = new Vec3d();
    if (al)
      for (let k = 0; k < al.count; k++) {
        const first = al.offsets[k]!;
        const last = al.offsets[k + 1]!;
        if (last - first < 2) continue;
        alignedPoint(al, k, first, p);
        // A little more for the plane, which stretches with the distance.
        const more = 1.05 * this.reach[k]! + 50;
        if (!ahead(p) || !inside(frame.toPlane(p.x, p.y, p.z), more)) continue;
        let on = false;
        for (let i = first; i < last; i++) {
          const place = frame.toPlane(...xyz(alignedPoint(al, k, i, p)));
          // The ground carries it there, by a line that was routed.
          const ground =
            al.structure[i] === STRUCTURE.Corridor && al.cls[i] !== UNROUTED && inside(place);
          if (ground) rails.push(...place);
          else if (on) rails.push(NaN, NaN);
          on = ground;
        }
        if (on) rails.push(NaN, NaN);
      }
    for (const d of this.mouths) {
      if (!ahead(d)) continue;
      const place = frame.toPlane(d.x, d.y, d.z);
      if (inside(place, LAY.mouthOff)) shut.push(...place, LAY.mouthOff);
    }
    return { rails: Float32Array.from(rails), shut: Float32Array.from(shut) };
  }
}

const xyz = (d: Vec3d): [number, number, number] => [d.x, d.y, d.z];
