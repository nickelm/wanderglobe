/**
 * The planned water's drawing lists (`world/water/waterIndex.ts`): what
 * `plannedShading.ts` loops over per fragment. `riverTables.ts` serves worlds without a plan.
 *
 * - **Records.** One reach of water is `WATER_VEC4S` vec4s (`WATER_WORDS`), a chord over one or
 *   more of the plan's segments: ends in meters from the planet's center with their half-widths,
 *   the water's level and the clock of the patterns at both, then what the reach is. The loop
 *   reads the first two; the rest is read for the nearest reach alone.
 * - **Coarse lists**, levels 3 to 5: static, the global rivers' chords at a tolerance of the
 *   level's pixel, by index.
 * - **Fine lists**, levels 6 to 10: made when a tile is built. Each is a run of its own records in
 *   a pool of `capacity`, so a loop reads consecutive memory and no index. Rivers are in all of
 *   them; streams, which the plan builds region by region, from level 8. A mesh deeper than
 *   level 10 draws its ancestor's list.
 *
 * A range tells which it is: a start below `lists.length` points into the lists, one from there up
 * is a record (`start − lists.length`).
 *
 * A list is pinned while a tile drawn from it lives (`acquire`, `release`), so a range stored with
 * a tile stays valid. Lists no tile holds are kept until their room is needed, the longest unused
 * first.
 */
import { tileNumber } from '../../../core/tileNumber';
import { tileKey, tileKeyString, tileSampleDirection, TILE_TEXELS } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../../../world/riverIndex';
import type { RiverSegments } from '../../../world/riverIndex';
import { EX, EX_FLAGS, EXTRA_FIELDS, PATTERN_PERIOD } from '../../../world/water/types';
import { chordEnd } from './chords';
import type { ChordLimits } from './chords';
import { forTilesAround } from './riverTables';
import type { RiverRange } from './riverTables';

export const WATER_VEC4S = 5;
export const WATER_WORDS = WATER_VEC4S * 4;
/** A record's words. */
export const WREC = {
  /** Ends in meters from the planet's center, each with its half-width (m); a belt's `halfB` is negative. */
  a: 0,
  halfA: 3,
  b: 4,
  halfB: 7,
  /** The water's level (m) and the patterns' clock (widths) at the ends. */
  surfA: 8,
  surfB: 9,
  turnsA: 10,
  turnsB: 11,
  /**
   * Threads, the white water at the ends (`packEnds`), the type word (`ChannelType` + `EX_FLAGS`)
   * and the river's phase.
   */
  braid: 12,
  white: 13,
  type: 14,
  phase: 15,
  /** The bend at the ends (−1 to 1, positive where the left bank is the outer one). */
  skewA: 16,
  skewB: 17,
  /** Depth at the thalweg (m). */
  depth: 18,
  /** Suspended sediment (whole mg/l) plus the water's speed over `SPEED_UNIT` (m/s). */
  silt: 19,
} as const;
export const SPEED_UNIT = 16;
/** Steps of the white water at a record's first end: the whole part of its word. */
export const WHITE_STEPS = 1000;
/**
 * The braid from which a reach is a belt of threads and bars (`packSections`' lower bound): it is
 * looked for apart from the channels, which run on over its bars to a thread.
 */
export const BELT_BRAID = 0.3;

export const WATER_LISTS = {
  /** Levels with static lists, and their chords' tolerance (m), about half a pixel there. */
  coarse: [3, 4, 5] as readonly number[],
  coarseTolerance: [130, 65, 32] as readonly number[],
  coarseLength: 6000,
  /** Narrowest river in the coarse lists (m), the most chords in one, and a chord's extra reach (m). */
  coarseMinWidth: 25,
  coarseCap: 200,
  coarseMargin: 2000,
  /** Levels with lists made on demand, and their chords' tolerance (m); 0 keeps every segment. */
  fine: [6, 7, 8, 9, 10] as readonly number[],
  fineTolerance: [12, 6, 2.5, 0.6, 0] as readonly number[],
  fineLength: 1500,
  /** Extra reach of a river beyond its bank (m): its bar, the water's edge, antialiasing. */
  fineMargin: [170, 150, 120, 80, 80] as readonly number[],
  /** The coarsest level that draws streams, and a stream's extra reach (m). */
  streamLevel: 8,
  streamMargin: 40,
  /** How far a drawn edge passes the plan's half-width, as a share of it (`CHANNEL_SECTION.edge`). */
  edge: 0.16,
};

/** Segments simplified together: chords start anew at each multiple, so two tiles' lists agree. */
const GROUP = 16;

/** What the tables read of the water index. */
export interface PlannedRivers {
  readonly segments: RiverSegments;
  readonly source: {
    readonly segments: RiverSegments;
    readonly extra: Float32Array;
    forTile(k: TileKey, margin: number): number[];
    run?(id: number): readonly [number, number] | null;
  };
  forTile(k: TileKey, margin: number, radius: number): number[];
}

interface List {
  key: string;
  /** First record in the pool, and how many. */
  at: number;
  count: number;
  pins: number;
  used: number;
  /** Left empty for want of room: made when it is asked for again. */
  refused: boolean;
}

/** Lists held at most before the empty ones no tile holds are forgotten. */
const MOST_LISTS = 8192;

export interface WaterTableStats {
  /** Lists held, and the records in them. */
  lists: number;
  records: number;
  /** Lists made, given up for room, and refused for want of it. */
  built: number;
  evicted: number;
  refused: number;
  /** Time spent making lists (ms), the plan's streams included. */
  ms: number;
}

const NONE: RiverRange = { start: 0, count: 0 };

export class WaterTables {
  /** The static chords' records, then the pool's. */
  readonly records: Float32Array;
  /** The coarse lists: indices of records. */
  readonly lists: Uint32Array;
  /** Records before the pool. */
  readonly staticCount: number;
  readonly stats: WaterTableStats = {
    lists: 0,
    records: 0,
    built: 0,
    evicted: 0,
    refused: 0,
    ms: 0,
  };
  /** Called with the words written to `records` (first, count): the GPU's copy follows. */
  onWrite: ((first: number, count: number) => void) | null = null;
  /** The coarse lists' ranges by tile number (`tileNumber`). */
  private readonly coarse = new Map<number, RiverRange>();
  private readonly fine = new Map<string, List>();
  /** Free runs of the pool: [first, count), sorted by first. */
  private free: [number, number][];
  private clock = 0;
  private readonly widest: number;

  constructor(
    private readonly index: PlannedRivers,
    readonly radius: number,
    readonly capacity = 49_152,
  ) {
    const L = WATER_LISTS;
    const { data, count } = index.segments;
    const F = RIVER_SEGMENT_FIELDS;
    let widest = 0;
    for (let s = 0; s < count; s++) widest = Math.max(widest, data[s * F + 6]!, data[s * F + 7]!);
    this.widest = widest;
    const out: number[] = [];
    const lists: number[] = [];
    const a = new Vec3d();
    const b = new Vec3d();
    L.coarse.forEach((level, i) => {
      const from = out.length / WATER_WORDS;
      this.chords(
        0,
        count,
        { tolerance: L.coarseTolerance[i]!, length: L.coarseLength },
        out,
        L.coarseMinWidth,
        true,
      );
      const byTile = new Map<number, { ids: number[]; halves: number[] }>();
      for (let r = from; r < out.length / WATER_WORDS; r++) {
        const o = r * WATER_WORDS;
        const half = Math.max(out[o + WREC.halfA]!, Math.abs(out[o + WREC.halfB]!));
        a.set(out[o]!, out[o + 1]!, out[o + 2]!).normalize();
        b.set(out[o + 4]!, out[o + 5]!, out[o + 6]!).normalize();
        forTilesAround(a, b, level, half + L.coarseMargin, radius, (key) => {
          const c = byTile.get(key);
          if (!c) byTile.set(key, { ids: [r], halves: [half] });
          // The records come in order, so one already in a tile's list is its last.
          else if (c.ids[c.ids.length - 1] !== r) {
            c.ids.push(r);
            c.halves.push(half);
          }
        });
      }
      for (const [key, c] of byTile) {
        const order = c.ids.map((_, k) => k).sort((x, y) => c.halves[y]! - c.halves[x]! || x - y);
        const ids = order.slice(0, L.coarseCap).map((k) => c.ids[k]!);
        this.coarse.set(key, { start: lists.length, count: ids.length });
        for (const id of ids) lists.push(id);
      }
    });
    this.lists = Uint32Array.from(lists.length ? lists : [0]);
    this.staticCount = out.length / WATER_WORDS;
    this.records = new Float32Array((this.staticCount + capacity) * WATER_WORDS);
    this.records.set(out);
    this.free = [[this.staticCount, capacity]];
  }

  /**
   * The list a mesh of tile `t` draws. A fine list is made if it is not there; without a pin it may
   * be given up at any later call.
   */
  rangeFor(t: TileKey): RiverRange {
    const L = WATER_LISTS;
    if (t.level < L.fine[0]!) {
      if (!L.coarse.includes(t.level)) return NONE;
      return this.coarse.get(tileNumber(t)) ?? NONE;
    }
    return rangeOf(this.listFor(t), this.lists.length);
  }

  /** `rangeFor`, and the list stays in place until `release` is called as often as this. */
  acquire(t: TileKey): RiverRange {
    if (t.level < WATER_LISTS.fine[0]!) return this.rangeFor(t);
    const list = this.listFor(t);
    list.pins++;
    return rangeOf(list, this.lists.length);
  }

  /** Gives back a pin of `acquire(t)`. A tile of another world's tables is ignored. */
  release(t: TileKey): void {
    if (t.level < WATER_LISTS.fine[0]!) return;
    const list = this.fine.get(tileKeyString(listTile(t)));
    if (list && list.pins > 0) list.pins--;
  }

  private listFor(t: TileKey): List {
    const k = listTile(t);
    const key = tileKeyString(k);
    const known = this.fine.get(key);
    if (known && !known.refused) {
      known.used = ++this.clock;
      return known;
    }
    const t0 = performance.now();
    const out: number[] = [];
    this.collect(k, out);
    const count = out.length / WATER_WORDS;
    const at = count > 0 ? this.take(count) : this.staticCount;
    // A refused list keeps its pins, so a tile that got nothing gives back its own pin only.
    const list = known ?? { key, at: 0, count: 0, pins: 0, used: 0, refused: false };
    list.used = ++this.clock;
    list.refused = at === null;
    if (at === null) this.stats.refused++;
    else {
      list.at = at;
      list.count = count;
      if (count > 0) {
        this.records.set(out, at * WATER_WORDS);
        this.onWrite?.(at * WATER_WORDS, out.length);
      }
      this.stats.records += count;
      this.stats.built++;
    }
    if (!known) {
      if (this.fine.size >= MOST_LISTS) this.forget();
      this.fine.set(key, list);
      this.stats.lists++;
    }
    this.stats.ms += performance.now() - t0;
    return list;
  }

  /** The records of list tile `k`. */
  private collect(k: TileKey, out: number[]): void {
    const L = WATER_LISTS;
    const i = L.fine.indexOf(k.level);
    const R = this.radius;
    const margin = L.fineMargin[i]!;
    const reach = (this.widest / 2) * (1 + L.edge) + margin;
    const { source } = this.index;
    const ids =
      k.level < L.streamLevel ? this.index.forTile(k, reach, R) : source.forTile(k, reach);
    // Whole groups are simplified, whatever part of one the tile meets: a stream's is its link.
    const groups = new Set<number>();
    const runs = new Map<number, number>();
    for (const id of ids) {
      const r = source.run?.(id);
      if (r) runs.set(r[0], r[1]);
      else groups.add(Math.floor(id / GROUP));
    }
    const limits = { tolerance: L.fineTolerance[i]!, length: L.fineLength };
    const quad = new TileQuad(k, R);
    const found: number[] = [];
    // The groups end with the rivers where the source knows its links, else with its last segment.
    const last = source.run ? this.index.segments.count : source.segments.count;
    const parts: [number, number][] = [...groups]
      .sort((x, y) => x - y)
      .map((g) => [g * GROUP, Math.min(last, (g + 1) * GROUP)]);
    for (const part of [...parts, ...runs]) {
      found.length = 0;
      this.chords(part[0], part[1], limits, found);
      for (let o = 0; o < found.length; o += WATER_WORDS) {
        const half = Math.max(found[o + WREC.halfA]!, Math.abs(found[o + WREC.halfB]!));
        const stream = (found[o + WREC.type]! & EX_FLAGS.stream) !== 0;
        if (
          quad.within(
            found,
            o,
            half * (1 + L.edge) + (stream ? Math.min(margin, L.streamMargin) : margin),
          )
        )
          for (let w = 0; w < WATER_WORDS; w++) out.push(found[o + w]!);
      }
    }
  }

  /**
   * Appends the chords' records over segments [from, to), those in lakes and the sea left out.
   * With `mixed`, a chord may run over a change of the channel's type.
   */
  private chords(
    from: number,
    to: number,
    limits: ChordLimits,
    out: number[],
    minWidth = 0,
    mixed = false,
  ): void {
    const { source } = this.index;
    const d = source.segments.data;
    const e = source.extra;
    const F = RIVER_SEGMENT_FIELDS;
    const X = EXTRA_FIELDS;
    const R = this.radius;
    const typeOf = (s: number) => e[s * X + EX.type]!;
    // What a stream's reach runs on into is the ground's alone.
    const mask = ~((mixed ? 15 : 0) | EX_FLAGS.runsUp | EX_FLAGS.runsDown);
    const same = (s: number) => (typeOf(s) & mask) === (typeOf(s - 1) & mask);
    for (let s = from; s < to;) {
      if ((typeOf(s) & EX_FLAGS.drowned) !== 0) {
        s++;
        continue;
      }
      const end = limits.tolerance > 0 ? chordEnd(d, F, s, to, R, limits, same) : s;
      const a = s * F;
      const b = end * F;
      if (Math.max(d[a + 6]!, d[b + 7]!) >= minWidth) {
        const x = s * X;
        const y = end * X;
        const mean = (p: number, q: number = p) => 0.5 * (e[x + p]! + e[y + q]!);
        // The clock from its last whole period on, which the patterns cannot tell from it.
        const lap = Math.floor(e[x + EX.turnsA]! / PATTERN_PERIOD) * PATTERN_PERIOD;
        out.push(
          d[a]! * R,
          d[a + 1]! * R,
          d[a + 2]! * R,
          0.5 * d[a + 6]!,
          d[b + 3]! * R,
          d[b + 4]! * R,
          d[b + 5]! * R,
          mean(EX.braid) > BELT_BRAID ? -0.5 * d[b + 7]! : 0.5 * d[b + 7]!,
          d[a + 10]!,
          d[b + 11]!,
          e[x + EX.turnsA]! - lap,
          e[y + EX.turnsB]! - lap,
          mean(EX.braid),
          packEnds(e[x + EX.whiteA]!, e[y + EX.whiteB]!),
          typeOf(s),
          e[x + EX.phase]!,
          e[x + EX.skewA]!,
          e[y + EX.skewB]!,
          mean(EX.depthA, EX.depthB),
          Math.min(8191, Math.max(0, Math.floor(mean(EX.silt)))) +
            Math.min(0.99, Math.max(0, mean(EX.speed) / SPEED_UNIT)),
        );
      }
      s = end + 1;
    }
  }

  /** The first record of a free run of `count`, giving up unpinned lists for it; null without room. */
  private take(count: number): number | null {
    for (;;) {
      const i = this.free.findIndex((f) => f[1] >= count);
      if (i >= 0) {
        const f = this.free[i]!;
        const at = f[0];
        if (f[1] === count) this.free.splice(i, 1);
        else this.free[i] = [at + count, f[1] - count];
        return at;
      }
      let oldest: List | null = null;
      for (const l of this.fine.values())
        if (l.pins === 0 && l.count > 0 && (!oldest || l.used < oldest.used)) oldest = l;
      if (!oldest) return null;
      this.drop(oldest);
    }
  }

  /** Forgets the empty lists no tile holds. */
  private forget(): void {
    for (const l of this.fine.values())
      if (l.count === 0 && l.pins === 0) {
        this.fine.delete(l.key);
        this.stats.lists--;
      }
  }

  private drop(l: List): void {
    this.fine.delete(l.key);
    this.stats.lists--;
    this.stats.records -= l.count;
    this.stats.evicted++;
    // Back into the free runs, joined to its neighbors.
    const free = this.free;
    let i = free.findIndex((f) => f[0] > l.at);
    if (i < 0) i = free.length;
    free.splice(i, 0, [l.at, l.count]);
    const next = free[i + 1];
    if (next && l.at + l.count === next[0]) {
      free[i]![1] += next[1];
      free.splice(i + 1, 1);
    }
    const before = free[i - 1];
    if (before && before[0] + before[1] === l.at) {
      before[1] += free[i]![1];
      free.splice(i, 1);
    }
  }
}

/** Two shares (0 to 1) in one word: the first in whole steps, the second under them. */
function packEnds(a: number, b: number): number {
  const share = (x: number) => Math.min(1, Math.max(0, x));
  return Math.round(share(a) * WHITE_STEPS) + 0.99 * share(b);
}

function rangeOf(l: List, firstRecord: number): RiverRange {
  return l.count > 0 ? { start: firstRecord + l.at, count: l.count } : NONE;
}

/** The tile whose list a mesh of tile `t` (level 6 or finer) draws. */
function listTile(t: TileKey): TileKey {
  const deepest = WATER_LISTS.fine[WATER_LISTS.fine.length - 1]!;
  const s = Math.max(0, t.level - deepest);
  return s === 0 ? t : tileKey(t.face, deepest, t.x >> s, t.y >> s);
}

/** A tile's outline in the plane at its center: how near a chord comes to its ground. */
class TileQuad {
  private readonly c: Vec3d;
  private readonly e = new Vec3d(0, 1, 0);
  private readonly n: Vec3d;
  /** The corners round the tile (m). */
  private readonly px: number[] = [];
  private readonly py: number[] = [];

  constructor(k: TileKey, radius: number) {
    const c = tileSampleDirection(k, TILE_TEXELS / 2, TILE_TEXELS / 2);
    this.e.cross(c);
    if (this.e.length() < 1e-9) this.e.set(1, 0, 0).addScaled(c, -c.x);
    this.e.normalize();
    this.n = c.clone().cross(this.e);
    this.c = c.clone().scale(radius);
    const q = new Vec3d();
    for (const [x, y] of [
      [0, 0],
      [TILE_TEXELS, 0],
      [TILE_TEXELS, TILE_TEXELS],
      [0, TILE_TEXELS],
    ] as const) {
      tileSampleDirection(k, x, y, q).scale(radius);
      this.px.push(this.along(q.x, q.y, q.z, this.e));
      this.py.push(this.along(q.x, q.y, q.z, this.n));
    }
  }

  private along(x: number, y: number, z: number, axis: Vec3d): number {
    return (x - this.c.x) * axis.x + (y - this.c.y) * axis.y + (z - this.c.z) * axis.z;
  }

  /** Whether the chord of the record at `o` comes within `reach` m of the tile. */
  within(r: readonly number[], o: number, reach: number): boolean {
    const ax = this.along(r[o]!, r[o + 1]!, r[o + 2]!, this.e);
    const ay = this.along(r[o]!, r[o + 1]!, r[o + 2]!, this.n);
    const bx = this.along(r[o + 4]!, r[o + 5]!, r[o + 6]!, this.e);
    const by = this.along(r[o + 4]!, r[o + 5]!, r[o + 6]!, this.n);
    if (this.holds(ax, ay) || this.holds(bx, by)) return true;
    const { px, py } = this;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      if (segmentGap(ax, ay, bx, by, px[i]!, py[i]!, px[j]!, py[j]!) <= reach) return true;
    }
    return false;
  }

  private holds(x: number, y: number): boolean {
    const { px, py } = this;
    let side = 0;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const s = (px[j]! - px[i]!) * (y - py[i]!) - (py[j]! - py[i]!) * (x - px[i]!);
      if (s === 0) continue;
      if (side !== 0 && s > 0 !== side > 0) return false;
      side = s;
    }
    return true;
  }
}

/** The gap between two segments in the plane. */
function segmentGap(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): number {
  const cross = (x: number, y: number, u: number, v: number) => x * v - y * u;
  const r = cross(bx - ax, by - ay, cx - ax, cy - ay);
  const s = cross(bx - ax, by - ay, dx - ax, dy - ay);
  const t = cross(dx - cx, dy - cy, ax - cx, ay - cy);
  const u = cross(dx - cx, dy - cy, bx - cx, by - cy);
  if (r * s < 0 && t * u < 0) return 0;
  const to = (x: number, y: number, x0: number, y0: number, x1: number, y1: number): number => {
    const ex = x1 - x0;
    const ey = y1 - y0;
    const l = ex * ex + ey * ey;
    const k = l > 0 ? Math.min(1, Math.max(0, ((x - x0) * ex + (y - y0) * ey) / l)) : 0;
    return Math.hypot(x - x0 - k * ex, y - y0 - k * ey);
  };
  return Math.min(
    to(ax, ay, cx, cy, dx, dy),
    to(bx, by, cx, cy, dx, dy),
    to(cx, cy, ax, ay, bx, by),
    to(dx, dy, ax, ay, bx, by),
  );
}
