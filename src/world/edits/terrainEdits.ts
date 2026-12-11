/**
 * Terrain edits and the one height function.
 *
 * `TerrainEdits.apply(dir, h)` takes the unedited height `h` at unit
 * direction `dir` (the finest tile data with its render detail, or the global
 * grid where no tile is loaded) and returns the edited height, composed in a
 * fixed order:
 *
 * 1. Corridors (roads, canals), composed by priority like layers of paint
 *    (P-042's continuous blend, WP-2.91): lowest priority first, each
 *    priority's weighted mean target pulling the ground so far in proportion
 *    to its strongest weight, W = 1 − Π(1 − w). A fading corridor hands the
 *    ground back to what lies under it, never suppresses it.
 * 2. The bores' rock hold (WP-2.89): over a tunnel's tube the ground is held
 *    to at least the crown plus a margin of rock — a pure raise, so no cutting
 *    is touched — because the tiles' synthesis carves gullies the bore's siting
 *    cannot see and a trench crossing the bore would hang the tube out of the
 *    flank. It ramps to nothing within `alongFade` meters of each face, so the
 *    mouths' own shaping always wins at a portal.
 * 3. Protected river channels: where the corridors or the holds raised the
 *    ground inside a carved channel or its inner banks, it is held at the
 *    carved height (the kernel's carve stays the minimum, so no embankment or
 *    hold dams a river; the hold before the protection since WP-2.91).
 * 4. The mouths' terraform (D-475): the hillside round a tunnel's portal cut
 *    under its graded shoulder, a pure cut (the `min` of edits/mouth.ts), so
 *    nothing above it — the road, its bench, a held channel — is touched.
 * 5. Pads (level ground a game asks for; later shelves, yards and lock chambers) over them: on a
 *    pad the surface is exactly the pad's elevation. Pads do not overlap in
 *    practice; if they do, the first one wins. Pads are exempt from step 2,
 *    since a pad placed on the coarse pass cannot see the rendered river it
 *    may lie across, and a held channel would cut it.
 *
 * Only land is edited: a height at or below sea level is returned unchanged,
 * so a coastal pad meets the sea at its own edge. Every function here is pure
 * in (dir, h), so every tile level, the geomorph target, trees, buildings, the
 * camera and the ground anything moving reads agree without exchanging data.
 * `forTile` keeps only the edits that reach a tile, so other tiles cost
 * nothing and build byte-identical meshes.
 */
import { cubeFaceUvToDirection } from '../../core/coords';
import {
  neighborTile,
  tileForDirection,
  tileKey,
  tileKeyString,
  tileSampleDirection,
  TILE_TEXELS,
} from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { channelHold, channelsForTile } from './channels';
import type { ChannelSource } from './channels';
import {
  corridorAt,
  corridorSegments,
  CORRIDOR_SEGMENT_FIELDS,
  validateCorridor,
} from './corridor';
import type { CorridorEdit } from './corridor';
import { GroundLayers, NO_INTERIORS } from './ground';
import type { GroundInteriors } from './ground';
import { mouthAt, prepareMouth } from './mouth';
import type { MouthEdit, PreparedMouth } from './mouth';
import { padWeight, preparePad } from './pad';
import type { PadEdit, PreparedPad } from './pad';
import { boreHoldRaise, boreSegments, BORE_SEGMENT_FIELDS } from './boreHold';
import type { BoreHoldEdit } from './boreHold';

/** A height function restricted to one tile's edits: (direction, unedited height) → height. */
export type EditFn = (dir: Readonly<Vec3d>, h: number) => number;

/**
 * The edits that reach one tile as lists (`TerrainEdits.tileLists`): what `forTile` applies,
 * for the GPU twin (gpuEdits.ts).
 */
export interface TileEditLists {
  pads: readonly PreparedPad[];
  /** Corridor segments by corridor, sorted by priority, then corridor; ids index `corridorTable`. */
  groups: readonly { priority: number; ids: readonly number[] }[];
  /** The mouths' terraform (D-475), prepared; the GPU twin packs them per anchor. */
  mouths: readonly PreparedMouth[];
  /** Protected channel segments; ids index `channelSegments`. */
  channels: readonly number[];
  /** The bores' rock holds (WP-2.89); ids index `boreTable`. */
  bores: readonly number[];
}

/** Corridor segments are listed per tile of this level by their endpoints. */
export const CORRIDOR_INDEX_LEVEL = 5;
/**
 * Coarsest mesh level that draws corridors: level-5 vertices are about 380 m
 * apart, wider than any formation. Coarser tiles and their morph targets
 * leave them out alike, so a tile and its own parent surface agree.
 */
export const CORRIDOR_MIN_LEVEL = CORRIDOR_INDEX_LEVEL;
/** Longest corridor segment (m): longer ones are split, so a chord sags at most L² / 8R (3 cm). */
export const CORRIDOR_MAX_SEGMENT = 500;
/** Tile level whose lists serve point queries (`apply`, `cover`). */
const POINT_LEVEL = 6;
const POINT_CACHE = 512;

export interface TerrainEditsOptions {
  radius: number;
  pads?: readonly PadEdit[];
  corridors?: readonly CorridorEdit[];
  /** The tunnel mouths' terraform (D-475). */
  mouths?: readonly MouthEdit[];
  /** The bores' rock holds (WP-2.89): rock held over every tunnel's tube. */
  bores?: readonly BoreHoldEdit[];
  /** The river index whose carved channels stay last; none protects nothing. */
  channels?: ChannelSource | null;
  /**
   * The tunnels' interiors and the terrain's openings (D-262): the layered ground's (`layers`,
   * ground.ts). They change no height: the terrain under an opening is discarded, not edited.
   */
  interiors?: GroundInteriors;
}

/** The corridor segments near a tile, grouped by corridor (each group sorted by id). */
interface NearCorridors {
  groups: { priority: number; ids: number[] }[];
}

interface Near {
  corridors: NearCorridors;
  /** The mouths' terraform near the point, listed on first need. */
  mouths: () => readonly PreparedMouth[];
  /** Channel segments near the tile, listed on first need. */
  channels: () => readonly number[];
  /** The bores' hold segments near the tile, listed on first need. */
  bores: () => readonly number[];
}

/** The bounding cap of tile `k` with its border: center and angular radius. */
function tileCap(k: TileKey): { c: Vec3d; angle: number } {
  const c = tileSampleDirection(k, TILE_TEXELS / 2, TILE_TEXELS / 2);
  let capCos = 1;
  const corner = new Vec3d();
  for (const [sx, sy] of [
    [-2, -2],
    [TILE_TEXELS + 2, -2],
    [-2, TILE_TEXELS + 2],
    [TILE_TEXELS + 2, TILE_TEXELS + 2],
  ] as const) {
    tileSampleDirection(k, sx, sy, corner);
    capCos = Math.min(capCos, c.dot(corner));
  }
  return { c, angle: Math.acos(Math.min(1, capCos)) };
}

export class TerrainEdits {
  readonly radius: number;
  /** The layered ground's interiors and openings (ground.ts, D-111). */
  readonly layers: GroundLayers;
  readonly pads: readonly PadEdit[];
  private readonly prepared: PreparedPad[];
  private readonly seg: Float64Array;
  private readonly segCount: number;
  private readonly priorities: number[];
  private readonly byTile = new Map<string, number[]>();
  /** The mouths' terraform (D-475), prepared, indexed by the apex's tile. */
  private readonly mouthPrepared: PreparedMouth[];
  private readonly mouthByTile = new Map<string, PreparedMouth[]>();
  /** The bores' rock holds (WP-2.89), as a segment table indexed like the corridors'. */
  private readonly boreSeg: Float64Array;
  private readonly boreSegCount: number;
  private readonly boreByTile = new Map<string, number[]>();
  private readonly channels: ChannelSource | null;
  private readonly pointCache = new Map<string, Near>();

  constructor(opts: TerrainEditsOptions) {
    this.radius = opts.radius;
    this.layers = new GroundLayers(opts.radius, opts.interiors ?? NO_INTERIORS);
    this.pads = opts.pads ?? [];
    this.prepared = this.pads.map((p) => preparePad(p, opts.radius));
    const corridors = (opts.corridors ?? []).map((c, i) => {
      validateCorridor(c, i);
      return splitCorridor(c, opts.radius);
    });
    this.priorities = corridors.map((c) => c.priority);
    this.seg = corridorSegments(corridors);
    this.segCount = this.seg.length / CORRIDOR_SEGMENT_FIELDS;
    this.mouthPrepared = (opts.mouths ?? []).map((m) => prepareMouth(m, opts.radius));
    this.boreSeg = boreSegments(opts.bores ?? [], opts.radius);
    this.boreSegCount = this.boreSeg.length / BORE_SEGMENT_FIELDS;
    this.channels = opts.channels ?? null;
    const d = new Vec3d();
    for (const m of this.mouthPrepared) {
      const key = tileKeyString(tileForDirection(d.set(m.ax, m.ay, m.az), CORRIDOR_INDEX_LEVEL));
      let list = this.mouthByTile.get(key);
      if (!list) this.mouthByTile.set(key, (list = []));
      list.push(m);
    }
    const indexSegments = (
      seg: Float64Array,
      fields: number,
      into: Map<string, number[]>,
    ): void => {
      const count = seg.length / fields;
      for (let s = 0; s < count; s++) {
        const keys = new Set<string>();
        for (const e of [0, 3]) {
          const o = s * fields + e;
          d.set(seg[o]!, seg[o + 1]!, seg[o + 2]!);
          keys.add(tileKeyString(tileForDirection(d, CORRIDOR_INDEX_LEVEL)));
        }
        for (const key of keys) {
          let list = into.get(key);
          if (!list) into.set(key, (list = []));
          list.push(s);
        }
      }
    };
    indexSegments(this.seg, CORRIDOR_SEGMENT_FIELDS, this.byTile);
    indexSegments(this.boreSeg, BORE_SEGMENT_FIELDS, this.boreByTile);
  }

  /** Number of edit records (pads, corridors, mouths and bores). */
  get count(): number {
    return this.prepared.length + this.priorities.length + this.mouthPrepared.length + this.boreSegCount;
  }

  get padCount(): number {
    return this.prepared.length;
  }

  get corridorCount(): number {
    return this.priorities.length;
  }

  get mouthCount(): number {
    return this.mouthPrepared.length;
  }

  /** The edited height at unit direction `dir`, given the unedited height `h` there. */
  apply(dir: Readonly<Vec3d>, h: number): number {
    if (h <= 0) return h;
    const near = this.near(dir);
    return this.applyTo(this.prepared, near.corridors, near.mouths, near.channels, near.bores, dir, h);
  }

  /** How much of the ground at `dir` is bare formation: 1 on a pad or a corridor's formation. */
  cover(dir: Readonly<Vec3d>): number {
    let c = 0;
    for (const p of this.prepared) c = Math.max(c, 1 - padWeight(p, dir, this.radius));
    if (c >= 1 || this.segCount === 0) return c;
    for (const g of this.near(dir).corridors.groups) {
      const r = corridorAt(this.seg, g.ids, dir, 0, this.radius);
      if (r) c = Math.max(c, r.cover);
    }
    return c;
  }

  /**
   * The edits restricted to those that reach tile `t` (any level), or null
   * when none does, so unedited tiles pay nothing.
   */
  forTile(t: TileKey): EditFn | null {
    const pads = this.padsForTile(t);
    const corridors = this.corridorsForTile(t);
    const mouths = this.mouthsForTile(t);
    const bores = this.boresForTile(t);
    if (
      pads.length === 0 &&
      corridors.groups.length === 0 &&
      mouths.length === 0 &&
      bores.length === 0
    )
      return null;
    const channels = this.channelLister(t);
    return (dir, h) =>
      h <= 0 ? h : this.applyTo(pads, corridors, () => mouths, channels, () => bores, dir, h);
  }

  /** What `forTile(t)` applies, as lists (null where it is null), for the GPU twin. */
  tileLists(t: TileKey): TileEditLists | null {
    const pads = this.padsForTile(t);
    const corridors = this.corridorsForTile(t);
    const mouths = this.mouthsForTile(t);
    const bores = this.boresForTile(t);
    if (
      pads.length === 0 &&
      corridors.groups.length === 0 &&
      mouths.length === 0 &&
      bores.length === 0
    )
      return null;
    return {
      pads,
      groups: corridors.groups,
      mouths,
      channels: this.channelLister(t)(),
      bores,
    };
  }

  /** The corridors' segment table (CORRIDOR_SEGMENT_FIELDS per segment, split as applied). */
  get corridorTable(): Float64Array {
    return this.seg;
  }

  /** The protected channels' segments, or null where nothing is protected. */
  get channelSegments(): ChannelSource['segments'] | null {
    return this.channels?.segments ?? null;
  }

  /** The bores' hold segments (BORE_SEGMENT_FIELDS each), split as applied. */
  get boreTable(): Float64Array {
    return this.boreSeg;
  }

  /** The pads whose reach meets tile `t`'s cap, in order. */
  private padsForTile(t: TileKey): PreparedPad[] {
    if (this.prepared.length === 0) return [];
    const n = 1 << t.level;
    const c = cubeFaceUvToDirection(t.face, (t.x + 0.5) / n, (t.y + 0.5) / n);
    const corner = cubeFaceUvToDirection(t.face, t.x / n, t.y / n);
    // Half-diagonal of the tile as an angle, with slack for the face warp.
    const half = 1.2 * Math.acos(Math.min(1, c.dot(corner)));
    return this.prepared.filter((p) => {
      const dot = p.cx * c.x + p.cy * c.y + p.cz * c.z;
      return Math.acos(Math.min(1, dot)) <= half + p.reach;
    });
  }

  private applyTo(
    pads: readonly PreparedPad[],
    corridors: NearCorridors,
    mouths: () => readonly PreparedMouth[],
    channels: () => readonly number[],
    bores: () => readonly number[],
    dir: Readonly<Vec3d>,
    h: number,
  ): number {
    let e = h;
    // The corridors by priority, lowest first, like layers of paint (P-042's continuous blend,
    // WP-2.91): each priority's corridors pull the ground so far toward their weighted mean
    // target in proportion to W = 1 − Π(1 − w), so a corridor fading out hands the ground back
    // to whatever lies under it — a road of lower rank, or the terrain — and never suppresses it.
    const groups = corridors.groups;
    for (let i = 0; i < groups.length; ) {
      const p = groups[i]!.priority;
      let num = 0;
      let den = 0;
      let keep = 1;
      for (; i < groups.length && groups[i]!.priority === p; i++) {
        const r = corridorAt(this.seg, groups[i]!.ids, dir, e, this.radius);
        if (!r || r.weight <= 0) continue;
        num += r.weight * r.target;
        den += r.weight;
        keep *= 1 - r.weight;
      }
      if (den > 0) e += (1 - keep) * (num / den - e);
    }
    // The bores' rock hold (WP-2.89): a pure raise under the tube, before the channels'
    // protection (WP-2.91), so no hold raises the ground inside a carved channel either.
    const boreIds = bores();
    if (boreIds.length > 0) e = boreHoldRaise(this.boreSeg, boreIds, dir, e, this.radius);
    if (e > h && this.channels) {
      const ids = channels();
      if (ids.length > 0) {
        const hold = channelHold(this.channels.segments, ids, dir, this.radius);
        if (hold > 0) e -= hold * (e - h);
      }
    }
    // The mouths' terraform: a pure cut over whatever the corridors shaped (D-475).
    for (const m of mouths()) {
      const at = mouthAt(m, dir, this.radius);
      if (at) e -= at.weight * Math.max(0, e - at.cap);
    }
    for (const p of pads) {
      const w = padWeight(p, dir, this.radius);
      if (w >= 1) continue;
      e = p.pad.elevation + (e - p.pad.elevation) * w;
      break;
    }
    return e;
  }

  /** Corridor segments that can reach tile `t`, grouped by corridor. */
  private corridorsForTile(t: TileKey): NearCorridors {
    if (this.segCount === 0 || t.level < CORRIDOR_MIN_LEVEL) return { groups: [] };
    const shift = t.level - CORRIDOR_INDEX_LEVEL;
    const anc = tileKey(t.face, CORRIDOR_INDEX_LEVEL, t.x >> shift, t.y >> shift);
    const cand = new Set<number>();
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const k = dx === 0 && dy === 0 ? anc : neighborTile(anc, dx, dy);
        for (const s of this.byTile.get(tileKeyString(k)) ?? []) cand.add(s);
      }
    }
    const { c, angle } = tileCap(t);
    const seg = this.seg;
    const byCorridor = new Map<number, number[]>();
    for (const s of [...cand].sort((x, y) => x - y)) {
      const o = s * CORRIDOR_SEGMENT_FIELDS;
      const ax = seg[o]!;
      const ay = seg[o + 1]!;
      const az = seg[o + 2]!;
      const bx = seg[o + 3]!;
      const by = seg[o + 4]!;
      const bz = seg[o + 5]!;
      const len = Math.acos(Math.min(1, ax * bx + ay * by + az * bz));
      const nearer = Math.min(
        Math.acos(Math.min(1, c.x * ax + c.y * ay + c.z * az)),
        Math.acos(Math.min(1, c.x * bx + c.y * by + c.z * bz)),
      );
      if (nearer > angle + len + seg[o + 11]! / this.radius) continue;
      const ci = seg[o + 14]!;
      let list = byCorridor.get(ci);
      if (!list) byCorridor.set(ci, (list = []));
      list.push(s);
    }
    // By priority, lowest first, then by corridor: the order applyTo paints them in.
    const groups = [...byCorridor.entries()]
      .map(([ci, ids]) => ({ ci, priority: this.priorities[ci]!, ids }))
      .sort((a, b) => a.priority - b.priority || a.ci - b.ci)
      .map(({ priority, ids }) => ({ priority, ids }));
    return { groups };
  }

  private channelLister(t: TileKey): () => readonly number[] {
    const src = this.channels;
    if (!src) return () => [];
    let ids: number[] | null = null;
    return () => (ids ??= channelsForTile(src, t, this.radius));
  }

  /** The bores' hold segments that can reach tile `t`, by the index tile and its neighbors. */
  private boresForTile(t: TileKey): number[] {
    if (this.boreSegCount === 0 || t.level < CORRIDOR_INDEX_LEVEL) return [];
    const shift = t.level - CORRIDOR_INDEX_LEVEL;
    const anc = tileKey(t.face, CORRIDOR_INDEX_LEVEL, t.x >> shift, t.y >> shift);
    const cand = new Set<number>();
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const k = dx === 0 && dy === 0 ? anc : neighborTile(anc, dx, dy);
        for (const s of this.boreByTile.get(tileKeyString(k)) ?? []) cand.add(s);
      }
    // Chords longer than the index tile's reach still reach over a border: keep
    // those whose either end is within a chord of the tile's cap.
    const { c, angle } = tileCap(t);
    const seg = this.boreSeg;
    const out: number[] = [];
    for (const s of [...cand].sort((x, y) => x - y)) {
      const o = s * BORE_SEGMENT_FIELDS;
      const len = Math.acos(
        Math.min(1, seg[o]! * seg[o + 3]! + seg[o + 1]! * seg[o + 4]! + seg[o + 2]! * seg[o + 5]!),
      );
      const nearer = Math.min(
        Math.acos(Math.min(1, c.x * seg[o]! + c.y * seg[o + 1]! + c.z * seg[o + 2]!)),
        Math.acos(Math.min(1, c.x * seg[o + 3]! + c.y * seg[o + 4]! + c.z * seg[o + 5]!)),
      );
      if (nearer > angle + len + seg[o + 13]! / this.radius) continue;
      out.push(s);
    }
    return out;
  }

  /** The mouths' terraform that can reach tile `t`, by the apex's tile and its neighbors. */
  private mouthsForTile(t: TileKey): PreparedMouth[] {
    if (this.mouthPrepared.length === 0 || t.level < CORRIDOR_INDEX_LEVEL) return [];
    const shift = t.level - CORRIDOR_INDEX_LEVEL;
    const anc = tileKey(t.face, CORRIDOR_INDEX_LEVEL, t.x >> shift, t.y >> shift);
    const out: PreparedMouth[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const k = dx === 0 && dy === 0 ? anc : neighborTile(anc, dx, dy);
        for (const m of this.mouthByTile.get(tileKeyString(k)) ?? []) out.push(m);
      }
    return out;
  }

  /** Edits near a point, by the level-POINT_LEVEL tile under it (cached). */
  private near(dir: Readonly<Vec3d>): Near {
    const t = tileForDirection(dir, POINT_LEVEL);
    const key = tileKeyString(t);
    let n = this.pointCache.get(key);
    if (!n) {
      if (this.pointCache.size >= POINT_CACHE) this.pointCache.clear();
      let mouths: PreparedMouth[] | null = null;
      let boreList: number[] | null = null;
      n = {
        corridors: this.corridorsForTile(t),
        mouths: () => (mouths ??= this.mouthsForTile(t)),
        channels: this.channelLister(t),
        bores: () => (boreList ??= this.boresForTile(t)),
      };
      this.pointCache.set(key, n);
    }
    return n;
  }
}

/** A corridor with segments no longer than CORRIDOR_MAX_SEGMENT, points renormalized. */
function splitCorridor(c: CorridorEdit, radius: number): CorridorEdit {
  const n = c.elevation.length;
  const pts: number[] = [];
  const z: number[] = [];
  const a = new Vec3d();
  const b = new Vec3d();
  const p = new Vec3d();
  for (let i = 0; i < n; i++) {
    b.set(c.points[i * 3]!, c.points[i * 3 + 1]!, c.points[i * 3 + 2]!);
    if (i > 0) {
      const len = a.distanceTo(b) * radius;
      const parts = Math.ceil(len / CORRIDOR_MAX_SEGMENT);
      for (let k = 1; k < parts; k++) {
        const f = k / parts;
        p.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f).normalize();
        pts.push(p.x, p.y, p.z);
        z.push(c.elevation[i - 1]! + (c.elevation[i]! - c.elevation[i - 1]!) * f);
      }
    }
    pts.push(b.x, b.y, b.z);
    z.push(c.elevation[i]!);
    a.set(b.x, b.y, b.z);
  }
  return { ...c, points: Float64Array.from(pts), elevation: Float64Array.from(z) };
}
