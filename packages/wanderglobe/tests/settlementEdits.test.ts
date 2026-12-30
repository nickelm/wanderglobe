/**
 * A settlement's ground joining the built edit stack (P-065, D-1172): whatever order the
 * settlements come in, the stack is the one built with all of them, bit for bit; the ground
 * without them is unchanged; and tiles too coarse for an operator leave it out.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { rng } from '../src/core/rng';
import { tileForDirection, tileKeyString, TILE_STRIDE } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { headingFrame, LAYER } from '../src/world/edits/stack';
import type { EditOperator } from '../src/world/edits/stack';
import { TerrainEdits } from '../src/world/edits/terrainEdits';
import { SitePatchSampler } from '../src/render/world/city/sitePatch';
import { SettlementFrame } from '../src/world/settlements/frame';
import {
  benchHeight,
  GROUND,
  groundContext,
  groundOperators,
} from '../src/world/settlements/grown/groundOps';
import {
  patchAreaOf,
  patchHeight,
  patchTiles,
  PatchFiller,
} from '../src/world/settlements/grown/groundPatch';
import { finishedGround, growSettlement } from '../src/world/settlements/grown';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan, StreetRole } from '../src/world/settlements/grown/types';
import { Tier } from '../src/world/settlements/types';
import { recorded } from './grownSites';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';

const R = 480_000;
const CENTER = latLonToDirection(0.6, 1.1);

const at = (north: number, east: number): Vec3d => {
  const { u, v } = headingFrame(CENTER, 0);
  return CENTER.clone()
    .addScaled(u, north / R)
    .addScaled(v, east / R)
    .normalize();
};

const line = (points: readonly Vec3d[], half: number): EditOperator['footprint'] => ({
  kind: 'spline',
  points: Float64Array.from(points.flatMap((p) => [p.x, p.y, p.z])),
  halfWidth: new Float64Array(points.length).fill(half),
});

/** A settlement of benches in a row and a street over them, around (north, east) m. */
function town(ref: number, north: number, east: number): EditOperator[] {
  const ops: EditOperator[] = [];
  const c = at(north, east);
  for (let i = 0; i < 12; i++) {
    const n = -300 + 50 * i;
    ops.push({
      layer: LAYER.formation,
      // Neighbors share a priority, so the ties matter.
      priority: 9 + Math.floor(i / 3) / 4,
      source: { kind: 'settlement', ref, part: i },
      footprint: {
        kind: 'polygon',
        center: c,
        heading: 0,
        ring: Float64Array.from([n, -200, n + 60, -200, n + 60, 200, n, 200]),
        cornerRadius: 0,
      },
      target: { kind: 'plane', z: 100 + 2 * i + ref, tilt: [0.01, 0] },
      blend: 'set',
      falloff: { inner: 0, outer: 3 },
      cover: 'edge',
      ...(i % 2 ? { minLevel: 10 } : {}),
    });
  }
  const points = [];
  for (let n = -350; n <= 350; n += 50) points.push(at(north + n, east + 10));
  ops.push({
    layer: LAYER.formation,
    priority: 14,
    source: { kind: 'settlement', ref, part: 100 },
    footprint: line(points, 4),
    target: { kind: 'profile', z: Float64Array.from(points, (_, i) => 101 + 2 * i) },
    blend: 'set',
    falloff: { inner: 0, outer: 3 },
    shoulder: { fillRun: 1, cutRun: 1 },
    bed: true,
    minLevel: 9,
  });
  return ops;
}

/** A long road through both towns, an operator of the base stack. */
function roadOps(): EditOperator[] {
  const points = [];
  for (let e = -4000; e <= 4000; e += 100) points.push(at(20, e));
  return [
    {
      layer: LAYER.formation,
      priority: 14,
      source: { kind: 'road', ref: 0 },
      footprint: line(points, 6),
      target: { kind: 'profile', z: Float64Array.from(points, (_, i) => 110 + 0.1 * i) },
      blend: 'set',
      falloff: { inner: 0, outer: 20 },
      shoulder: { fillRun: 1.5, cutRun: 1.5 },
      bed: true,
    },
  ];
}
const base = () => new TerrainEdits({ radius: R, operators: roadOps() });

const A = town(3, 0, 0);
const B = town(7, 150, 260);

const samples = (() => {
  const r = rng('settlement-edits', 'points');
  return Array.from({ length: 4000 }, () => ({
    d: at(r.range(-700, 700), r.range(-700, 900)),
    h: 90 + r.range(0, 40),
  }));
})();
const heights = (e: TerrainEdits) => samples.map((s) => e.apply(s.d, s.h));

/** An old bank and a mound a host puts beside and under town `A`, numbered operators of a site. */
function site(ref: number): EditOperator[] {
  const points = [];
  for (let e = -300; e <= 300; e += 60) points.push(at(-250, e));
  return [
    {
      layer: LAYER.landform,
      priority: 0,
      source: { kind: 'site', ref, part: 0 },
      footprint: { kind: 'disc', center: at(80, 30), radius: 20 },
      target: { kind: 'offset', delta: 6 },
      blend: 'add',
      falloff: { inner: 0, outer: 40, curve: 'smoother' },
    },
    {
      layer: LAYER.formation,
      priority: 9,
      source: { kind: 'site', ref, part: 1 },
      footprint: line(points, 3),
      target: { kind: 'profile', z: new Float64Array(points.length).fill(96) },
      blend: 'set',
      falloff: { inner: 0, outer: 8 },
    },
  ];
}

describe('TerrainEdits.adoptSite (P-079)', () => {
  it('gives one ground whether a site or a settlement comes first', () => {
    const S = site(3);
    const first = base();
    first.adoptSite('s', S);
    first.adoptSettlement('a', A);
    const last = base();
    last.adoptSettlement('a', A);
    expect(last.adoptSite('s', [...S].reverse())!.length).toBeGreaterThan(0);
    const h = heights(first);
    expect(heights(last)).toEqual(h);
    expect(heights(new TerrainEdits({ radius: R, operators: [...A, ...S, ...roadOps()] }))).toEqual(
      h,
    );
    // It moves ground, and the ground without it can still be read.
    const town = base();
    town.adoptSettlement('a', A);
    expect(heights(town)).not.toEqual(h);
    const plain = base();
    for (const s of samples) expect(first.applyBase(s.d, s.h)).toBe(plain.apply(s.d, s.h));
    expect(last.adoptSite('s', S)).toBeNull();
  });

  it('takes no operator without a number of its own', () => {
    const [op] = site(3);
    const { part: _, ...source } = op!.source;
    expect(() => base().adoptSite('s', [{ ...op!, source }])).toThrow(/numbered/);
    expect(() =>
      base().adoptSite('s', [{ ...op!, source: { kind: 'terraform', ref: 0, part: 0 } }]),
    ).toThrow(/numbered/);
  });
});

describe('EditStack.adopt', () => {
  const ab = base();
  ab.adoptSettlement('a', A);
  ab.adoptSettlement('b', B);
  const ba = base();
  ba.adoptSettlement('b', [...B].reverse());
  ba.adoptSettlement('a', A);
  const all = new TerrainEdits({ radius: R, operators: [...B, ...roadOps(), ...A] });

  it('gives the ground of a stack built with all, in any order', () => {
    const h = heights(ab);
    expect(heights(ba)).toEqual(h);
    expect(heights(all)).toEqual(h);
    expect(h.filter((v, i) => v !== samples[i]!.h).length).toBeGreaterThan(500);
    expect(samples.map((s) => ab.cover(s.d))).toEqual(samples.map((s) => all.cover(s.d)));
  });

  it('agrees through every level of tile list', () => {
    for (const level of [5, 6, 9, 10, 12])
      for (const s of samples.slice(0, 300)) {
        const t = tileForDirection(s.d, level);
        const [f, g, w] = [ab, ba, all].map((e) => e.forTile(t)?.(s.d, s.h) ?? s.h);
        expect(g).toBe(f);
        expect(w).toBe(f);
        if (level >= 10) expect(f).toBe(ab.apply(s.d, s.h));
      }
  });

  it('leaves the ground the settlements were planned on readable', () => {
    const plain = base();
    for (const s of samples) {
      expect(ab.applyBase(s.d, s.h)).toBe(plain.apply(s.d, s.h));
      const t = tileForDirection(s.d, 12);
      expect(ab.forTileBase(t)?.(s.d, s.h) ?? s.h).toBe(plain.apply(s.d, s.h));
    }
  });

  it('adopts a settlement once and counts the versions', () => {
    const e = base();
    expect(e.version).toBe(0);
    const tiles = e.adoptSettlement('a', A)!;
    expect(tiles.map(tileKeyString)).toContain(tileKeyString(tileForDirection(CENTER, 6)));
    expect(e.version).toBe(1);
    const n = e.stack.operatorCount;
    expect(e.adoptSettlement('a', A)).toBeNull();
    expect(e.version).toBe(1);
    expect(e.stack.operatorCount).toBe(n);
    expect(e.hasSettlement('a')).toBe(true);
    expect(e.terraceError(tileForDirection(CENTER, 12))).toBeGreaterThan(0);
    expect(base().terraceError(tileForDirection(CENTER, 12))).toBe(0);
  });

  it('tells which tiles an adoption reached', () => {
    const e = base();
    const n = e.stack.operatorCount;
    e.adoptSettlement('a', A);
    const m = e.stack.operatorCount;
    e.adoptSettlement('b', B);
    for (const level of [6, 8, 9, 10, 12])
      for (const s of samples.slice(0, 400)) {
        const t = tileForDirection(s.d, level);
        const reached = (since: number) =>
          [...e.stack.piecesForTile(t)].some((p) => e.stack.pieceOp[p]! >= since);
        expect(e.stack.reachedSince(t, n)).toBe(reached(n));
        expect(e.stack.reachedSince(t, m)).toBe(reached(m));
        expect(e.stack.reachedSince(t, e.stack.operatorCount)).toBe(false);
      }
  });

  it('leaves the finer operators out of coarse tiles and of their parents', () => {
    const kinds = (level: number) => {
      const s = ab.stack;
      const list = s.piecesForTile(tileForDirection(CENTER, level));
      return new Set([...list].map((p) => s.opSource[s.pieceOp[p]!]!.part ?? -1));
    };
    expect(kinds(8).has(100)).toBe(false);
    expect(kinds(9).has(100)).toBe(true);
    expect(kinds(9).has(1)).toBe(false);
    expect(kinds(8).has(0) || kinds(7).has(0)).toBe(true);
    // The parent's surface of a level-10 tile, as the geomorph asks it.
    for (const s of samples.slice(0, 500)) {
      const t = tileForDirection(s.d, 10);
      const parent = tileForDirection(s.d, 9);
      expect(ab.forTile(t, true, 9)?.(s.d, s.h) ?? s.h).toBe(ab.forTile(parent)?.(s.d, s.h) ?? s.h);
    }
  });

  it('bakes the adopted stack for another thread', () => {
    const keys = [tileForDirection(CENTER, 6)];
    const other = new TerrainEdits({ radius: R, baked: ba.stack.bakedFor(keys) });
    for (const s of samples) {
      if (tileKeyString(tileForDirection(s.d, 6)) !== tileKeyString(keys[0]!)) continue;
      expect(other.apply(s.d, s.h)).toBe(ab.apply(s.d, s.h));
      const t = tileForDirection(s.d, 9);
      expect(other.forTile(t)?.(s.d, s.h) ?? s.h).toBe(ab.forTile(t)?.(s.d, s.h) ?? s.h);
    }
  });
});

/** A plan with only the records `groundOperators` reads. */
function planOf(p: {
  benches?: GrownPlan['grown']['benches'];
  streets?: { role: StreetRole; points: number[]; z: number[]; halfWidth: number }[];
  stairs?: GrownPlan['grown']['stairs'];
  pads?: GrownPlan['pads'];
}): GrownPlan {
  return {
    streets: (p.streets ?? []).map((s) => ({ kind: 0, points: s.points, grade: 0 })),
    pads: p.pads ?? [],
    grown: { benches: p.benches ?? [], streets: p.streets ?? [], stairs: p.stairs ?? [] },
  } as unknown as GrownPlan;
}

describe('groundOperators', () => {
  const frame = new SettlementFrame([CENTER.x, CENTER.y, CENTER.z], R);
  const dirAt = (x: number, y: number) => new Vec3d(...frame.toSphere(x, y));
  const opts = { ref: 5, radius: R };
  const ground = (plan: GrownPlan, more: Partial<Parameters<typeof groundOperators>[2]> = {}) => {
    const e = base();
    e.adoptSettlement('t', groundOperators(plan, frame, { ...opts, ...more }));
    return (x: number, y: number, h = 120) => e.apply(dirAt(x, y), h);
  };
  const rect = (x0: number, y0: number, x1: number, y1: number) => [x0, y0, x1, y0, x1, y1, x0, y1];

  it('lays a bench where the plan has it: x east, y north, and its tilt with it', () => {
    // 200 m east to west, 40 m north to south, 900 m north-east of the center: an axis swap or a
    // wrong center would miss it.
    const b = { ring: rect(600, 700, 800, 740), z: 130, tilt: [0.02, -0.05] as [number, number] };
    const at = ground(planOf({ benches: [b] }));
    for (const [x, y] of [
      [602, 702],
      [798, 738],
      [700, 720],
      [610, 735],
    ] as const)
      expect(at(x, y)).toBeCloseTo(benchHeight(b, x, y), 2);
    expect(benchHeight(b, 700, 720)).toBeCloseTo(130, 9);
    for (const [x, y] of [
      [700, 745],
      [700, 695],
      [595, 720],
      [805, 720],
      [720, 790],
    ] as const)
      expect(at(x, y)).toBe(120);
  });

  it('keeps the upper bench whole at a step, whatever their order', () => {
    const low = { ring: rect(200, 300, 260, 330), z: 126, tilt: [0, 0] as [number, number] };
    const high = { ring: rect(200, 330, 260, 360), z: 130, tilt: [0, 0] as [number, number] };
    for (const benches of [
      [low, high],
      [high, low],
    ]) {
      const at = ground(planOf({ benches }));
      expect(at(230, 330.1)).toBeCloseTo(130, 6);
      expect(at(230, 326.5)).toBeCloseTo(126, 6);
      const ramp = at(230, 328.5);
      expect(ramp).toBeGreaterThan(126.5);
      expect(ramp).toBeLessThan(129.5);
    }
  });

  it('holds a street over the benches it crosses, at its own heights', () => {
    const at = ground(
      planOf({
        benches: [
          { ring: rect(200, 300, 260, 330), z: 126, tilt: [0, 0] },
          { ring: rect(200, 330, 260, 360), z: 130, tilt: [0, 0] },
        ],
        streets: [
          {
            role: 'lane',
            points: [230, 290, 230, 330, 230, 370],
            z: [124, 128, 131],
            halfWidth: 2,
          },
        ],
      }),
    );
    for (const dx of [-1.9, 0, 1.9]) {
      expect(at(230 + dx, 310)).toBeCloseTo(126, 2);
      expect(at(230 + dx, 320)).toBeCloseTo(127, 2);
      expect(at(230 + dx, 330)).toBeCloseTo(128, 2);
      expect(at(230 + dx, 350)).toBeCloseTo(129.5, 2);
    }
    expect(at(245, 350)).toBeCloseTo(130, 6);
  });

  it('leaves a road its corridor, and stops a street at its edge', () => {
    // The base road runs along y = 20, 6 m to each side.
    const context = groundContext(base(), frame, 1000);
    expect(context.roads.length).toBeGreaterThan(5);
    const skipped: string[] = [];
    const along = {
      role: 'main' as const,
      points: [-300, 20, 300, 20],
      z: [150, 150],
      halfWidth: 4,
    };
    const across = {
      role: 'street' as const,
      points: [0, -80, 0, 120],
      z: [105, 105],
      halfWidth: 3,
    };
    const ops = groundOperators(planOf({ streets: [along, across] }), frame, {
      ...opts,
      context,
      skipped,
    });
    expect(skipped).toHaveLength(1);
    expect(ops).toHaveLength(2);
    const plain = base();
    const at = ground(planOf({ streets: [along, across] }), { context });
    for (const x of [-200, -50, 0, 77])
      expect(at(x, 20)).toBeCloseTo(plain.apply(dirAt(x, 20), 120), 6);
    expect(at(0, -60)).toBeCloseTo(105, 2);
    expect(at(0, 100)).toBeCloseTo(105, 2);
  });

  it('builds nothing in water, under the shore or near a mouth', () => {
    const b = { ring: rect(200, 300, 260, 330), z: 126, tilt: [0, 0] as [number, number] };
    const s = { role: 'lane' as const, points: [0, 100, 400, 100], z: [110, 110], halfWidth: 2 };
    const make = (more: Partial<Parameters<typeof groundOperators>[2]>, plan = {}) =>
      groundOperators(planOf({ benches: [b], streets: [s], ...plan }), frame, { ...opts, ...more });
    expect(make({})).toHaveLength(2);
    const mouth = { ax: 210, ay: 480, bx: 210, by: 500, half: 4 };
    expect(make({ context: { roads: [], mouths: [mouth] } })).toHaveLength(1);
    expect(make({}, { benches: [{ ...b, z: 0.2 }] })).toHaveLength(1);
    // A river down x = 190..210: the lane becomes its two banks.
    const patch = { x0: -500, y0: -500, cell: 10, nx: 101, ny: 101 };
    const water = new Uint8Array(101 * 101);
    for (let j = 0; j < 101; j++) for (const i of [69, 70, 71]) water[j * 101 + i] = 1;
    const ops = make(
      { patch: { ...patch, height: new Float32Array(101 * 101), water } },
      { benches: [] },
    );
    expect(ops).toHaveLength(2);
  });

  it('puts stairs over their street and pads over everything', () => {
    const at = ground(
      planOf({
        streets: [{ role: 'steps', points: [300, 300, 300, 330], z: [120, 135], halfWidth: 1.5 }],
        stairs: [
          {
            street: 0,
            x0: 300,
            y0: 310,
            z0: 122,
            x1: 300,
            y1: 320,
            z1: 128,
            halfWidth: 1.5,
            risers: 36,
          },
        ],
        pads: [
          { x: 400, y: 300, angle: 0.5, halfLength: 8, halfWidth: 5, height: 123, building: 0 },
        ],
      }),
    );
    expect(at(300, 315)).toBeCloseTo(125 - GROUND.under, 2);
    expect(at(300, 304)).toBeCloseTo(122, 1);
    expect(at(400 + 7.5 * Math.cos(0.5), 300 + 7.5 * Math.sin(0.5))).toBeCloseTo(123, 6);
    expect(at(400 - 9 * Math.sin(0.5), 300 + 9 * Math.cos(0.5))).toBe(120);
  });
});

describe('a grown plan on its ground', () => {
  it('stands on the ground its levels were made for', () => {
    const { input, patch } = recorded(69);
    const plan = growSettlement(input, patch, 1983, PACKS['medieval-north']!);
    const frame = new SettlementFrame(input.center, 500_000);
    const e = new TerrainEdits({ radius: 500_000 });
    e.adoptSettlement(plan.key, groundOperators(plan, frame, { ref: 69, radius: 500_000, patch }));
    const wanted = finishedGround(plan, patch);
    const off: number[] = [];
    for (const h of plan.grown.houses) {
      const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
      for (const u of [-1, 1])
        for (const v of [-1, 1]) {
          const x = h.x + u * h.halfLength * c - v * h.halfWidth * s;
          const y = h.y + u * h.halfLength * s + v * h.halfWidth * c;
          const z = e.apply(new Vec3d(...frame.toSphere(x, y)), patchHeight(patch, x, y));
          off.push(Math.abs(z - wanted(x, y)));
        }
    }
    off.sort((a, b) => a - b);
    expect(plan.grown.benches.length).toBeGreaterThan(50);
    expect(off[Math.floor(0.95 * off.length)]).toBeLessThan(0.1);
    expect(off.at(-1)).toBeLessThan(0.6);
  });
});

describe('SitePatchSampler', () => {
  it("reads the tools' patch in slices, and without what was adopted since", () => {
    const site = {
      key: 's-1',
      center: [CENTER.x, CENTER.y, CENTER.z] as [number, number, number],
      tier: Tier.Village,
      outline: [120],
    };
    const n = TILE_STRIDE;
    const tiles = new Map<string, TileData>();
    const area = patchAreaOf(site);
    for (const t of patchTiles(site.center, area, R)) {
      const height = new Float32Array(n * n);
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) height[j * n + i] = 100 + 8 * Math.sin(i / 9) + 0.3 * j;
      tiles.set(tileKeyString(t), {
        key: t,
        height,
        material: new Uint32Array(n * n),
        lake: new Float32Array(n * n).fill(NO_LAKE),
      } as unknown as TileData);
    }
    const whole = new PatchFiller(
      { radius: R, seed: 7, tile: (k) => tiles.get(tileKeyString(k)), edits: base() },
      site.center,
      area,
    );
    expect(whole.fill()).toBe(true);
    const settled = base();
    settled.adoptSettlement('a', A);
    const asked = new Set<string>();
    const sampler = new SitePatchSampler({
      currentWorld: { radius: R, seed: 7, edits: settled },
      dataTile: (k) => (asked.has(tileKeyString(k)) ? tiles.get(tileKeyString(k)) : undefined),
      requestDataTile: (k) => void asked.add(tileKeyString(k)),
    });
    let patch = null;
    let calls = 0;
    while (!patch && calls++ < 10_000) patch = sampler.sample(site, 1, 100);
    expect(calls).toBeGreaterThan(3);
    expect(patch).toEqual(whole.patch);
    expect(whole.missing).toBe(0);
    expect(sampler.progress).toBeNull();

    // At high water the low ground is water too, and the ground itself is the same.
    const high = [...whole.patch.height].sort((a, b) => a - b)[whole.patch.height.length >> 1]!;
    let wet = null;
    while (!wet) wet = sampler.sample(site, 100, 100, high);
    expect(wet.height).toEqual(whole.patch.height);
    let flooded = 0;
    wet.water.forEach((w, k) => {
      const h = wet.height[k]!;
      if (Math.abs(h - high) < 0.02) return;
      if (h < high) {
        expect(w).toBe(1);
        flooded += 1 - whole.patch.water[k]!;
      } else expect(w).toBe(whole.patch.water[k]);
    });
    expect(flooded).toBeGreaterThan(0);
  });
});
