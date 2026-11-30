/**
 * The tunnel mouths in the terrain's road buffers. The terrain's fragment stage is
 * at WebGPU's limit of eight storage buffers, so the mouths' chords
 * (`tunnelMouthSegments`) ride in the road tables' two: their segments after the
 * roads' segments, their per-tile lists after the roads' lists. A terrain mesh gets
 * its own range into those lists (`rangeFor`), next to its road range; the roads'
 * loops never reach the mouths, and a tile without a mouth loops over nothing.
 *
 * Lists are kept per tile at levels MOUTH_LEVELS (about 12, 6 and 3 km); a deeper
 * mesh uses its level-8 ancestor's list, a coarser one none (the bores are drawn
 * within a few kilometers, where the terrain's tiles are fine). Pure: no GPU.
 */
import { tileForDirection, tileKey, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import type { RiverSegments } from '../../../world/riverIndex';
import { localFrame } from '../../../world/edits/frame';
import type { RiverRange } from '../../common/water/riverTables';
import { TUNNEL } from './tunnelRecords';

export const MOUTH_LEVELS: readonly number[] = [6, 7, 8];

/** The road tables' buffers as the road shading reads them. */
export interface SegmentBuffers {
  /** Two vec4 per segment. */
  readonly segments: Float32Array;
  readonly lists: Uint32Array;
}

/**
 * The mouths' chords as the GPU reads segments: (a.xyz, half-width), (b.xyz, spring) per
 * chord, from RiverSegments' (a.xyz, b.xyz, half-width, spring).
 */
export function mouthBuffer(mouths: RiverSegments): Float32Array {
  const F = mouths.fields ?? 8;
  const out = new Float32Array(mouths.count * 8);
  for (let i = 0; i < mouths.count; i++) {
    const o = i * F;
    const d = mouths.data;
    out.set(
      [d[o]!, d[o + 1]!, d[o + 2]!, d[o + 6]!, d[o + 3]!, d[o + 4]!, d[o + 5]!, d[o + 7]!],
      i * 8,
    );
  }
  return out;
}

export class TunnelTables implements SegmentBuffers {
  /** The roads' segments, then the mouths' (two vec4 each, as `tunnelMouthSegments` gives). */
  readonly segments: Float32Array;
  /** The roads' lists, then the mouths' lists of segment indices into `segments`. */
  readonly lists: Uint32Array;
  /** Index of the first mouth segment in `segments`. */
  readonly first: number;
  private readonly ranges = new Map<string, RiverRange>();

  constructor(roads: SegmentBuffers | null, mouths: RiverSegments, radius: number) {
    const roadSegs = roads?.segments ?? new Float32Array(8);
    const roadLists = roads?.lists ?? new Uint32Array(1);
    this.first = roadSegs.length / 8;
    const F = mouths.fields ?? 8;
    this.segments = new Float32Array(roadSegs.length + mouths.count * 8);
    this.segments.set(roadSegs);
    this.segments.set(mouthBuffer(mouths), roadSegs.length);
    const byTile = new Map<string, number[]>();
    const p = new Vec3d();
    const q = new Vec3d();
    for (let i = 0; i < mouths.count; i++) {
      const o = i * F;
      const a = new Vec3d(mouths.data[o]!, mouths.data[o + 1]!, mouths.data[o + 2]!).normalize();
      const b = new Vec3d(
        mouths.data[o + 3]!,
        mouths.data[o + 4]!,
        mouths.data[o + 5]!,
      ).normalize();
      const reach = (mouths.data[o + 6]! + TUNNEL.holeMargin + 20) / radius;
      for (const level of MOUTH_LEVELS) {
        const keys = new Set<string>();
        for (const f of [0, 0.5, 1]) {
          p.copy(a)
            .scale(1 - f)
            .addScaled(b, f)
            .normalize();
          const { east, north } = localFrame(p);
          for (let k = -1; k < 8; k++) {
            q.copy(p);
            if (k >= 0) {
              const ang = (k / 8) * 2 * Math.PI;
              q.addScaled(east, reach * Math.cos(ang))
                .addScaled(north, reach * Math.sin(ang))
                .normalize();
            }
            keys.add(tileKeyString(tileForDirection(q, level)));
          }
        }
        for (const key of keys) {
          let l = byTile.get(key);
          if (!l) byTile.set(key, (l = []));
          l.push(this.first + i);
        }
      }
    }
    const all: number[] = [];
    for (const [key, ids] of byTile) {
      this.ranges.set(key, { start: roadLists.length + all.length, count: ids.length });
      all.push(...ids);
    }
    this.lists = new Uint32Array(roadLists.length + all.length);
    this.lists.set(roadLists);
    this.lists.set(all, roadLists.length);
  }

  /** The mouth segments a mesh of tile `t` loops over: its level's list, or its level-8 ancestor's. */
  rangeFor(t: TileKey): RiverRange {
    const top = MOUTH_LEVELS[MOUTH_LEVELS.length - 1]!;
    if (t.level < MOUTH_LEVELS[0]!) return { start: 0, count: 0 };
    const level = Math.min(t.level, top);
    const s = t.level - level;
    return (
      this.ranges.get(tileKeyString(tileKey(t.face, level, t.x >> s, t.y >> s))) ?? {
        start: 0,
        count: 0,
      }
    );
  }
}
