/**
 * The terrain's openings (`world/edits/openings.ts`: the tunnels' mouths, and any others) in
 * its road buffers. The terrain's fragment stage is at WebGPU's limit of eight storage
 * buffers, so the openings ride in the road tables' two: their segments after the roads'
 * segments, their per-tile lists after the roads' lists. A terrain mesh gets its own range
 * into those lists (`rangeFor`), next to its road range; the roads' loops never reach the
 * openings, and a tile without one loops over nothing.
 *
 * Lists are kept per tile at levels MOUTH_LEVELS (about 12, 6 and 3 km); a deeper
 * mesh uses its level-8 ancestor's list, a coarser one none (the interiors are drawn
 * within a few kilometers, where the terrain's tiles are fine).
 *
 * **Open and closed** (D-110). Every opening starts closed: its half-width in `segments` is
 * zero, which the shader's test never passes. `setOpen` opens or closes one by writing its
 * half-width back or zero, and `takeChanges` hands the renderer the span to upload. The
 * renderer opens the openings of a plug while the plug's interior is drawn (`plugSamples`
 * says where to check the drawn surface). Pure: no GPU.
 */
import { tileForDirection, tileKey, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { localFrame } from '../../../world/edits/frame';
import { OPENING, OPENING_FIELDS, OPENING_KIND } from '../../../world/edits/openings';
import type { Openings } from '../../../world/edits/openings';
import type { RiverRange } from '../../common/water/riverTables';

export const MOUTH_LEVELS: readonly number[] = [6, 7, 8];

/** The road tables' buffers as the road shading reads them. */
export interface SegmentBuffers {
  /** Two vec4 per segment. */
  readonly segments: Float32Array;
  readonly lists: Uint32Array;
}

/**
 * Lets `part`, a table that `whole` copied first and at the same offsets, read `whole`'s memory
 * in place of its own copy (WP-2.153): the roads, the exposure, the openings and the paths each
 * begin with the table before them, and the copies came to 130 MB on seed 1983.
 */
export function shareTables(whole: SegmentBuffers, part: SegmentBuffers | null): void {
  if (!part || part === whole) return;
  const own = part as { segments: Float32Array; lists: Uint32Array };
  own.segments = whole.segments.subarray(0, own.segments.length);
  own.lists = whole.lists.subarray(0, own.lists.length);
}

/**
 * The openings as the GPU reads segments: (a.xyz, half-width), (b.xyz, roof) per opening, from
 * `Openings`' (a.xyz, b.xyz, half-width, roof); every one open.
 */
export function mouthBuffer(mouths: Openings): Float32Array {
  const F = mouths.fields ?? OPENING_FIELDS;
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
  /** The roads' segments, then the openings' (two vec4 each), closed ones with a half-width of 0. */
  readonly segments: Float32Array;
  /** The roads' lists, then the openings' lists of segment indices into `segments`. */
  readonly lists: Uint32Array;
  /** Index of the first opening in `segments`. */
  readonly first: number;
  /** Whether each opening is open. */
  readonly open: Uint8Array;
  /** The plugs' ids, and the openings of each. */
  readonly plugs: ReadonlyMap<number, readonly number[]>;
  private readonly ranges = new Map<string, RiverRange>();
  private readonly widths: Float32Array;
  private changedLo = Infinity;
  private changedHi = -Infinity;
  private readonly samples = new Map<number, Vec3d[]>();
  private readonly cuts = new Map<number, { ends: readonly Vec3d[]; face: boolean }>();

  constructor(
    roads: SegmentBuffers | null,
    readonly openings: Openings,
    private readonly radius: number,
  ) {
    const mouths = openings;
    const roadSegs = roads?.segments ?? new Float32Array(8);
    const roadLists = roads?.lists ?? new Uint32Array(1);
    this.first = roadSegs.length / 8;
    const F = mouths.fields ?? OPENING_FIELDS;
    this.segments = new Float32Array(roadSegs.length + mouths.count * 8);
    this.segments.set(roadSegs);
    this.segments.set(mouthBuffer(mouths), roadSegs.length);
    this.open = new Uint8Array(mouths.count);
    this.widths = new Float32Array(mouths.count);
    const plugs = new Map<number, number[]>();
    for (let i = 0; i < mouths.count; i++) {
      this.widths[i] = mouths.data[i * F + 6]!;
      this.segments[(this.first + i) * 8 + 3] = 0;
      const p = mouths.plug[i]!;
      let l = plugs.get(p);
      if (!l) plugs.set(p, (l = []));
      l.push(i);
    }
    this.plugs = plugs;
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
      const reach = (mouths.data[o + 6]! + OPENING.margin + 20) / radius;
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

  /** Opens or closes opening `i` (an index into `openings`). */
  setOpen(i: number, open: boolean): void {
    if ((this.open[i] === 1) === open) return;
    this.open[i] = open ? 1 : 0;
    this.segments[(this.first + i) * 8 + 3] = open ? this.widths[i]! : 0;
    this.changedLo = Math.min(this.changedLo, i);
    this.changedHi = Math.max(this.changedHi, i);
  }

  /** Opens or closes every opening (tests and previews). */
  setAllOpen(open: boolean): void {
    for (let i = 0; i < this.open.length; i++) this.setOpen(i, open);
  }

  /**
   * The span of `segments` (start and count, in floats) changed since the last call, or null:
   * what the renderer uploads.
   */
  takeChanges(): { start: number; count: number } | null {
    if (this.changedHi < this.changedLo) return null;
    const start = (this.first + this.changedLo) * 8;
    const count = (this.changedHi - this.changedLo + 1) * 8;
    this.changedLo = Infinity;
    this.changedHi = -Infinity;
    return { start, count };
  }

  /** Whether any opening of the list range `r` (from `rangeFor`) is open. */
  anyOpen(r: RiverRange): boolean {
    for (let k = r.start; k < r.start + r.count; k++)
      if (this.open[this.lists[k]! - this.first] === 1) return true;
    return false;
  }

  /**
   * Where the drawn surface must be accurate for plug `plug`'s openings into the hill to open
   * (D-110): the ends of each of them, and points at its half-width either side of its middle
   * (unit directions). Empty for a plug of cuttings alone.
   */
  plugSamples(plug: number): readonly Vec3d[] {
    let s = this.samples.get(plug);
    if (s) return s;
    s = [];
    const o = this.openings;
    const F = o.fields ?? OPENING_FIELDS;
    for (const i of this.plugs.get(plug) ?? []) {
      if (o.kind[i] === OPENING_KIND.cutting) continue;
      const f = i * F;
      const a = new Vec3d(o.data[f]!, o.data[f + 1]!, o.data[f + 2]!).normalize();
      const b = new Vec3d(o.data[f + 3]!, o.data[f + 4]!, o.data[f + 5]!).normalize();
      s.push(a, b);
      const mid = a.clone().add(b).normalize();
      const along = b.clone().sub(a);
      along.addScaled(mid, -along.dot(mid));
      const across =
        along.length() > 1e-12 ? along.normalize().cross(mid) : localFrame(mid).east.clone();
      const w = (o.data[f + 6]! + OPENING.margin) / this.radius;
      s.push(
        mid.clone().addScaled(across, w).normalize(),
        mid.clone().addScaled(across, -w).normalize(),
      );
    }
    this.samples.set(plug, s);
    return s;
  }

  /**
   * Where the drawn surface is read for cutting box `i` (`OPENING_KIND.cutting`): its two ends
   * (unit directions), and whether it is its plug's first, the box at the face (WP-2.97a).
   */
  cuttingSamples(i: number): { ends: readonly Vec3d[]; face: boolean } {
    let s = this.cuts.get(i);
    if (s) return s;
    const o = this.openings;
    const f = i * (o.fields ?? OPENING_FIELDS);
    const ends = [
      new Vec3d(o.data[f]!, o.data[f + 1]!, o.data[f + 2]!).normalize(),
      new Vec3d(o.data[f + 3]!, o.data[f + 4]!, o.data[f + 5]!).normalize(),
    ];
    const first = (this.plugs.get(o.plug[i]!) ?? []).find(
      (j) => o.kind[j] === OPENING_KIND.cutting,
    );
    s = { ends, face: first === i };
    this.cuts.set(i, s);
    return s;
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

/**
 * Takes the span of `tables` changed since the last call (`takeChanges`) and writes it into
 * `bound`, the buffers the terrain's shading reads: `tables` itself, or, in a world with paths,
 * their merged copy (`PathTables`, WP-2.6), which holds `tables`' segments first, at the same
 * offsets. Returns the span to upload from `bound`, or null. Without the copy the openings'
 * half-widths stayed in a buffer nothing read, and no mouth ever opened in a world with paths.
 */
export function takeOpenings(
  tables: TunnelTables,
  bound: SegmentBuffers,
): { start: number; count: number } | null {
  const changed = tables.takeChanges();
  if (changed && bound !== tables)
    bound.segments.set(
      tables.segments.subarray(changed.start, changed.start + changed.count),
      changed.start,
    );
  return changed;
}
