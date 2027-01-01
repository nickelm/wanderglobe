/**
 * The alignment stage: links aligned whole over their pieces,
 * thinned, packed into the stored record and turned into corridor edits, and
 * the stage's tasks and orchestration.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import type { RiverIndex } from '../src/world/riverIndex';
import {
  TASK_RIVER_FIELDS,
  taskRivers,
  TaskRiverLookup,
} from '../src/world/networks/riverCrossings';
import { TerrainEdits } from '../src/world/edits';
import { ARCH_FILL, STRUCTURE, TUNNEL_CUT, TUNNEL_GRADE } from '../src/world/networks/alignment';
import { BridgeKind } from '../src/world/graph/graph';
import { archCount } from '../src/world/graph/bridges';
import {
  alignedPoint,
  alignmentCorridors,
  alignmentStats,
  archSites,
  BridgeAim,
  bridgeAimPoints,
  matchBridges,
  packAlignments,
} from '../src/world/networks/alignments';
import { buildAlignments } from '../src/world/networks/build';
import { roadStations } from '../src/render/world/camera/observerStations';
import {
  alignLink,
  CLASS_KEYS,
  CROSSING_FIELDS,
  NETWORK,
  UNROUTED,
} from '../src/world/networks/link';
import type { LinkTask } from '../src/world/networks/link';
import { gnomonic } from '../src/world/networks/pieces';
import { ROUTE_CLASSES } from '../src/world/networks/router';
import { ALIGN_LEVEL, taskTiles, tileHeightSampler } from '../src/world/networks/tileHeights';

const R = PLANET_RADIUS;
const center = latLonToDirection(10 * DEG, 20 * DEG);
const frame = gnomonic(center, R);

/** A ridge 600 m high and about 2 km wide across the link at x = 0. */
const ridge = (d: Readonly<Vec3d>) => {
  const [x, y] = frame.toPlane(d);
  return 100 + 600 * Math.exp(-((x / 2000) ** 2)) + 20 * Math.sin(y / 700);
};

function task(
  xs: number[],
  cls: LinkTask['cls'] = 'local',
  fallback: LinkTask['fallback'] = ['mountainRoad'],
): LinkTask {
  const anchors = new Float64Array(xs.length * 3);
  xs.forEach((x, i) => {
    const d = frame.toSphere(x, 0.37 * x);
    anchors.set([d.x, d.y, d.z], i * 3);
  });
  return { id: 0, network: NETWORK.Road, line: 7, anchors, cls, fallback };
}

describe('links', () => {
  const t = task([-9000, 0, 9000]);
  const link = alignLink(t, ridge, R);
  const n = link.design.length;
  const at = (i: number) =>
    new Vec3d(link.points[i * 3]!, link.points[i * 3 + 1]!, link.points[i * 3 + 2]!);

  it('runs from the first anchor to the last, through the middle one', () => {
    expect(at(0).distanceTo(frame.toSphere(-9000, -3330)) * R).toBeLessThan(0.01);
    expect(at(n - 1).distanceTo(frame.toSphere(9000, 3330)) * R).toBeLessThan(0.01);
    expect(link.unrouted).toBe(0);
    expect(link.length).toBeGreaterThan(2 * 9000 * Math.hypot(1, 0.37) * 0.999);
  });

  it('pins its ends to the ground and keeps every routed point within its grade', () => {
    expect(link.design[0]).toBeCloseTo(ridge(at(0)), 1);
    expect(link.design[n - 1]).toBeCloseTo(ridge(at(n - 1)), 1);
    for (let i = 1; i < n; i++) {
      const c = Math.min(link.cls[i]!, link.cls[i - 1]!);
      if (c === UNROUTED) continue;
      const L = at(i).distanceTo(at(i - 1)) * R;
      // Thinned chords cut across arcs: allow the profile tolerance either side.
      const g = (Math.abs(link.design[i]! - link.design[i - 1]!) - 0.2) / L;
      expect(g).toBeLessThanOrEqual(
        Math.max(
          ROUTE_CLASSES[CLASS_KEYS[link.cls[i]!]!].maxGrade,
          ROUTE_CLASSES[CLASS_KEYS[link.cls[i - 1]!]!].maxGrade,
        ) + 1e-3,
      );
    }
  });

  it('is thinned to segments under 500 m, more points on the climb than on the flat', () => {
    let longest = 0;
    for (let i = 1; i < n; i++) longest = Math.max(longest, at(i).distanceTo(at(i - 1)) * R);
    expect(longest).toBeLessThanOrEqual(500.01);
    expect(n).toBeLessThan(link.length / 10 / 3);
  });

  it('is deterministic', () => {
    const again = alignLink(t, ridge, R);
    expect(Array.from(again.points)).toEqual(Array.from(link.points));
    expect(Array.from(again.design)).toEqual(Array.from(link.design));
  });

  it('packs into the record, which gives back the points and the corridor edits', () => {
    const other = { ...alignLink({ ...task([-9000, -2000]), id: 1 }, ridge, R) };
    const al = packAlignments([other, link], R, { ms: 1, tiles: 0 });
    expect(al.count).toBe(2);
    expect(al.line[0]).toBe(7);
    expect(al.offsets[1]! - al.offsets[0]!).toBe(n);
    for (const i of [0, n >> 1, n - 1])
      expect(alignedPoint(al, 0, al.offsets[0]! + i).distanceTo(at(i)) * R).toBeLessThan(0.05);
    const corridors = alignmentCorridors(al, null);
    expect(corridors.length).toBeGreaterThan(0);
    const edits = new TerrainEdits({ radius: R, corridors });
    // On the formation, the edited ground is the design elevation.
    const m = n >> 1;
    if (link.structure[m] === STRUCTURE.Corridor && link.structure[m + 1] === STRUCTURE.Corridor) {
      expect(edits.apply(at(m), ridge(at(m)))).toBeCloseTo(link.design[m]!, 0);
    }
    const s = alignmentStats(al);
    expect(s.links).toBe(2);
    expect(s.km).toBeGreaterThan(18);
    // The most winding stretch gets an observer station, looking at it from the side.
    const stations = roadStations(al, R, 3);
    expect(stations.length).toBeGreaterThan(0);
    expect(stations[0]!.kind).toBe('road');
    const k = Number(stations[0]!.key.split('-')[1]);
    const i = Number(stations[0]!.key.split('-')[2]);
    const d = stations[0]!.point.distanceTo(alignedPoint(al, k, i)) * R;
    expect(d).toBeGreaterThan(500);
    expect(d).toBeLessThan(3000);
  });
});

describe('a road in a settlement (WP-2.255)', () => {
  const level = () => 100;
  const ends = task([-9000, 9000]);
  const ground = { height: level, seed: 5 };
  const planOf = (towns?: readonly [number, number]) =>
    alignLink({ ...ends, ...(towns ? { towns } : {}) }, ground, R);
  /** The line's points within `reach` m of its first end: along and across the way out. */
  const near = (l: ReturnType<typeof planOf>, reach: number): [number, number][] => {
    const h = Math.hypot(1, 0.37);
    return Array.from({ length: l.design.length }, (_, i) => {
      const [x, y] = frame.toPlane(
        new Vec3d(l.points[i * 3]!, l.points[i * 3 + 1]!, l.points[i * 3 + 2]!),
      );
      return [(x + 9000 + 0.37 * (y + 3330)) / h, (y + 3330 - 0.37 * (x + 9000)) / h] as [
        number,
        number,
      ];
    }).filter(([a]) => a < reach);
  };
  /** How far the one line strays from the other. */
  const sway = (p: [number, number][], q: [number, number][]) =>
    Math.max(
      ...p.map(([x, y]) =>
        Math.min(
          ...q.slice(1).map(([bx, by], i) => {
            const [ax, ay] = q[i]!;
            const [ex, ey] = [bx - ax, by - ay];
            const t = ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey);
            const f = Math.min(1, Math.max(0, t));
            return Math.hypot(x - ax - f * ex, y - ay - f * ey);
          }),
        ),
      ),
    );

  it('bends by some meters either side and holds the middle', () => {
    const [straight, bent] = [planOf(), planOf([600, 0])];
    const p = near(bent, 600);
    const off = sway(p, near(straight, 1200));
    expect(off).toBeGreaterThan(5);
    expect(off).toBeLessThan(25);
    expect(Math.hypot(...p[0]!)).toBeLessThan(0.01);
    // No bend is tighter than the class allows.
    for (let i = 1; i + 1 < p.length; i++) {
      const [u, v] = [p[i - 1]!, p[i]!].map((q, k) => [p[i + k]![0] - q[0], p[i + k]![1] - q[1]]);
      const turn = Math.abs(
        Math.atan2(u![0]! * v![1]! - u![1]! * v![0]!, u![0]! * v![0]! + u![1]! * v![1]!),
      );
      const long = (Math.hypot(u![0]!, u![1]!) + Math.hypot(v![0]!, v![1]!)) / 2;
      expect(long / Math.max(turn, 1e-9)).toBeGreaterThan(ROUTE_CLASSES.local.minRadius);
    }
  });

  it('leaves the other end and a road between no towns as they were', () => {
    const far = (l: ReturnType<typeof planOf>) => Array.from(l.points.slice(-30));
    expect(far(planOf([600, 0]))).toEqual(far(planOf()));
    expect(Array.from(planOf([0, 0]).points)).toEqual(Array.from(planOf().points));
  });

  it('is the same on every run', () => {
    expect(Array.from(planOf([600, 300]).points)).toEqual(Array.from(planOf([600, 300]).points));
  });
});

describe('structures', () => {
  /** A cliff 300 m high across the whole band at x = 0: no class climbs it within its grade. */
  const cliff = (d: Readonly<Vec3d>) => {
    const [x] = frame.toPlane(d);
    return 100 + 300 / (1 + Math.exp(-x / 30));
  };
  /** A canyon 250 m deep and about 300 m wide across the link. */
  const canyon = (d: Readonly<Vec3d>) => {
    const [x, y] = frame.toPlane(d);
    return 400 - 250 * Math.exp(-((x / 150) ** 2)) + 10 * Math.sin(y / 900);
  };
  const count = (l: ReturnType<typeof alignLink>, kind: number) =>
    Array.from(l.structure).filter((x) => x === kind).length;
  /** The steepest grade on the ground and the deepest cut and fill the edits are left. */
  const onGround = (l: ReturnType<typeof alignLink>) => {
    let grade = 0;
    let cut = 0;
    let fill = 0;
    const p = (i: number) =>
      new Vec3d(l.points[i * 3]!, l.points[i * 3 + 1]!, l.points[i * 3 + 2]!);
    for (let i = 1; i < l.design.length; i++) {
      if (l.structure[i] !== STRUCTURE.Corridor || l.structure[i - 1] !== STRUCTURE.Corridor)
        continue;
      const L = p(i).distanceTo(p(i - 1)) * R;
      // Thinned chords cut across arcs: allow the profile tolerance.
      grade = Math.max(grade, (Math.abs(l.design[i]! - l.design[i - 1]!) - 0.3) / L);
      cut = Math.max(cut, l.ground[i]! - l.design[i]!);
      fill = Math.max(fill, l.design[i]! - l.ground[i]!);
    }
    return { grade, cut, fill };
  };

  it('takes a forced piece into a tunnel up the cliff, on a local road as on a main one', () => {
    for (const cls of ['local', 'main'] as const) {
      const l = alignLink(task([-3000, 3000], cls), cliff, R);
      expect(l.forced).toBeGreaterThan(0);
      expect(count(l, STRUCTURE.Tunnel)).toBeGreaterThan(0);
      // On the ground no steeper than TUNNEL_GRADE, and no edit deeper than the thresholds.
      const g = onGround(l);
      expect(g.grade).toBeLessThanOrEqual(TUNNEL_GRADE + 1e-3);
      expect(g.cut).toBeLessThanOrEqual(TUNNEL_CUT);
      expect(g.fill).toBeLessThanOrEqual(ARCH_FILL);
    }
  });

  it('carries a road over a canyon on arches, not on a fill', () => {
    const l = alignLink(task([-4000, 4000], 'main'), canyon, R);
    expect(count(l, STRUCTURE.Arches)).toBeGreaterThan(0);
    expect(onGround(l).fill).toBeLessThanOrEqual(ARCH_FILL);
    const al = packAlignments([l], R, { ms: 0, tiles: 0 });
    const sites = archSites(al);
    expect(sites.length).toBeGreaterThan(0);
    for (const site of sites) {
      expect(site.height).toBeGreaterThan(ARCH_FILL);
      expect(site.span).toBeGreaterThan(0);
      // A main road's valley bridge is stone, with an arch per ARCH_SPAN of span.
      expect(site.kind).toBe(BridgeKind.Stone);
      expect(site.arches).toBe(archCount(site.span));
    }
    // No corridor edit is built on the arches.
    const edits = new TerrainEdits({ radius: R, corridors: alignmentCorridors(al, null) });
    const mid = sites[0]!;
    const i = (mid.i0 + mid.i1) >> 1;
    const q = alignedPoint(al, 0, i);
    expect(edits.apply(q, canyon(q))).toBeCloseTo(canyon(q), 3);
  });
});

describe('rivers', () => {
  // A river 40 m wide, 30 m below the ridge's foot, running obliquely across the link's
  // straight line at x = −5 km, its surface at 95 m.
  const riverAt = (y: number) => frame.toSphere(-5000 + 0.6 * y, y);
  const segs: [number, number][] = [];
  for (let y = -6000; y < 6000; y += 1000) segs.push([y, y + 1000]);
  const rivers = {
    ids: Int32Array.from(segs.map((_, i) => 100 + i)),
    data: Float64Array.from(
      segs.flatMap(([y0, y1]) => {
        const a = riverAt(y0);
        const b = riverAt(y1);
        return [a.x, a.y, a.z, b.x, b.y, b.z, 40, 40, 95, 95, 95, 95];
      }),
    ),
  };
  const t = task([-9000, 0, 9000]);
  const link = alignLink(t, { height: ridge, rivers }, R);

  it('crosses it once, on a bridge whose deck clears the water', () => {
    expect(link.crossings.length).toBe(CROSSING_FIELDS);
    const [, , , , river, width, span, deck, sin, height] = Array.from(link.crossings);
    expect(river! >= 100 && river! < 112).toBe(true);
    expect(width).toBeCloseTo(40, 5);
    expect(span).toBeGreaterThanOrEqual(width! + 20 - 1e-6);
    expect(deck).toBeGreaterThanOrEqual(95 + 4.5 - 1e-3);
    expect(height).toBeCloseTo(deck! - 95, 5);
    // The router turns to cross squarely: the river runs at about 31° off the link's normal.
    expect(sin).toBeGreaterThan(0.9);
    expect(Array.from(link.structure)).toContain(STRUCTURE.Bridge);
  });

  it('carries no corridor on the bridge', () => {
    const al = packAlignments([link], R, { ms: 0, tiles: 0 });
    expect(al.crossings.length).toBe(CROSSING_FIELDS);
    expect(al.crossingLink[0]).toBe(0);
    const edits = new TerrainEdits({ radius: R, corridors: alignmentCorridors(al, null) });
    const p = new Vec3d(al.crossings[1]!, al.crossings[2]!, al.crossings[3]!);
    // The ground under the bridge is the ground, not a formation at deck height.
    expect(edits.apply(p, 50)).toBe(50);
  });

  it('matches the network bridge on its polyline, within reach', () => {
    const al = packAlignments([link], R, { ms: 0, tiles: 0 });
    const p = new Vec3d(al.crossings[1]!, al.crossings[2]!, al.crossings[3]!);
    const near = frame.toSphere(
      ...(frame.toPlane(p).map((v, i) => v + (i ? 3000 : 0)) as [number, number]),
    );
    const list = (road: number[], pts: Vec3d[]) =>
      ({
        road: Int32Array.from(road),
        points: Float64Array.from(pts.flatMap((q) => [q.x, q.y, q.z])),
      }) as never;
    const m = matchBridges(al, {
      road: list([7, 9], [near, near]),
    });
    expect(m.matched).toBe(1);
    expect(al.crossingBridge[0]).toBe(0);
    expect(m.unmatchedNetwork).toBe(1);
  });

  it('aims at the matched crossing, else the aligned road, else the coarse point', () => {
    const al = packAlignments([link], R, { ms: 0, tiles: 0 });
    const p = new Vec3d(al.crossings[1]!, al.crossings[2]!, al.crossings[3]!);
    const near = frame.toSphere(
      ...(frame.toPlane(p).map((v, i) => v + (i ? 3000 : 0)) as [number, number]),
    );
    const off = frame.toSphere(4000, 2500);
    const list = (road: number[], pts: Vec3d[]) =>
      ({
        road: Int32Array.from(road),
        points: Float64Array.from(pts.flatMap((q) => [q.x, q.y, q.z])),
      }) as never;
    const nb = {
      // Two bridges on line 7 (one crossing to match), one on line 9 (no link).
      road: list([7, 7, 9], [near, off, near]),
    };
    matchBridges(al, nb);
    const aims = bridgeAimPoints(al, nb).road;
    expect(Array.from(aims.how)).toEqual([BridgeAim.Matched, BridgeAim.OnRoute, BridgeAim.Coarse]);
    expect(Array.from(aims.points.subarray(0, 3))).toEqual([p.x, p.y, p.z]);
    expect(Array.from(aims.points.subarray(6, 9))).toEqual([near.x, near.y, near.z]);
    // The second sits on the aligned road, at its point nearest the bridge.
    const aim = new Vec3d(aims.points[3]!, aims.points[4]!, aims.points[5]!);
    const q = new Vec3d();
    let nearest = Infinity;
    for (let i = al.offsets[0]!; i < al.offsets[1]!; i++) {
      nearest = Math.min(nearest, alignedPoint(al, 0, i, q).distanceTo(off));
    }
    expect(aim.distanceTo(off)).toBe(nearest);
  });
});

describe('the stage', () => {
  it('lists the tiles under every band and aligns tasks in order whatever finishes first', async () => {
    const tasks = [0, 1, 2].map((id) => ({
      ...task([-9000 + id * 3000, -1000 + id * 3000]),
      id,
      line: id,
    }));
    const keys = taskTiles(tasks[0]!, R);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((k) => k.level === ALIGN_LEVEL)).toBe(true);
    let synthesized = 0;
    const al = await buildAlignments({
      tasks,
      radius: R,
      workers: 2,
      synthesize: (ks) => {
        synthesized += ks.length;
        return Promise.resolve(ks.map(() => ({ height: new Float32Array(1) })));
      },
      // The ground is analytic here; finish in reverse order.
      run: async (tk, tiles) => {
        expect(tiles.length).toBeGreaterThan(0);
        await new Promise((r) => setTimeout(r, (3 - tk.id) * 5));
        return alignLink(tk, ridge, R);
      },
    });
    expect(Array.from(al.line)).toEqual([0, 1, 2]);
    expect(al.tiles).toBe(synthesized);
  });

  it('never hands a task a tile another lane evicted', async () => {
    // Forty tasks whose tiles overlap, a cache of two tiles, eight lanes and a slow GPU:
    // a lane finds some tiles cached and waits for the rest while others evict.
    const tasks = Array.from({ length: 40 }, (_, id) => ({
      ...task([-9000 + (id % 10) * 9_000, -1000 + (id % 7) * 13_000]),
      id,
      line: id,
    }));
    let calls = 0;
    // The tiles are what this test checks; one aligned link stands in for every task's,
    // since aligning forty took 10–30 s and timed out on a loaded machine.
    const aligned = alignLink(task([-9000, -1000]), ridge, R);
    const al = await buildAlignments({
      tasks,
      radius: R,
      workers: 4,
      cacheTiles: 2,
      batch: 1,
      synthesize: async (ks) => {
        await new Promise((r) => setTimeout(r, 1 + (calls++ % 3)));
        return ks.map(() => ({ height: new Float32Array(1) }));
      },
      run: async (tk, tiles) => {
        for (const [key, h] of tiles) expect(h?.height, key).toBeInstanceOf(Float32Array);
        await new Promise((r) => setTimeout(r, 1 + (tk.id % 4)));
        return { ...aligned, id: tk.id, line: tk.line };
      },
    });
    expect(al.count).toBe(40);
  });

  it('hands a task on at once where its tiles are cached, whatever the GPU still makes (WP-2.174a)', async () => {
    // Three tasks: the third has the first's tiles, and the second's are never made
    // before the third is laid.
    const near = task([-9000, -1000]);
    const far = task([300_000, 308_000]);
    const tasks = [near, far, near].map((t, id) => ({ ...t, id, line: id }));
    const aligned = alignLink(near, ridge, R);
    let release = () => undefined as void;
    const thirdLaid = new Promise<void>((r) => (release = r));
    const first = new Set(taskTiles(near, R).map(tileKeyString));
    expect(taskTiles(far, R).some((k) => first.has(tileKeyString(k)))).toBe(false);
    const laid: number[] = [];
    await buildAlignments({
      tasks,
      radius: R,
      workers: 1,
      synthesize: async (ks) => {
        if (!ks.every((k) => first.has(tileKeyString(k)))) await thirdLaid;
        return ks.map(() => ({ height: new Float32Array(1) }));
      },
      run: async (tk) => ({ ...aligned, id: tk.id, line: tk.line }),
      onLink: (l) => {
        laid.push(l.id);
        if (l.id === 2) release();
      },
    });
    expect(laid).toEqual([0, 2, 1]);
  });

  it("looks a tile's rivers up once, and gives each task what a lookup of its own would", () => {
    const S = RIVER_SEGMENT_FIELDS;
    const looked: string[] = [];
    const index = {
      segments: { data: Float64Array.from({ length: 9 * S }, (_, i) => i) },
      // Tile x holds segments x and x + 1, so neighbors share one.
      forTile: (k: TileKey) => {
        looked.push(tileKeyString(k));
        return [k.x + 1, k.x];
      },
    } as unknown as RiverIndex;
    const key = (x: number): TileKey => ({ face: 0, level: 6, x, y: 0 });
    const lookup = new TaskRiverLookup(index, R);
    const a = lookup.of([key(0), key(1)]);
    const b = lookup.of([key(1), key(2)]);
    expect(looked).toHaveLength(3);
    expect(Array.from(a.ids)).toEqual([0, 1, 2]);
    expect(a).toEqual(taskRivers(index, [key(0), key(1)], R));
    expect(b).toEqual(taskRivers(index, [key(1), key(2)], R));
    // The index's storage may move as it grows: the records are read from where they are now.
    const grown = Float64Array.from({ length: 20 * S }, (_, i) => -i);
    (index as unknown as { segments: { data: Float64Array } }).segments.data = grown;
    expect(lookup.of([key(0)]).data[0]).toBe(-0);
    expect(lookup.of([key(0)]).data[TASK_RIVER_FIELDS]).toBe(-S);
  });

  it('samples tile heights bilinearly and counts lookups outside its tiles', () => {
    const s = tileHeightSampler(new Map());
    expect(s.height(center)).toBe(0);
    expect(s.missing()).toBe(1);
  });
});
