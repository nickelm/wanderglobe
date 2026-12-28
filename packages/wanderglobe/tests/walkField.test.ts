/** The walkability field and its searches on made ground (WP-2.123, D-704). */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import type { BodyObstacles } from '../src/world/body';
import { offsetPoint } from '../src/world/edits';
import {
  buildWalkField,
  cropField,
  FINER,
  findWalk,
  loadWalkField,
  nearWay,
  packWalkField,
  saveWalkField,
  SLOPE_CLASS,
  unpackWalkField,
  WalkCancelled,
  walkFieldKey,
  walkFieldOf,
  walkInline,
  WalkField,
  WATER_CLASS,
} from '../src/world/walk';
import type { WalkFieldData, WalkFieldRecord, WalkGround, WalkHost } from '../src/world/walk';
import type { WalkJob } from '../src/world/walk/jobs';
import { cellWay, gradeTime, waySearch } from '../src/world/walk/way';
import { refineWay } from '../src/world/walk/refine';
import { SettlementFrame } from '../src/world/settlements/frame';
import { GameStore } from '../src/world/worldStore';

const R = 500_000;
const CENTER = new Vec3d(0.3, 0.4, 0.87).normalize();
const LIMITS = {
  climb: Math.tan(40 * DEG),
  stand: Math.tan(46 * DEG),
  wade: 1.1,
  footprint: 0.5,
};
const GAIT = { speed: 2.5, swim: 0, least: 0.4 };
const frame = new SettlementFrame([CENTER.x, CENTER.y, CENTER.z], R);
const at = (x: number, y: number) => new Vec3d(...frame.toSphere(x, y));
/** A ground over the plane round the center: x east, y north (m). */
const made = (
  h: (x: number, y: number) => number,
  more: {
    water?: (x: number, y: number) => number | null;
    blocked?: (x: number, y: number) => number;
    finer?: (x: number, y: number) => number;
  } = {},
): WalkGround => {
  const plane = (d: Readonly<Vec3d>) => frame.toPlane(d.x, d.y, d.z);
  return {
    height: (d) => h(...plane(d)),
    waterLevel: (d) => more.water?.(...plane(d)) ?? null,
    blocked: (d) => more.blocked?.(...plane(d)) ?? 0,
    finer: (d) => more.finer?.(...plane(d)) ?? FINER.no,
  };
};
const fieldOf = (g: WalkGround, side = 2000) =>
  walkFieldOf(g, { center: CENTER, radius: R, limits: LIMITS, side });
/** The way over the cells and then over the ground itself. */
const walk = (g: WalkGround, f: WalkFieldData, a: Vec3d, b: Vec3d, gait = GAIT) => {
  const w = new WalkField(f);
  const way = cellWay(f, { from: w.cellAt(a), to: w.cellAt(b), gait });
  return { way, fine: refineWay(g, f, way, gait, a, b) };
};
/** The whole search over a made ground: the runner reads it in place of the tiles. */
const seek = (g: WalkGround, f: WalkFieldData, from: Vec3d, to: Vec3d) =>
  findWalk(f, {
    from,
    to,
    gait: GAIT,
    host: bareHost,
    runner: {
      size: 1,
      world: () => {},
      dispose: () => {},
      run: (given) => {
        const job = given as WalkJob;
        const v = (d: [number, number, number]) => new Vec3d(...d);
        const result =
          job.kind === 'way'
            ? cellWay(job.field, job)
            : job.kind === 'refine'
              ? refineWay(g, job.field, job.way, job.gait, v(job.from), v(job.to))
              : null;
        return Promise.resolve({ result: result as never, ms: 0 });
      },
    },
  });
/** The steepest climb between two points of a line. */
const steepest = (points: Float64Array, heights: Float32Array): number => {
  let most = 0;
  for (let i = 1; i < heights.length; i++) {
    const run =
      Math.hypot(...[0, 1, 2].map((k) => points[i * 3 + k]! - points[i * 3 - 3 + k]!)) * R;
    most = Math.max(most, (heights[i]! - heights[i - 1]!) / run);
  }
  return most;
};

const bareHost: WalkHost = {
  radius: R,
  edits: null,
  rivers: null,
  alignments: null,
  data: {
    seed: 'walk',
    radius: R,
    relief: null,
    settlements: { points: new Float64Array(0), population: new Float32Array(0) },
  },
  synthesize: (keys) =>
    Promise.resolve(
      keys.map((key) => {
        const n = 260 * 260;
        return {
          key,
          height: new Float32Array(n).fill(200),
          material: new Uint32Array(n).fill(4),
          lake: new Float32Array(n).fill(-1e9),
          minHeight: 200,
          maxHeight: 200,
        };
      }),
    ),
};

describe('the field', () => {
  it('classes the slopes by the limits and keeps the heights', () => {
    for (const [deg, name] of [
      [5, 'flat'],
      [15, 'gentle'],
      [25, 'hilly'],
      [38, 'steep'],
      [43, 'slant'],
      [50, 'slide'],
      [65, 'cliff'],
    ] as const) {
      const g = made((_, y) => 3000 + y * Math.tan(deg * DEG));
      const f = new WalkField(fieldOf(g, 500));
      const c = f.cellOf(40, 70);
      expect(f.slope(c)).toBe(SLOPE_CLASS[name]);
      expect(Math.abs(f.height(c) - (3000 + f.y(c) * Math.tan(deg * DEG)))).toBeLessThan(2);
    }
    // The same ground for a wolf's 35°.
    const g = made((_, y) => 3000 + y * Math.tan(37 * DEG));
    const wolf = { ...LIMITS, climb: Math.tan(35 * DEG), stand: Math.tan(41 * DEG) };
    const f = walkFieldOf(g, { center: CENTER, radius: R, limits: wolf, side: 500 });
    expect(new WalkField(f).slope(0)).toBe(SLOPE_CLASS.slant);
  });

  it('knows ground that is not known, water and what trees take', () => {
    const g = made(() => 10, {
      water: (x) => (x < -200 ? 10.5 : x > 200 ? 15 : null),
      blocked: (_, y) => (y > 100 ? 0.012 : 0),
    });
    const hole: WalkGround = {
      ...g,
      height: (d) => (frame.toPlane(d.x, d.y, d.z)[1] < -200 ? null : g.height(d)),
    };
    const f = new WalkField(fieldOf(hole, 800));
    expect(f.water(f.cellOf(-300, 0))).toBe(WATER_CLASS.wade);
    expect(f.water(f.cellOf(0, 0))).toBe(WATER_CLASS.dry);
    expect(f.water(f.cellOf(300, 0))).toBe(WATER_CLASS.deep);
    expect(f.blocked(f.cellOf(0, 150))).toBe(0.02);
    expect(f.slope(f.cellOf(0, -300))).toBe(SLOPE_CLASS.unknown);
    expect(f.cellOf(0, 5000)).toBe(-1);
  });

  it('gives the middle of a cell back, and the same cells from a crop', () => {
    const g = made((x, y) => 500 + 40 * Math.sin(x / 90) + 30 * Math.cos(y / 70));
    const data = fieldOf(g, 1500);
    const f = new WalkField(data);
    const c = f.cellOf(200, -300);
    expect(f.cellAt(f.direction(c, new Vec3d()))).toBe(c);
    const part = new WalkField(cropField(data, [100, -350], [250, -100], 200));
    expect(part.data.w).toBeLessThan(data.w);
    const p = part.cellOf(200, -300);
    expect(part.height(p)).toBe(f.height(c));
    expect(part.data.cells[p]).toBe(data.cells[c]);
    expect([part.x(p), part.y(p)]).toEqual([f.x(c), f.y(c)]);
  });
});

describe('a way', () => {
  it('turns back and forth up a slope whose fall line is too steep', () => {
    // 43° over 300 m of rise between two level shelves: no body climbs it straight.
    const tan = Math.tan(43 * DEG);
    const g = made((_, y) => 1000 + Math.min(300, Math.max(0, y)) * tan);
    const f = fieldOf(g);
    const from = at(0, -100);
    const to = at(0, 420);
    const { way, fine } = walk(g, f, from, to);
    expect(way.found && fine.done).toBe(true);
    // At 40° on ground of 43° a way is at least tan 43° / tan 40° as long, over the slope.
    const least = 220 + 300 * (tan / LIMITS.climb);
    expect(fine.line.length).toBeGreaterThan(least - 5);
    expect(fine.line.length).toBeLessThan(2 * least);
    expect(steepest(fine.line.points, fine.line.heights)).toBeLessThanOrEqual(LIMITS.climb + 0.01);
    expect(fine.line.climb).toBeGreaterThan(290 * tan);
    // It goes both ways across the slope, within a narrow strip.
    const narrow = made((x, y) =>
      Math.abs(x) > 60 && y > 0 && y < 300 ? 5000 : 1000 + Math.min(300, Math.max(0, y)) * tan,
    );
    const strip = walk(narrow, fieldOf(narrow), from, to);
    expect(strip.fine.done).toBe(true);
    const xs = Array.from({ length: strip.fine.line.heights.length }, (_, i) => {
      const p = strip.fine.line.points;
      return frame.toPlane(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!)[0];
    });
    const turns = xs.filter((x, i) => i > 1 && (x - xs[i - 1]!) * (xs[i - 1]! - xs[i - 2]!) < 0);
    expect(turns.length).toBeGreaterThanOrEqual(2);
    // Over the stand limit there is none.
    const steep = made((_, y) => 1000 + Math.min(300, Math.max(0, y)) * Math.tan(50 * DEG));
    const no = walk(steep, fieldOf(steep), from, to);
    expect(no.fine.done).toBe(false);
    expect(no.fine.reason).toBe('slope');
  });

  it('times a walk by Tobler and walks round a hill that costs more than the way about it', () => {
    expect(gradeTime(0)).toBe(1);
    expect(gradeTime(-0.3)).toBe(1);
    expect(gradeTime(0.1)).toBeCloseTo(Math.exp(0.35), 6);
    expect(gradeTime(0.8)).toBeCloseTo(2.5, 6);
    const flat = made(() => 100);
    const { fine } = walk(flat, fieldOf(flat), at(-500, 0), at(500, 0));
    expect(fine.line.length).toBeCloseTo(1000, -1);
    expect(fine.line.time).toBeCloseTo(fine.line.length / 2.5, 0);
    const hill = made((x, y) => 100 + 250 * Math.exp(-(x * x + y * y) / 200 ** 2));
    const over = walk(hill, fieldOf(hill), at(-500, 0), at(500, 0));
    expect(over.fine.line.climb).toBeLessThan(120);
  });

  it('wades, swims where the walker can, and names the water otherwise', () => {
    const g = made(() => 10, { water: (x) => (Math.abs(x) < 30 ? 13 : null) });
    const f = fieldOf(g, 1000);
    const dry = walk(g, f, at(-300, 0), at(300, 0));
    expect(dry.way.found).toBe(false);
    expect(dry.way.reason).toBe('water');
    const wet = walk(g, f, at(-300, 0), at(300, 0), { ...GAIT, swim: 1 });
    expect(wet.fine.done).toBe(true);
    // 60 m at 1 m/s and the rest at 2.5.
    expect(wet.fine.line.time).toBeGreaterThan(600 / 2.5 + 60 / 1 - 60 / 2.5 - 6);
  });

  it('is parted by a deep brook narrower than a cell, and a road beside it stays open', () => {
    const brook = (x: number) => Math.abs(x - 13) < 3.2;
    const g = made(() => 10, { water: (x) => (brook(x) ? 13 : null), finer: () => FINER.river });
    const f = fieldOf(g, 1000);
    expect(walk(g, f, at(-300, 0), at(300, 0)).way.found).toBe(false);
    // A road 5 m wide, level across a slope of 50°.
    const road = (y: number) => Math.abs(y - 5) < 2.6;
    const tan = Math.tan(50 * DEG);
    const bank = made((_, y) => 1000 + (road(y) ? 5 : y) * tan, { finer: () => FINER.edit });
    const along = fieldOf(bank, 1000);
    const w = walk(bank, along, at(-300, 5), at(300, 5));
    expect(w.fine.done).toBe(true);
    expect(w.fine.line.length).toBeLessThan(620);
  });

  it('takes a link over what the ground does not carry', () => {
    const g = made(() => 10, { water: (x) => (Math.abs(x) < 30 ? 13 : null) });
    const f = fieldOf(g, 1000);
    const w = new WalkField(f);
    const ends = [at(-40, 100), at(40, 100)];
    f.links = [
      {
        kind: 'bridge',
        a: w.cellAt(ends[0]!),
        b: w.cellAt(ends[1]!),
        points: Float64Array.from(ends.flatMap((p) => [p.x, p.y, p.z])),
        heights: Float32Array.of(12, 12),
        length: 80,
        up: 0,
        down: 0,
      },
    ];
    for (const [a, b] of [
      [at(-300, 0), at(300, 0)],
      [at(300, 0), at(-300, 0)],
    ] as const) {
      const got = walk(g, f, a, b);
      expect(got.way.found && got.fine.done).toBe(true);
      expect([...got.way.links].filter((l) => l === 0)).toHaveLength(1);
      expect(got.fine.line.heights).toContain(12);
    }
  });

  it('says where it came nearest when the goal is shut in, and finds the one way up', async () => {
    const wall = made((x, y) => {
      const r = Math.hypot(x - 300, y);
      return r < 100 ? 200 : r < 150 ? 200 - (r - 100) * 3 : 50;
    });
    const got = await seek(wall, fieldOf(wall), at(-500, 0), at(300, 0));
    expect(got.found).toBe(false);
    expect(got.reason).toBe('slope');
    expect(got.refined).toBe(true);
    // It stands at the foot of the wall.
    expect(got.short).toBeGreaterThan(100);
    expect(got.short).toBeLessThan(190);
    // A stair in the wall's far side is found.
    const stair = made((x, y) => {
      const r = Math.hypot(x - 300, y);
      const wide = x > 300 && Math.abs(y) < 30;
      if (r < 100) return 200;
      return wide ? Math.max(50, 200 - (r - 100) * 0.7) : r < 150 ? 200 - (r - 100) * 3 : 50;
    });
    const up = await seek(stair, fieldOf(stair), at(-500, 0), at(300, 0));
    expect(up.found).toBe(true);
    expect(up.short).toBeLessThan(6);
    expect(up.line.length).toBeGreaterThan(1000);
  });

  it('goes on with cells closed as if it began anew', () => {
    const g = made((x, y) => 500 + 90 * Math.sin(x / 70) * Math.cos(y / 60), {
      water: (x) => (Math.abs(x) < 20 ? 700 : null),
    });
    const f = fieldOf(g, 1500);
    const w = new WalkField(f);
    // Two fords over the river.
    f.links = [200, -350].map((y) => ({
      kind: 'ford' as const,
      a: w.cellOf(-40, y),
      b: w.cellOf(40, y),
      points: new Float64Array(6),
      heights: new Float32Array(2),
      length: 80,
      up: 3,
      down: 1,
    }));
    const ask = { from: w.cellOf(-600, 100), to: w.cellOf(600, 150), gait: GAIT };
    const search = waySearch(f, ask);
    const shut: number[] = [];
    const vias = new Set<number>();
    let last = 0;
    let fresh = 0;
    let went = 0;
    for (let k = 0; k < 25; k++) {
      const got = search(shut);
      const anew = cellWay(f, { ...ask, shut });
      expect(got.found).toBe(anew.found);
      expect(got.time).toBeCloseTo(anew.time, 1);
      if (!got.found) break;
      expect(got.time).toBeGreaterThanOrEqual(last - 0.01);
      last = got.time;
      if (k > 0) fresh += anew.closed;
      if (k > 0) went += got.closed;
      for (const l of got.links) if (l >= 0) vias.add(l);
      // Closes a few cells about one place of the way, its ends left open.
      const c = got.cells[5 + ((k * 7) % (got.cells.length - 10))]!;
      shut.push(...[c - 1, c, c + 1, c + f.w, c - f.w].filter((n) => !shut.includes(n)));
    }
    expect(shut.length).toBeGreaterThan(60);
    expect(vias.size).toBe(2);
    expect(went).toBeLessThan(0.7 * fresh);
  });

  it('gives the same way twice', () => {
    const g = made((x, y) => 500 + 60 * Math.sin(x / 130) * Math.cos(y / 110));
    const f = fieldOf(g);
    const a = walk(g, f, at(-700, -600), at(650, 700));
    const b = walk(g, fieldOf(g), at(-700, -600), at(650, 700));
    expect(b).toEqual(a);
  });
});

describe('the way round what holds a body', () => {
  const body = { radius: 0.35, height: 0.9 };
  const limits = { ...LIMITS, climb: Math.tan(35 * DEG), wade: 0.4, step: 0.25 };

  it('walks round a wall and a pond', () => {
    // A wall from y = -12 to 12 at x = 10.
    const obstacles: Pick<BodyObstacles, 'push'> = {
      push: (d, _f, shape, out) => {
        const [x, y] = frame.toPlane(d.x, d.y, d.z);
        out.set(0, 0, 0);
        return Math.abs(x - 10) < 0.3 + shape.radius && Math.abs(y) < 12 ? 0.1 : 0;
      },
    };
    const g = made(() => 100);
    const o = { ground: g, radius: R, from: at(0, 0), to: at(20, 0), limits, body };
    const free = nearWay(o);
    expect(free.arrives).toBe(true);
    expect(free.length).toBeLessThan(22);
    const round = nearWay({ ...o, obstacles, spacing: 1 });
    expect(round.arrives).toBe(true);
    expect(round.length).toBeGreaterThan(28);
    const reach = Math.max(...round.points.map((p) => Math.abs(frame.toPlane(p.x, p.y, p.z)[1])));
    expect(reach).toBeGreaterThanOrEqual(12);
  });

  it('goes as near as it can, and no farther than it is let', () => {
    const cliff = made((x) => (x > 15 ? 120 : 100));
    const o = { ground: cliff, radius: R, from: at(0, 0), to: at(20, 0), limits, body };
    const got = nearWay(o);
    expect(got.arrives).toBe(false);
    const end = got.points[got.points.length - 1]!;
    expect(frame.toPlane(end.x, end.y, end.z)[0]).toBeGreaterThan(12);
    expect(got.reads).toBeLessThanOrEqual(616);
    expect(nearWay({ ...o, most: 100 }).reads).toBeLessThanOrEqual(116);
  });
});

describe('the record', () => {
  const g = made((x, y) => 500 + 60 * Math.sin(x / 130) * Math.cos(y / 110));

  it('comes back from a game’s own store', async () => {
    const f = fieldOf(g);
    const w = new WalkField(f);
    f.links = [
      {
        kind: 'ford',
        a: w.cellOf(0, 0),
        b: w.cellOf(40, 0),
        points: Float64Array.of(0, 0, 1, 0, 1, 0),
        heights: Float32Array.of(3, 4),
        length: 40,
        up: 1,
        down: 0,
      },
    ];
    const store = new GameStore<WalkFieldRecord>({ name: 'test-walks', keyPath: 'key' });
    const key = walkFieldKey({
      world: '1983-abc',
      alignments: null,
      center: CENTER,
      limits: LIMITS,
    });
    expect(await loadWalkField(store, key)).toBeNull();
    const kept = await saveWalkField(store, key, f);
    expect(kept.packed.byteLength).toBeLessThan(f.cells.length * 2);
    expect(await loadWalkField(store, key)).toEqual(f);
    // Another version's record reads as none.
    expect(await unpackWalkField({ ...kept, version: 0 })).toBeNull();
    expect((await packWalkField(key, f)).packed.byteLength).toBe(kept.packed.byteLength);
    store.close();
  });

  it('is keyed by the world, the roads, the region and the limits', () => {
    const o = {
      world: '1983-abc',
      alignments: { version: 11, water: 2, count: 90 },
      center: CENTER,
      limits: LIMITS,
    };
    const keys = [
      o,
      { ...o, world: '4-abc' },
      { ...o, alignments: null },
      { ...o, alignments: { version: 12, water: 2, count: 90 } },
      // The roads alone, before the footpaths are laid.
      { ...o, alignments: { version: 11, water: 2, count: 9 } },
      { ...o, center: at(100, 0) },
      { ...o, side: 20_000 },
      { ...o, limits: { ...LIMITS, climb: 0.7 } },
      { ...o, also: 'dam' },
    ].map(walkFieldKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(walkFieldKey({ ...o })).toBe(keys[0]);
  });
});

describe('the build', () => {
  const host = (over: Partial<WalkHost> = {}): WalkHost => ({ ...bareHost, ...over });

  it('fills a region from its tiles, tells how far it is and can be stopped', async () => {
    const shares: number[] = [];
    const o = { center: CENTER, limits: LIMITS, side: 7000 };
    const { field, stats } = await buildWalkField(host(), {
      ...o,
      runner: walkInline(),
      onProgress: (s) => shares.push(s),
    });
    expect(stats.unknown).toBe(0);
    expect(stats.patches).toBe(4);
    expect(shares).toEqual([0.25, 0.5, 0.75, 1]);
    const f = new WalkField(field);
    expect(f.slope(f.cellOf(0, 0))).toBeLessThan(SLOPE_CLASS.slant);
    const h = host();
    const way = await findWalk(field, {
      from: at(-900, 0),
      to: at(900, 300),
      gait: GAIT,
      runner: walkInline(),
      host: h,
    });
    expect(way.found && way.refined).toBe(true);
    expect(way.short).toBeLessThan(6);
    let asked = 0;
    await expect(
      buildWalkField(host(), { ...o, runner: walkInline(), cancelled: () => ++asked > 3 }),
    ).rejects.toBeInstanceOf(WalkCancelled);
  });

  it('passes on what fails in a job', async () => {
    const bad = host({
      synthesize: (keys) => Promise.resolve(keys.map((key) => ({ key }) as never)),
    });
    await expect(
      buildWalkField(bad, { center: CENTER, limits: LIMITS, side: 500, runner: walkInline() }),
    ).rejects.toThrow();
  });
});

it('offsetPoint and the plane agree on what east is', () => {
  const [x, y] = frame.toPlane(
    ...(Object.values(offsetPoint(CENTER, Math.PI / 2, 100, 0, R)).slice(0, 3) as [
      number,
      number,
      number,
    ]),
  );
  expect(Math.round(x)).toBe(100);
  expect(Math.round(y)).toBe(0);
});
