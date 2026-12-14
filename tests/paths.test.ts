/**
 * Footpaths and game trails (WP-2.6, D-066, D-581): the growth rules'
 * invariants on a generated world — footpaths between neighboring settlements,
 * out to the network and down to the mill streams; trails from the water up
 * toward the divides — and the acceptance rule that a path edits no terrain
 * (D-066): the record is topology only, and the alignment tier's paint order
 * holds a path below every corridor, so no formation of theirs can lift the
 * ground or enter a protected channel. The same seed builds the same paths.
 * The engine describe covers the class-keyed routing the paths align with
 * (WP-2.6 B): narrow bands, wading and footbridge costs, and the no-earthworks
 * store (`pathLink`), all synthetic and quick.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { CubeGrid } from '../src/core/cubeGrid';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RIVER_TUNING } from '../src/world/rivers';
import { BRIDGE_MIN_DISCHARGE } from '../src/world/graph/movement';
import {
  CITY_MIN_POPULATION,
  hamletStart,
  PathClass,
  RoadClass,
  surfaceDistance,
} from '../src/world/graph/graph';
import type { WorldGraph } from '../src/world/graph/graph';
import { PATH_TUNING } from '../src/world/graph/paths';
import { CLASS_PRIORITY } from '../src/world/networks/alignments';
import { STRUCTURE } from '../src/world/networks/alignment';
import {
  bandFor,
  bandForTask,
  CLASS_KEYS,
  GROUND_TUNING,
  LINK_TUNING,
  NETWORK,
  pathLink,
  planLink,
  WANDER_FADE,
} from '../src/world/networks/link';
import type { AlignedLink, LinkPlan } from '../src/world/networks/link';
import { CROSSING_TUNING, crossingCost } from '../src/world/networks/riverCrossings';
import { gnomonic } from '../src/world/networks/pieces';
import { linkTasks } from '../src/world/networks/tasks';

describe('footpaths and game trails on a generated world (seed 1983)', () => {
  const grid = new CubeGrid(128);
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 1983 }, { grid });
  const g = w.graph;
  const s = g.settlements;
  const n = s.population.length;
  const R = g.radius;
  const ctx = w.build.ctx;
  const label = ctx.labels.label;
  /** Donors per cell: zero marks a drainage divide. */
  const donors = new Int32Array(grid.cellCount);
  for (let c = 0; c < grid.cellCount; c++) {
    const r = ctx.receiver[c]!;
    if (r >= 0) donors[r]!++;
  }
  const key = (p: Float64Array, o: number) => `${p[o]},${p[o + 1]},${p[o + 2]}`;
  const settleIdx = new Map<string, number>();
  const settleCells = new Set<number>();
  for (let i = 0; i < n; i++) {
    settleIdx.set(key(s.points, i * 3), i);
    settleCells.add(s.cells[i]!);
  }
  const millIdx = new Map<string, number>();
  for (let j = 0; j < g.mills.count; j++) millIdx.set(key(g.mills.points, j * 3), j);
  /** A trail terminal: a confluence of headwater streams, or a lake shore. */
  const isTerminal = (c: number) => {
    if (ctx.discharge[c]! >= RIVER_TUNING.headwaterDischarge && donors[c]! >= 2) return true;
    for (let k = 0; k < 8; k++) {
      const nb = grid.neighbors8[c * 8 + k]!;
      if (nb >= 0 && ctx.lakeDepth[nb]! > 0) return true;
    }
    return false;
  };

  it('grows footpaths from the settlements: neighbors, lanes and mill spurs', () => {
    const p = g.paths;
    expect(p.count).toBeGreaterThan(0);
    // End-pair keys, to find each mill's spur without a rescan.
    const pair = (k: number) => {
      const o = p.offsets[k]! * 3;
      const a = key(p.points, o);
      const b = key(p.points, o + 3);
      return a < b ? `${a}|${b}` : `${b}|${a}`;
    };
    const pairs = new Set<string>();
    for (let k = 0; k < p.count; k++) pairs.add(pair(k));
    let neighbor = 0;
    let lane = 0;
    let mill = 0;
    const perSettlement = new Map<number, number>();
    for (let k = 0; k < p.count; k++) {
      expect(p.offsets[k + 1]! - p.offsets[k]!).toBe(2);
      const cls = p.pathClass[k]!;
      expect(cls === PathClass.Footpath || cls === PathClass.Trail).toBe(true);
      const o = p.offsets[k]! * 3;
      const a: [number, number, number] = [p.points[o]!, p.points[o + 1]!, p.points[o + 2]!];
      const b: [number, number, number] = [p.points[o + 3]!, p.points[o + 4]!, p.points[o + 5]!];
      const d = surfaceDistance(a, b, R);
      // One landmass, both ends on it.
      expect(label[p.cells[2 * k]!]).toBeGreaterThanOrEqual(0);
      expect(label[p.cells[2 * k]!]).toBe(label[p.cells[2 * k + 1]!]);
      if (cls !== PathClass.Footpath) continue;
      // Every footpath starts at a settlement.
      const i =
        settleIdx.get(`${a[0]},${a[1]},${a[2]}`) ?? settleIdx.get(`${b[0]},${b[1]},${b[2]}`);
      expect(i, `footpath ${k} starts at a settlement`).toBeDefined();
      const both =
        settleIdx.has(`${a[0]},${a[1]},${a[2]}`) && settleIdx.has(`${b[0]},${b[1]},${b[2]}`);
      if (both) {
        // A neighbor link: settlement to settlement, within the Gabriel reach.
        neighbor++;
        expect(settleCells.has(p.cells[2 * k]!)).toBe(true);
        expect(settleCells.has(p.cells[2 * k + 1]!)).toBe(true);
        expect(d).toBeLessThanOrEqual(PATH_TUNING.footReach * 1.001);
      } else if (i !== undefined) {
        const far = settleIdx.has(`${a[0]},${a[1]},${a[2]}`) ? b : a;
        const millIndex = millIdx.get(`${far[0]},${far[1]},${far[2]}`);
        if (millIndex !== undefined && g.mills.settlement[millIndex] === i) {
          // A mill spur: the settlement's point to its streamside site.
          mill++;
          const c = settleIdx.has(`${a[0]},${a[1]},${a[2]}`)
            ? p.cells[2 * k + 1]!
            : p.cells[2 * k]!;
          expect(ctx.discharge[c]!, `mill spur ${k} ends on a river cell`).toBeGreaterThanOrEqual(
            BRIDGE_MIN_DISCHARGE,
          );
          const per = (perSettlement.get(i) ?? 0) + 1;
          perSettlement.set(i, per);
          expect(per, `settlement ${i} keeps few mill spurs`).toBeLessThanOrEqual(
            s.population[i]! >= CITY_MIN_POPULATION ? 2 : 1,
          );
        } else {
          // A lane link: the settlement out to the drawn or tracked network.
          lane++;
          expect(d).toBeLessThanOrEqual(PATH_TUNING.laneReach * 1.001);
        }
      }
    }
    expect(neighbor).toBeGreaterThan(0);
    expect(lane).toBeGreaterThan(0);
    // A spur whose segment another rule already drew (a lane to the same
    // streamside point) is not stored twice; every site is still reached.
    expect(mill).toBeLessThanOrEqual(g.mills.count);
    // Every mill site has its spur, whatever else ends there.
    for (let j = 0; j < g.mills.count; j++) {
      const i = g.mills.settlement[j]!;
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i, `mill ${j} belongs to a village, town or city`).toBeLessThan(hamletStart(s));
      const a = key(s.points, i * 3);
      const b = key(g.mills.points, j * 3);
      expect(pairs.has(a < b ? `${a}|${b}` : `${b}|${a}`), `mill ${j} has its spur`).toBe(true);
    }
  });

  it('grows trails from the water toward the divides, within the cap', () => {
    const p = g.paths;
    let count = 0;
    for (let k = 0; k < p.count; k++) {
      if (p.pathClass[k]! !== PathClass.Trail) continue;
      count++;
      const o = p.offsets[k]! * 3;
      const a: [number, number, number] = [p.points[o]!, p.points[o + 1]!, p.points[o + 2]!];
      const b: [number, number, number] = [p.points[o + 3]!, p.points[o + 4]!, p.points[o + 5]!];
      expect(surfaceDistance(a, b, R)).toBeLessThanOrEqual(PATH_TUNING.trailLinkMax * 1.001);
      const from = p.cells[2 * k]!;
      const to = p.cells[2 * k + 1]!;
      // The far end is a terminal at the water; the near end a divide, or a
      // terminal already joined onto an earlier branch.
      expect(isTerminal(to), `trail ${k} reaches the water`).toBe(true);
      expect(
        donors[from]! === 0 || isTerminal(from),
        `trail ${k} leaves a divide or a joined terminal`,
      ).toBe(true);
    }
    expect(count).toBeGreaterThan(0);
  });

  it('edits no terrain: topology only, held below every corridor (D-066)', () => {
    // The graph's record carries no edit: points, cells and classes. When the
    // alignment tier comes to route paths (WP-2.6's next step), their paint
    // order sits below every corridor — below the tracks, which are 0 — so no
    // formation of theirs can lift the ground, and no protected channel is
    // entered (the graph tier aligns no path yet; the priority is the staged
    // guard, WP-2.93).
    expect(CLASS_PRIORITY.footpath).toBeLessThan(0);
    expect(CLASS_PRIORITY.trail).toBeLessThan(0);
    expect(Math.max(CLASS_PRIORITY.footpath, CLASS_PRIORITY.trail)).toBeLessThan(
      CLASS_PRIORITY.track,
    );
  });

  it('builds the same paths and mills from the same seed', () => {
    const w2 = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 1983 }, { grid: new CubeGrid(128) });
    const p2 = w2.graph.paths;
    expect(p2.count).toBe(g.paths.count);
    expect(p2.pathClass).toEqual(g.paths.pathClass);
    expect(p2.cells).toEqual(g.paths.cells);
    expect(p2.points).toEqual(g.paths.points);
    expect(w2.graph.mills.count).toBe(g.mills.count);
    expect(w2.graph.mills.settlement).toEqual(g.mills.settlement);
    expect(w2.graph.mills.points).toEqual(g.mills.points);
  });
});

describe('the path engine (WP-2.6: class-keyed routing, fords, the no-earthworks store)', () => {
  const R = PLANET_RADIUS;
  const center = latLonToDirection(10 * DEG, 20 * DEG);
  const frame = gnomonic(center, R);

  it('gives each class its search band, its canopy cost and its ends fade', () => {
    // The roads keep the corridor they always had; the paths hug the ground.
    expect(bandFor('local', 10_000)).toBe(3000);
    expect(bandFor('main', 4_000)).toBe(1500);
    expect(bandFor('footpath', 10_000)).toBe(600);
    expect(bandFor('footpath', 1_000)).toBe(150);
    expect(bandFor('trail', 10_000)).toBe(300);
    expect(bandFor('trail', 4_000)).toBe(250);
    // A task searches the widest band of its class and its fallbacks (P-016).
    expect(bandForTask({ cls: 'footpath', fallback: [] }, 10_000)).toBe(600);
    expect(bandForTask({ cls: 'footpath', fallback: ['local'] }, 2_000)).toBe(1500);
    // A footpath shuns the canopy, a trail does not mind it (P-016).
    expect(GROUND_TUNING.forest.footpath).toBeGreaterThan(GROUND_TUNING.forest.main);
    expect(GROUND_TUNING.forest.trail).toBeLessThan(GROUND_TUNING.forest.main);
    // A road holds its ends 400 m out; a path meets its ends within 25 m.
    expect(WANDER_FADE.ends.main).toBe(400);
    expect(WANDER_FADE.ends.footpath).toBe(25);
    expect(WANDER_FADE.ends.trail).toBe(25);
  });

  it('prices a crossing by its class: a trail wades, a footpath fords or footbridges', () => {
    const narrow = { river: 1, t: 0.5, u: 0.5, width: 12, sin: 1, span: 32 };
    const wide = { river: 1, t: 0.5, u: 0.5, width: 30, sin: 1, span: 60 };
    const T = CROSSING_TUNING;
    // A narrow stream: stepping stones, cheaper than a trail's wade is dear only by its constant.
    expect(crossingCost('footpath', narrow)).toBe(T.wadePerMeter * 32 + 30);
    // A wide one: a footbridge, dearer than a road's bridge would be silly not to check.
    expect(crossingCost('footpath', wide)).toBe(T.pathBase + T.pathPerMeter * 60);
    // A trail wades anything, a road still pays its bridge.
    expect(crossingCost('trail', wide)).toBe(T.wadePerMeter * 60 + 15);
    expect(crossingCost('local', wide)).toBe(T.base + T.perMeter * 60);
    expect(crossingCost('trail', wide)).toBeLessThan(crossingCost('footpath', wide));
  });

  it('routes a footpath over a ridge within its class, without fallback', () => {
    const ridge = (d: Readonly<Vec3d>) => {
      const [x, y] = frame.toPlane(d);
      return 100 + 600 * Math.exp(-((x / 2000) ** 2)) + 20 * Math.sin(y / 700);
    };
    const anchors = new Float64Array(2 * 3);
    [-3000, 3000].forEach((x, i) => {
      const d = frame.toSphere(x, 0.37 * x);
      anchors.set([d.x, d.y, d.z], i * 3);
    });
    const plan = planLink(
      { id: 0, network: NETWORK.Path, line: 0, anchors, cls: 'footpath', fallback: [] },
      ridge,
      R,
    );
    expect(plan.unrouted).toBe(0);
    expect(plan.fellBack).toBe(0);
    expect(plan.forcedPieces).toBe(0);
    expect(plan.points.length / 3).toBeGreaterThan(3000 / LINK_TUNING.step);
  });

  it('stores a path as the ground it follows, bridging only a footpath wide crossing', () => {
    const build = (cls: 'footpath' | 'trail'): AlignedLink => {
      const N = 101; // 1 km at the plan's step
      const points = new Float64Array(N * 3);
      const s = new Float64Array(N);
      const ground = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const d = frame.toSphere(-500 + i * 10, 0);
        points.set([d.x, d.y, d.z], i * 3);
        s[i] = i * 10;
        ground[i] = 100 + 10 * Math.sin(i / 9);
      }
      const plan: LinkPlan = {
        id: 3,
        network: NETWORK.Path,
        line: 3,
        points,
        s,
        ground,
        cls: Uint8Array.from({ length: N }, () => CLASS_KEYS.indexOf(cls)),
        forced: new Uint8Array(N),
        crossings: [
          // One crossing, 30 m wide (over the 24 m ford width), deck at 130 m.
          {
            lo: 44,
            hi: 56,
            deck: 130,
            water: 120,
            clearance: 1.5,
            record: [500, 0, 0, 0, 7, 30, 60, 130, 1, 10],
          },
        ],
        fellBack: 0,
        forcedPieces: 0,
        unrouted: 0,
        violations: 0,
        expansions: 0,
      };
      return pathLink(plan, R);
    };
    const foot = build('footpath');
    const trail = build('trail');
    // Both keep the crossing in the record; its width tells a ford from a footbridge.
    expect(foot.crossings.length).toBe(10);
    expect(trail.crossings.length).toBe(10);
    // The footpath bridges: one run of Bridge points at the deck, the ground elsewhere.
    let bridged = 0;
    const footN = foot.points.length / 3;
    for (let i = 0; i < footN; i++)
      if (foot.structure[i] === STRUCTURE.Bridge) {
        bridged++;
        expect(foot.design[i]).toBe(130);
        expect(foot.design[i]!).toBeGreaterThan(foot.ground[i]!);
      } else expect(foot.design[i]).toBeCloseTo(foot.ground[i]!, 3);
    expect(bridged).toBeGreaterThan(0);
    expect(bridged).toBeLessThan(footN);
    // The trail wades: the ground everywhere, Corridor all the way.
    for (let i = 0; i < trail.points.length / 3; i++) {
      expect(trail.structure[i]).toBe(STRUCTURE.Corridor);
      expect(trail.design[i]).toBeCloseTo(trail.ground[i]!, 3);
    }
  });

  it('lists the paths among the tasks, without fallbacks, skipping links too short to walk', () => {
    const dir = (x: number) => frame.toSphere(x, 0);
    const put = (out: number[], d: Vec3d) => out.push(d.x, d.y, d.z);
    const roadPts: number[] = [];
    put(roadPts, dir(-8000));
    put(roadPts, dir(-5000));
    const longPts: number[] = [];
    put(longPts, dir(-1500));
    put(longPts, dir(1500));
    const stubPts: number[] = [];
    put(stubPts, dir(2000));
    put(stubPts, dir(2020));
    const graph = {
      roads: {
        count: 1,
        offsets: Uint32Array.from([0, 2]),
        cells: Int32Array.from([0, 0]),
        points: Float64Array.from(roadPts),
        roadClass: Uint8Array.from([RoadClass.Local]),
      },
      paths: {
        count: 2,
        offsets: Uint32Array.from([0, 2, 4]),
        cells: Int32Array.from([0, 0, 0, 0]),
        points: Float64Array.from([...longPts, ...stubPts]),
        pathClass: Uint8Array.from([PathClass.Footpath, PathClass.Footpath]),
      },
    } as unknown as WorldGraph;
    const tasks = linkTasks(graph, R, { paths: true });
    const pathTasks = tasks.filter((t) => t.network === NETWORK.Path);
    // The 20 m link stays topology only; the walkable one becomes a task of its own class.
    expect(pathTasks.length).toBe(1);
    expect(pathTasks[0]!.cls).toBe('footpath');
    expect(pathTasks[0]!.fallback).toEqual([]);
    expect(tasks.filter((t) => t.network === NETWORK.Road).length).toBe(1);
    // Without the option, the roads stand alone, as they always have.
    expect(linkTasks(graph, R).length).toBe(1);
  });
});
