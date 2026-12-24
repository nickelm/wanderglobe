import { beforeAll, describe, expect, it } from 'vitest';
import { neighborTile, tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { cellCenterDirection } from '../src/world/rivers';
import { planWater } from '../src/world/water/plan';
import type { FreshPlan, WaterPlan } from '../src/world/water/plan';
import { SegmentPool } from '../src/world/water/pool';
import { segmentDistance, SegmentBins, tileCap } from '../src/world/water/segmentBins';
import { StreamNetwork, STREAM_TUNING } from '../src/world/water/streams';
import { sectionsAt, sectionsForTile } from '../src/world/water/channelSection';
import { cellDirection, waterCells } from '../src/world/water/waterData';
import { ChannelType, channelTypeOf, EX, EX_FLAGS, EXTRA_FIELDS } from '../src/world/water/types';
import { WaterSource } from '../src/world/water/waterIndex';
import { waterInput } from './helpers/waterInput';

const F = RIVER_SEGMENT_FIELDS;
const input = waterInput();
const R = input.radius;
let plan: FreshPlan;

/** The plan with a pool of its own, and its streams, none of them built yet. */
function network(): { plan: WaterPlan; streams: StreamNetwork; source: WaterSource } {
  const from = plan.pool;
  const count = plan.arms[plan.arms.length - 1]!;
  const pool = new SegmentPool(count + 1024);
  for (let s = 0; s < count; s++) pool.push();
  pool.all.data.set(from.all.data.subarray(0, count * F));
  pool.extra.set(from.extra.subarray(0, count * EXTRA_FIELDS));
  const bins = new SegmentBins(pool.view(), R);
  const own = { ...plan, pool };
  const streams = new StreamNetwork(input, plan.fields, pool, bins, plan.salt);
  return { plan: own, streams, source: new WaterSource(own, bins, streams) };
}

let one: ReturnType<typeof network>;
/** Stream cells spread over the continent. */
let cells: number[];

beforeAll(() => {
  plan = planWater(input);
  one = network();
  cells = [];
  one.streams.holds.forEach((h, c) => {
    if (h) cells.push(c);
  });
}, 60_000);

/** A link's two records per segment. */
function linkOf(net: ReturnType<typeof network>, c: number): { data: number[]; extra: number[] } {
  const [a, b] = net.streams.link(c);
  return {
    data: [...net.plan.pool.all.data.subarray(a * F, b * F)],
    extra: [...net.plan.pool.extra.subarray(a * EXTRA_FIELDS, b * EXTRA_FIELDS)],
  };
}

/** Level-6 tiles over the stream cells `picks`. */
const tilesOver = (picks: readonly number[]): TileKey[] => {
  const out = new Map<string, TileKey>();
  for (const c of picks) {
    const t = tileForDirection(cellCenterDirection(input.n, c), 6);
    out.set(tileKeyString(t), t);
  }
  return [...out.values()];
};

describe('the small streams', () => {
  it('are the same whatever the order regions are asked for', () => {
    const tiles = tilesOver(cells.filter((_, i) => i % 421 === 0));
    expect(tiles.length).toBeGreaterThan(8);
    const [a, b] = [network(), network()];
    for (const t of tiles) a.source.forTile(t, 400);
    for (const t of [...tiles].reverse()) b.source.forTile(t, 400);
    expect(a.streams.stats.links).toBe(b.streams.stats.links);
    let links = 0;
    for (const t of tiles)
      for (const c of a.streams.cellsNear(t, 0).slice(0, 4)) {
        expect(linkOf(a, c)).toEqual(linkOf(b, c));
        links++;
      }
    expect(links).toBeGreaterThan(50);
  });

  it('come back the same once they were let go', () => {
    const net = network();
    const picks = cells.filter((_, i) => i % 97 === 0);
    const before = picks.map((c) => linkOf(net, c));
    const count = net.plan.pool.all.count;
    const held = net.streams.held;
    const dams = structuredClone([...net.streams.dams]);
    const room = net.plan.pool.all.data.length;
    expect(held).toBeGreaterThan(1000);
    net.streams.forget();
    expect(net.streams.held).toBe(0);
    expect(net.streams.run(count - 1)).toBeNull();
    expect(net.plan.pool.all.count).toBe(count - held);
    // The other way round: the ids differ, the water does not.
    const after = [...picks].reverse().map((c) => linkOf(net, c));
    expect(after.reverse()).toEqual(before);
    expect(net.plan.pool.all.count).toBe(count);
    expect(net.plan.pool.all.data.length).toBe(room);
    // With less room, and the rivers before them untouched.
    const rivers = net.plan.pool.all.data.slice(0, (count - held) * F);
    net.streams.forget(100);
    expect(net.plan.pool.all.data.length).toBe((count - held + 100) * F);
    expect(net.plan.pool.all.data.slice(0, rivers.length)).toEqual(rivers);
    expect(picks.map((c) => linkOf(net, c))).toEqual(before);
    const byCell = (list: typeof dams) => [...list].sort((a, b) => a[0] - b[0]);
    expect(byCell(structuredClone([...net.streams.dams]))).toEqual(byCell(dams));
  });

  it('shape one ground and carry one water in whatever order they were built', () => {
    // Tiles round the nodes where two links or more run together, washes among them.
    const donors = new Map<number, number>();
    for (const c of cells) {
      const r = one.streams.into(c);
      donors.set(r, (donors.get(r) ?? 0) + 1);
    }
    const meets = cells.filter((c) => (donors.get(c) ?? 0) > 1);
    const picks = [
      ...meets.filter((c) => one.streams.isWash(c)).filter((_, i) => i % 40 === 0),
      ...meets.filter((_, i) => i % 60 === 0),
    ].slice(0, 14);
    expect(picks.length).toBeGreaterThan(8);
    const [a, b] = [network(), network()];
    for (const c of cells) a.streams.link(c);
    for (const c of [...cells].reverse()) b.streams.link(c);
    let wet = 0;
    for (const c of picks) {
      // The node: where the cell's own link begins.
      const [from] = a.streams.link(c);
      const d = a.plan.pool.all.data;
      const k = tileForDirection(new Vec3d(d[from * F]!, d[from * F + 1]!, d[from * F + 2]!), 9);
      const of = (net: ReturnType<typeof network>) => {
        const out = { h: 0, water: 0 };
        const ids = sectionsForTile(net.source, k, R);
        const cut = (p: Readonly<Vec3d>) => sectionsAt(net.source, ids, p, 60, R, out).h;
        const heights: number[] = [];
        for (let j = 0; j < 24; j++)
          for (let i = 0; i < 24; i++) heights.push(cut(cellDirection(k, 24, i, j)));
        return {
          heights,
          cells: waterCells(k, 48, { radius: R, source: net.source, ground: cut }),
        };
      };
      const [x, y] = [of(a), of(b)];
      expect(x.heights).toEqual(y.heights);
      expect(x.cells).toEqual(y.cells);
      wet += x.cells.wet;
    }
    expect(wet).toBeGreaterThan(20);
  }, 60_000);

  it('never climb, and run on from link to link until they reach a river, a lake or the sea', () => {
    const { streams } = one;
    const { height, drainage } = input;
    const rivers = new Set(input.rivers.cells);
    const lowest = { climb: 0, step: 0, gap: 0 };
    let ends = 0;
    let low = 0;
    let loose = 0;
    cells.forEach((c, i) => {
      const r = streams.into(c);
      expect(r).toBeGreaterThanOrEqual(0);
      // Every stream leads on: to a stream, a river, a lake or the sea.
      const on = streams.holds[r]!;
      const ended = rivers.has(r) || drainage.lakeDepth[r]! > 0 || height[r]! <= 0;
      if (!on && !ended) loose++;
      if (i % 17 !== 0) return;
      const [from, to] = streams.link(c);
      const [nextFrom, nextTo] = on ? streams.link(r) : [0, 0];
      const d = one.plan.pool.all.data;
      for (let s = from; s < to; s++) {
        lowest.climb = Math.max(lowest.climb, d[s * F + 9]! - d[s * F + 8]!);
        if (s > from)
          lowest.step = Math.max(lowest.step, Math.abs(d[s * F + 8]! - d[s * F - F + 9]!));
      }
      if (to <= from) return;
      const o = (to - 1) * F;
      const p = new Vec3d(d[o + 3]!, d[o + 4]!, d[o + 5]!);
      const own = d[o + 9]!;
      if (nextTo > nextFrom) {
        const q = nextFrom * F;
        const off = Math.hypot(d[q]! - p.x, d[q + 1]! - p.y, d[q + 2]! - p.z) * R;
        if (off < 0.5) {
          lowest.gap = Math.max(lowest.gap, Math.abs(d[q + 8]! - own));
          return;
        }
      }
      // It ended on a river, where its cell drains to one or its way met one before, or on a
      // greater stream it met.
      let best = Infinity;
      let level = NaN;
      const ids = one.source.forTile(tileForDirection(p, 9), 600);
      const all = one.plan.pool.all.data;
      for (const s of ids) {
        if (s >= from && s < to) continue;
        const x = segmentDistance(all, s, p, R);
        if (x < best) {
          best = x;
          // Its lower end: the water abreast of the stream is no lower.
          level = all[s * F + 11]!;
        }
      }
      if (best < 5) {
        ends++;
        if (own < level - 0.05) low++;
      } else expect(ended, `stream ${c}`).toBe(true);
    });
    expect(loose).toBe(0);
    expect(lowest.climb).toBeLessThanOrEqual(0);
    expect(lowest.step).toBe(0);
    expect(lowest.gap).toBeLessThan(1e-6);
    expect(ends).toBeGreaterThan(30);
    expect(low).toBe(0);
  });

  it('have dry beds in dry country only, and water everywhere else', () => {
    const { streams } = one;
    const { arid } = plan.fields;
    let dry = 0;
    let wet = 0;
    cells.forEach((c, i) => {
      if (i % 5 !== 0) return;
      const [from, to] = streams.link(c);
      for (let s = from; s < to; s++) {
        const word = one.plan.pool.extra[s * EXTRA_FIELDS + EX.type]!;
        expect(word & EX_FLAGS.stream).toBeTruthy();
        const wash = (word & EX_FLAGS.dry) !== 0;
        if (wash !== (channelTypeOf(word) === ChannelType.Wash)) dry = -Infinity;
        if (wash && arid[c]! < STREAM_TUNING.washArid) dry = -Infinity;
        if (wash) dry++;
        else wet++;
      }
    });
    expect(dry).toBeGreaterThan(500);
    expect(wet).toBeGreaterThan(500);
  });

  it('are listed alike by neighboring tiles', () => {
    const margin = 300;
    let shared = 0;
    for (const a of tilesOver(cells.filter((_, i) => i % 401 === 0)))
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const b = neighborTile(a, dx, dy);
        const [la, lb] = [one.source.forTile(a, margin), one.source.forTile(b, margin)];
        const d = one.plan.pool.all.data;
        const inB = new Set(lb);
        const reach = (t: TileKey) => {
          const cap = tileCap(t);
          return { c: cap.center, r: Math.sin(cap.angle) * R + margin };
        };
        const cap = reach(b);
        // What of A's list comes as near to B is in B's.
        for (const s of la) {
          if (segmentDistance(d, s, cap.c, R) > cap.r) continue;
          expect(inB.has(s)).toBe(true);
          shared++;
        }
      }
    expect(shared).toBeGreaterThan(500);
  });
});
