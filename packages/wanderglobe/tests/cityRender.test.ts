import { describe, expect, it } from 'vitest';
import { buildingColliders, ColliderIndex } from '../src/world/settlements/colliders';
import { exportSettlement } from '../src/world/settlements/exports';
import { SettlementFrame } from '../src/world/settlements/frame';
import {
  BUILDING_FIELDS,
  CHUNK,
  chunkField,
  FieldIndex,
  NO_BLOCK,
  packPlan,
} from '../src/world/settlements/pack';
import { segDist } from '../src/world/settlements/geom';
import { groundOnly } from '../src/workers/cityCore';
import { growSettlement } from '../src/world/settlements/grown';
import { PACKS } from '../src/world/settlements/grown/packs';
import { planSettlement } from '../src/world/settlements/plan';
import { Ground, Style, Tier } from '../src/world/settlements/types';
import type { SettlementInput, SettlementPlan } from '../src/world/settlements/types';
import { place, plain, river, valley } from './grownSites';
import {
  Ruin,
  GeometryWriter,
  Lod,
  patchRange,
  writeBuilding,
  writePrisms,
} from '../src/render/world/city/cityMesh';

const RADIUS = 1e6;
const input: SettlementInput = {
  key: 's9',
  name: 'Testgrad',
  center: [0, 0, 1],
  population: 60_000,
  tier: Tier.Town,
  style: Style.Mediterranean,
  flavor: 1,
  outline: Array.from({ length: 32 }, () => 2400),
  arterials: [{ points: [-4000, 30, 4000, -30], roadClass: 0 }],
  rivers: [],
  coasts: [],
  port: false,
  ground: { height: () => 50, water: () => false },
};
const plan = packPlan(planSettlement(input, 11, { radius: RADIUS }));
const flat = () => 50;

/** How many of a grown plan's lines, taken a meter at a time, the shader paints and leaves bare. */
function painted(plan: SettlementPlan, lines: ArrayLike<number>[]): { all: number; lost: number } {
  const index = new FieldIndex(groundOnly(packPlan(plan)));
  const fields = new Map<string, Uint32Array>();
  const T = 128;
  const step = CHUNK / T;
  const un = (v: number) => v / 32 - 512;
  let lost = 0;
  let all = 0;
  for (const p of lines)
    for (let i = 0; i + 3 < p.length; i += 2) {
      const n = Math.ceil(Math.hypot(p[i + 2]! - p[i]!, p[i + 3]! - p[i + 1]!));
      for (let q = 0; q < n; q++) {
        const x = p[i]! + ((p[i + 2]! - p[i]!) * (q + 0.5)) / n;
        const y = p[i + 1]! + ((p[i + 3]! - p[i + 1]!) * (q + 0.5)) / n;
        const [ci, cj] = [Math.floor(x / CHUNK), Math.floor(y / CHUNK)];
        const f = fields.get(`${ci},${cj}`) ?? chunkField(index, ci, cj);
        fields.set(`${ci},${cj}`, f);
        // As the shader reads it: the nearest of the streets the four texels round it name.
        const [lx, ly] = [x - ci * CHUNK, y - cj * CHUNK];
        const at = (v: number) => Math.floor(Math.max(0, Math.min(T - 1.001, v / step - 0.5)));
        const o = at(ly) * T + at(lx);
        const shown = [o, o + 1, o + T, o + T + 1].some((t) => {
          const seg = f[t]! & 0xffff;
          if (seg === 0xffff) return false;
          const [a, b, c] = f.subarray(T * T + seg * 3) as unknown as [number, number, number];
          const { d } = segDist(lx, ly, un(a & 0xffff), un(a >>> 16), un(b & 0xffff), un(b >>> 16));
          return d < (c & 255) / 16;
        });
        all++;
        if (!shown) lost++;
      }
    }
  return { all, lost };
}

describe('city rendering data', () => {
  it('packs a plan and rasterizes a chunk field with streets and blocks', () => {
    expect(plan.buildings.length / BUILDING_FIELDS).toBeGreaterThan(200);
    const field = chunkField(new FieldIndex(plan), 0, 0);
    let named = 0;
    let blocks = 0;
    let onStreet = 0;
    const T = 128;
    for (let k = 0; k < T * T; k++) {
      const t = field[k]!;
      const seg = t & 0xffff;
      if (((t >> 16) & 255) !== NO_BLOCK) blocks++;
      if (seg === 0xffff) continue;
      named++;
      // The exact distance to the named segment, as the shader takes it.
      const o = T * T + seg * 3;
      const q = (v: number) => v / 32 - 512;
      const ax = q(field[o]! & 0xffff);
      const ay = q(field[o]! >>> 16);
      const bx = q(field[o + 1]! & 0xffff);
      const by = q(field[o + 1]! >>> 16);
      const hw = (field[o + 2]! & 255) / 16;
      const x = ((k % T) + 0.5) * (1000 / T);
      const y = (Math.floor(k / T) + 0.5) * (1000 / T);
      const ex = bx - ax;
      const ey = by - ay;
      const h = Math.max(
        0,
        Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)),
      );
      if (Math.hypot(x - ax - ex * h, y - ay - ey * h) < hw) onStreet++;
    }
    expect(named).toBeGreaterThan(3000);
    expect(onStreet).toBeGreaterThan(500);
    expect(blocks).toBeGreaterThan(1000);
  });

  it("says how far inside the town's ground a texel lies, less at a pasture's edge", () => {
    const T = 128;
    const bytes = (f: Uint32Array) =>
      Array.from({ length: T * T }, (_, k) => [(f[k]! >>> 16) & 255, f[k]! >>> 24] as const);
    // The ward planner's grounds end as they are.
    for (const [ground, inside] of bytes(chunkField(new FieldIndex(plan), 0, 0)))
      expect(inside).toBe(ground === NO_BLOCK ? 0 : 255);
    // A village without a wall, all round it open land.
    const site = place('village', 500, plain());
    const grown = growSettlement(site.input, site.patch, 1983, PACKS['medieval-north']!);
    expect(grown.wall).toBeNull();
    const index = new FieldIndex(groundOnly(packPlan(grown)));
    const [west, east] = [-1, 0].map((i) => bytes(chunkField(index, i, 0)));
    const seen = new Set<number>();
    for (const field of [west!, east!])
      field.forEach(([ground, inside], k) => {
        if (ground !== Ground.Croft) return expect(inside).toBe(ground === NO_BLOCK ? 0 : 255);
        seen.add(inside);
        const beside = k % T < T - 1 && field[k + 1]![0] === NO_BLOCK;
        if (beside) expect(inside).toBeLessThan(90);
      });
    expect(seen.has(255)).toBe(true);
    expect(seen.size).toBeGreaterThan(4);
    // Two chunks agree at their seam: the share changes by no more than a texel's part of the fade.
    for (let j = 0; j < T; j++) {
      const [a, b] = [west![j * T + T - 1]!, east![j * T]!];
      if (a[0] === Ground.Croft && b[0] === Ground.Croft)
        expect(Math.abs(a[1] - b[1])).toBeLessThanOrEqual(90);
    }
  });

  it('keeps the pasture whole up to a standing wall', () => {
    const site = place('town', 3000, plain());
    const grown = growSettlement(site.input, site.patch, 1983, PACKS['medieval-north']!);
    const index = new FieldIndex(groundOnly(packPlan(grown)));
    const step = CHUNK / 128;
    let seen = 0;
    let faded = 0;
    for (const { points: p } of grown.wall!.sections)
      for (let i = 0; i + 1 < p.length; i += 2) {
        const r = Math.hypot(p[i]!, p[i + 1]!);
        const [x, y] = [p[i]! * (1 - 12 / r), p[i + 1]! * (1 - 12 / r)];
        const [ci, cj] = [Math.floor(x / CHUNK), Math.floor(y / CHUNK)];
        const at = (v: number, c: number) => Math.floor((v - c * CHUNK) / step);
        const texel = chunkField(index, ci, cj)[at(y, cj) * 128 + at(x, ci)]!;
        if (((texel >>> 16) & 255) !== Ground.Croft) continue;
        seen++;
        if (texel >>> 24 < 255) faded++;
      }
    expect(seen).toBeGreaterThan(20);
    expect(faded).toBe(0);
  }, 60_000);

  it('keeps the pasture whole up to the water that runs through it', () => {
    const site = place('town', 3000, river());
    const grown = growSettlement(site.input, site.patch, 1983, PACKS['medieval-north']!);
    const ends = grown.grown.ends!;
    expect(ends.length / 4).toBeGreaterThan(20);
    const index = new FieldIndex(groundOnly(packPlan(grown)));
    const step = CHUNK / 128;
    let banks = 0;
    let whole = 0;
    for (const [ci, cj] of [
      [-1, -1],
      [0, -1],
      [-1, 0],
      [0, 0],
    ] as const) {
      const f = chunkField(index, ci, cj);
      for (let j = 1; j < 127; j++)
        for (let i = 1; i < 127; i++) {
          if (((f[j * 128 + i]! >>> 16) & 255) !== Ground.Croft) continue;
          const [x, y] = [ci * CHUNK + (i + 0.5) * step, cj * CHUNK + (j + 0.5) * step];
          let near = false;
          for (let k = 0; k < ends.length && !near; k += 4)
            near =
              x > ends[k]! - step &&
              x < ends[k + 2]! + step &&
              y > ends[k + 1]! - step &&
              y < ends[k + 3]! + step;
          if (!near) continue;
          banks++;
          if (f[j * 128 + i]! >>> 24 === 255) whole++;
        }
    }
    expect(banks).toBeGreaterThan(20);
    expect(whole / banks).toBeGreaterThan(0.8);
  });

  it("paints a grown town's lanes to where they meet others", () => {
    const site = place('valley', 1500, valley());
    const grown = growSettlement(site.input, site.patch, 1983, PACKS['medieval-north']!);
    const lanes = grown.streets.filter((_, k) => !grown.grown.streets[k]!.bridge);
    const { all, lost } = painted(
      grown,
      lanes.map((s) => s.points),
    );
    expect(all).toBeGreaterThan(1000);
    expect(lost / all).toBeLessThan(0.002);
  });

  it('paints the ways feet have trodden to the doors', () => {
    const site = place('long', 250, plain());
    const grown = growSettlement(site.input, site.patch, 7, PACKS['norse-longhouses']!);
    const ways = grown.grown.trodden!;
    // Nearly every house has one, and each runs from the door to a street.
    expect(ways.length).toBeGreaterThan(grown.grown.houses.length * 0.6);
    for (const w of ways) {
      const [x, y] = [w[w.length - 2]!, w[w.length - 1]!];
      // But for the ring worn about the great fire, which comes back on itself.
      if (w.length > 4 && Math.hypot(x - w[0]!, y - w[1]!) < 0.01) continue;
      const off = Math.min(
        ...grown.streets.flatMap(({ points: p }, k) =>
          Array.from(
            { length: p.length / 2 - 1 },
            (_, i) =>
              segDist(x, y, p[2 * i]!, p[2 * i + 1]!, p[2 * i + 2]!, p[2 * i + 3]!).d -
              grown.grown.streets[k]!.halfWidth,
          ),
        ),
      );
      expect(off).toBeLessThan(0.5);
    }
    const { all, lost } = painted(grown, ways);
    expect(all).toBeGreaterThan(100);
    expect(lost / all).toBeLessThan(0.06);
  });

  it('builds boxes and kits within the building budget, and prisms at about 10 triangles a block', () => {
    const frame = new SettlementFrame(plan.center, RADIUS);
    const n = plan.buildings.length / BUILDING_FIELDS;
    for (const lod of [Lod.Box, Lod.Kit]) {
      const w = new GeometryWriter(frame, [0, 0, RADIUS]);
      for (let i = 0; i < n; i++) expect(writeBuilding(w, plan, i, lod, flat)).toBe(true);
      const per = w.triangles / n;
      if (lod === Lod.Box) expect(per).toBeLessThanOrEqual(30);
      expect(per).toBeGreaterThanOrEqual(12);
      expect(per).toBeLessThanOrEqual(200);
    }
    const blocks = Array.from({ length: plan.blockOffsets.length - 1 }, (_, i) => i);
    const coverage = new Float32Array(blocks.length).fill(0.5);
    const w = new GeometryWriter(frame, [0, 0, RADIUS]);
    writePrisms(w, plan, blocks, coverage, flat);
    expect(w.triangles / blocks.length).toBeLessThan(16);
  });

  it('swaps a building to rubble in place in under 2 ms', () => {
    const frame = new SettlementFrame(plan.center, RADIUS);
    const inChunk: number[] = [];
    const b = plan.buildings;
    for (let i = 0; i < b.length / BUILDING_FIELDS; i++) {
      if (
        Math.floor(b[i * BUILDING_FIELDS]! / CHUNK) === 0 &&
        Math.floor(b[i * BUILDING_FIELDS + 1]! / CHUNK) === 0
      )
        inChunk.push(i);
    }
    expect(inChunk.length).toBeGreaterThan(20);
    const build = (rubble: number) => {
      const w = new GeometryWriter(frame, [0, 0, RADIUS]);
      for (const i of inChunk)
        writeBuilding(w, plan, i, Lod.Box, flat, i === rubble ? Ruin.Ruined : Ruin.Intact);
      return w.finish();
    };
    // The renderer patches the building's own triangles in place.
    const ranges: [number, number][] = [];
    const w0 = new GeometryWriter(frame, [0, 0, RADIUS]);
    for (const i of inChunk) {
      const s = w0.triangles;
      writeBuilding(w0, plan, i, Lod.Box, flat);
      ranges.push([s, w0.triangles - s]);
    }
    const built = w0.finish();
    const t0 = performance.now();
    const rounds = 50;
    for (let k = 0; k < rounds; k++) {
      const j = k % inChunk.length;
      const w = new GeometryWriter(frame, [0, 0, RADIUS]);
      writeBuilding(w, plan, inChunk[j]!, Lod.Box, flat, k % 2 ? Ruin.Ruined : Ruin.Damaged);
      expect(patchRange(built, ranges[j]![0], ranges[j]![1], w.finish())).toBe(true);
    }
    const ms = (performance.now() - t0) / rounds;
    const t1 = performance.now();
    build(inChunk[0]!);
    const whole = performance.now() - t1;
    console.log(
      `rubble swap ${ms.toFixed(3)} ms in place; whole chunk of ${inChunk.length} rebuilt in ${whole.toFixed(2)} ms`,
    );
    expect(ms).toBeLessThan(2);
  });

  it('finds buildings on a line of sight and flat roofs to land on', () => {
    const idx = new ColliderIndex(buildingColliders(plan));
    // A tall house with a flat roof (the Mediterranean style has many).
    const c = idx.boxes.find((x) => x.wall > 9 && x.top <= x.wall + 0.05)!;
    const hit = idx.segmentHit([c.x - 200, c.y, 55], [c.x + 200, c.y, 55], flat);
    expect(hit).not.toBeNull();
    const over = idx.segmentHit(
      [c.x - 200, c.y, 50 + c.top + 50],
      [c.x + 200, c.y, 50 + c.top + 50],
      flat,
    );
    expect(over?.building === c.building).toBe(false);
    expect(idx.landingHeight(c.x, c.y)).toBeCloseTo(c.wall, 3);
  });

  it('exports districts, landmarks and places in planet directions', () => {
    const e = exportSettlement(plan, RADIUS);
    expect(e.districts.length).toBeGreaterThan(2);
    for (const t of e.places) expect(Math.hypot(...t.direction)).toBeCloseTo(1, 9);
  });
});
