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
 * store (`pathLink`), all synthetic and quick. The marks describe covers part D:
 * the paint lists and their codes, the clearings and the thinning beside them,
 * the footbridge and the fords.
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
  BridgeKind,
  CITY_MIN_POPULATION,
  hamletStart,
  PathClass,
  RoadClass,
  RoadSurface,
  surfaceDistance,
} from '../src/world/graph/graph';
import type { WorldGraph } from '../src/world/graph/graph';
import { PATH_TUNING } from '../src/world/graph/paths';
import {
  CLASS_PRIORITY,
  alignedPoint,
  alignmentCorridors,
  packAlignments,
} from '../src/world/networks/alignments';
import { STRUCTURE } from '../src/world/networks/alignment';
import { buildAlignments } from '../src/world/networks/build';
import { gradeHistograms } from '../src/world/networks/editChecks';
import {
  bandFor,
  bandForTask,
  CLASS_KEYS,
  FOOTBRIDGE_LIFT,
  GROUND_TUNING,
  LINK_TUNING,
  NETWORK,
  pathLink,
  planLink,
  WANDER_FADE,
} from '../src/world/networks/link';
import type { AlignedLink, LinkPlan, LinkTask } from '../src/world/networks/link';
import { CROSSING_TUNING, crossingCost } from '../src/world/networks/riverCrossings';
import { FORMATION_HALF_WIDTH, gnomonic } from '../src/world/networks/pieces';
import { linkTasks } from '../src/world/networks/tasks';
import type { TileGround } from '../src/world/networks/tileHeights';
import { bridgeRecords, fordRecords } from '../src/render/world/infra/bridgeRecords';
import { FORD } from '../src/render/world/infra/bridgeKit';
import { FILL_STEP, SURFACE_CODES, roadCode } from '../src/render/world/infra/causeways';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { PROFILE_TABLE, ROAD_PROFILES } from '../src/render/world/infra/roadProfile';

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
    // The crossings' banks on the fixture's sine ground (100 + 10 sin(i/9)): the
    // first run's, for the lift's cap, and the second's, for a deck it does not touch.
    let banks = -Infinity;
    for (let i = 44; i <= 56; i++) banks = Math.max(banks, 100 + 10 * Math.sin(i / 9));
    let saneBanks = -Infinity;
    for (let i = 88; i <= 100; i++) saneBanks = Math.max(saneBanks, 100 + 10 * Math.sin(i / 9));
    const saneDeck = saneBanks + 1;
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
          // One crossing, 30 m wide (over the 24 m ford width), priced at a deck
          // of 130 m — 30 m above the ground it spans. A second, sane one: its
          // deck a rope bridge's lift under the banks it spans.
          {
            lo: 44,
            hi: 56,
            deck: 130,
            water: 120,
            clearance: 1.5,
            record: [500, 0, 0, 0, 7, 30, 60, 130, 1, 10],
          },
          {
            lo: 88,
            hi: 100,
            deck: saneDeck,
            water: saneDeck - 1.5,
            clearance: 1.5,
            record: [1000, 0, 0, 0, 8, 30, 60, saneDeck, 1, 1.5],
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
    // Both keep the crossings in the record; their width tells a ford from a footbridge.
    expect(foot.crossings.length).toBe(20);
    expect(trail.crossings.length).toBe(20);
    // The footpath bridges: runs of Bridge points at their decks, the ground
    // elsewhere. The first crossing's priced deck (130) floats 30 m above the
    // ground it spans, so its run is held to a rope bridge's lift over the banks
    // (D-583); the second's deck is sane and stands as priced.
    let first = 0;
    let second = 0;
    const footN = foot.points.length / 3;
    for (let i = 0; i < footN; i++)
      if (foot.structure[i] === STRUCTURE.Bridge) {
        const d = foot.design[i]!;
        expect(foot.ground[i]!).toBeLessThan(d);
        if (Math.abs(d - saneDeck) < 0.01) second++;
        else {
          expect(Math.abs(d - (banks + FOOTBRIDGE_LIFT))).toBeLessThan(0.01);
          first++;
        }
      } else expect(foot.design[i]).toBeCloseTo(foot.ground[i]!, 3);
    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(0);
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

describe('the eager record (WP-2.6 part C, D-582: the paths ride the stored alignments)', () => {
  const R = PLANET_RADIUS;
  const center = latLonToDirection(12 * DEG, 24 * DEG);
  const frame = gnomonic(center, R);
  /** Unit directions at frame coordinates (x, y), m in the gnomonic plane. */
  const at = (x: number, y: number): Vec3d => frame.toSphere(x, y);

  /** A footpath plan over 1 km of rolling ground, crossing a 30 m stream midway. */
  const pathPlan = (): LinkPlan => {
    const N = 101;
    const points = new Float64Array(N * 3);
    const s = new Float64Array(N);
    const ground = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const d = at(-500 + i * 10, 3 * Math.sin(i / 25));
      points.set([d.x, d.y, d.z], i * 3);
      s[i] = i * 10;
      ground[i] = 200 + 30 * Math.sin(i / 8);
    }
    // The crossing's own point: where the path crosses, midway.
    const p = at(0, 3 * Math.sin(2));
    return {
      id: 1,
      network: NETWORK.Path,
      line: 4,
      points,
      s,
      ground,
      cls: Uint8Array.from({ length: N }, () => CLASS_KEYS.indexOf('footpath')),
      forced: new Uint8Array(N),
      crossings: [
        // 30 m wide, over the 24 m ford width: a footbridge, deck at 260 m.
        {
          lo: 44,
          hi: 56,
          deck: 260,
          water: 250,
          clearance: 1.5,
          record: [500, p.x, p.y, p.z, 7, 30, 60, 260, 1, 10],
        },
      ],
      fellBack: 0,
      forcedPieces: 0,
      unrouted: 0,
      violations: 0,
      expansions: 0,
    };
  };

  /** A local road on the same ground: a corridor in fill, the kind the edits build. */
  const roadLink = (): AlignedLink => {
    const N = 21;
    const points = new Float64Array(N * 3);
    let length = 0;
    let last: Vec3d | null = null;
    for (let i = 0; i < N; i++) {
      const d = at(-500 + i * 50, 0);
      points.set([d.x, d.y, d.z], i * 3);
      if (last) length += 2 * R * Math.asin(d.distanceTo(last) / (2 * R));
      last = d;
    }
    return {
      id: 0,
      network: NETWORK.Road,
      line: 0,
      points,
      design: Float32Array.from({ length: N }, (_, i) => 205 + 5 * Math.sin(i / 4)),
      ground: Float32Array.from({ length: N }, () => 200),
      structure: Uint8Array.from({ length: N }, () => STRUCTURE.Corridor),
      cls: Uint8Array.from({ length: N }, () => CLASS_KEYS.indexOf('local')),
      fellBack: 0,
      forced: 0,
      unrouted: 0,
      violations: 0,
      expansions: 0,
      length,
      crossings: new Float64Array(0),
    };
  };

  it('routes a path through the two-trip stage in one trip: no data tiles, no profile', async () => {
    const plan = pathPlan();
    const anchors = new Float64Array(2 * 3);
    anchors.set([plan.points[0]!, plan.points[1]!, plan.points[2]!], 0);
    anchors.set([plan.points[3 * 100]!, plan.points[3 * 100 + 1]!, plan.points[3 * 100 + 2]!], 3);
    const task: LinkTask = {
      id: 0,
      network: NETWORK.Path,
      line: 4,
      anchors,
      cls: 'footpath',
      fallback: [],
    };
    let groundTiles = 0;
    const al = await buildAlignments({
      tasks: [task],
      radius: R,
      workers: 1,
      synthesize: async (keys) => keys.map((): TileGround => ({ height: new Float32Array([0]) })),
      plan: async () => plan,
      synthesizeGround: async (keys) => {
        groundTiles += keys.length;
        return keys.map(() => ({ height: new Float32Array() }));
      },
      profile: async () => {
        throw new Error('a path takes no profile trip');
      },
    });
    expect(groundTiles).toBe(0);
    expect(al.count).toBe(1);
    expect(al.network[0]).toBe(NETWORK.Path);
    expect(al.cls[0]).toBe(CLASS_KEYS.indexOf('footpath'));
    // The store: the ground everywhere but the bridged run, and the crossing held.
    let bridges = 0;
    for (let i = 0; i < al.offsets[1]!; i++)
      if (al.structure[i] === STRUCTURE.Bridge) bridges++;
      else expect(al.design[i]).toBeCloseTo(al.ground[i]!, 3);
    expect(bridges).toBeGreaterThan(0);
    expect(al.crossingLink.length).toBe(1);
  });

  it('carries the paths in the record and edits no ground for them (D-066)', () => {
    const road = roadLink();
    const path = pathLink(pathPlan(), R);
    const roadsOnly = packAlignments([road], R, { ms: 0, tiles: 0 });
    const both = packAlignments([road, path], R, { ms: 0, tiles: 0 });
    // The record holds both, the roads first (packed in link order).
    expect(roadsOnly.count).toBe(1);
    expect(both.count).toBe(2);
    expect(both.network[0]).toBe(NETWORK.Road);
    expect(both.network[1]).toBe(NETWORK.Path);
    // The path rides the record but never the edit stack: the road's corridor is
    // the same one edit, to the point, whether the path is there or not.
    const before = alignmentCorridors(roadsOnly, null);
    const after = alignmentCorridors(both, null);
    expect(before.length).toBe(1);
    expect(after.length).toBe(1);
    expect(after[0]!.halfWidth).toBe(before[0]!.halfWidth);
    expect(after[0]!.points.length).toBe(before[0]!.points.length);
    expect(after[0]!.priority).toBe(before[0]!.priority);
  });

  it('keeps the paths out of the roads’ grade report: their grades are the terrain’s own', () => {
    const both = packAlignments([roadLink(), pathLink(pathPlan(), R)], R, { ms: 0, tiles: 0 });
    const h = gradeHistograms(both);
    const foot = h[CLASS_KEYS.indexOf('footpath')]!;
    expect(foot.open.every((n) => n === 0)).toBe(true);
    expect(foot.overOpen).toBe(0);
    expect(foot.worst).toEqual([]);
    // The road still reports: its corridor is real work the report watches.
    const local = h[CLASS_KEYS.indexOf('local')]!;
    expect(local.open.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it('draws a footpath’s footbridge as the kit’s rope bridge, never a road’s', () => {
    const al = packAlignments([pathLink(pathPlan(), R)], R, { ms: 0, tiles: 0 });
    expect(al.crossingLink.length).toBe(1);
    // The crossing is in the record, carried as the paths' own rope bridge: one
    // record, flagged foot, with no name, no arches and no road's kind.
    const out = bridgeRecords(al);
    expect(out).toHaveLength(1);
    expect(out[0]!.foot).toBe(true);
    expect(out[0]!.kind).toBe(BridgeKind.Rope);
    expect(out[0]!.name).toBe('');
    expect(out[0]!.arches).toBe(0);
  });
});

describe('the marks (WP-2.6 part D: paint, clearings, footbridges and fords)', () => {
  const R = PLANET_RADIUS;
  const center = latLonToDirection(12 * DEG, 24 * DEG);
  const frame = gnomonic(center, R);
  const at = (x: number, y: number): Vec3d => frame.toSphere(x, y);
  // A small real graph — settlements and roads of their own, far from the sample
  // frame — so the InfraScene runs as it does in the renderer.
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(64) });

  /**
   * A path plan over 1 km of rolling ground, 30 m off the road's line, crossing a
   * stream midway: `wide` over the ford width takes a footbridge, under it a ford.
   * `bogusWater` prices the ford's water far above the walked line (D-583).
   */
  const markPlan = (cls: 'footpath' | 'trail', wide: boolean, bogusWater?: number): LinkPlan => {
    const N = 101;
    const points = new Float64Array(N * 3);
    const s = new Float64Array(N);
    const ground = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const d = at(-500 + i * 10, 30 + 3 * Math.sin(i / 25));
      points.set([d.x, d.y, d.z], i * 3);
      s[i] = i * 10;
      ground[i] = 200 + 30 * Math.sin(i / 8);
    }
    // The crossing's own point: where the path crosses, midway.
    const p = at(0, 30 + 3 * Math.sin(2));
    return {
      id: 1,
      network: NETWORK.Path,
      line: 4,
      points,
      s,
      ground,
      cls: Uint8Array.from({ length: N }, () => CLASS_KEYS.indexOf(cls)),
      forced: new Uint8Array(N),
      crossings: [
        {
          lo: 44,
          hi: 56,
          // Wide: 30 m, a footbridge at deck 260 over water 250. Narrow: 8 m, a
          // ford, the water at 200 — deck 211, 11 m over it. A bogus water sits
          // far above the walked line with no depth under it.
          deck: wide ? 260 : (bogusWater ?? 211),
          water: wide ? 250 : (bogusWater ?? 200),
          clearance: 1.5,
          record: [
            500,
            p.x,
            p.y,
            p.z,
            7,
            wide ? 30 : 8,
            wide ? 60 : 16,
            wide ? 260 : (bogusWater ?? 211),
            1,
            wide ? 10 : bogusWater !== undefined ? 0 : 11,
          ],
        },
      ],
      fellBack: 0,
      forcedPieces: 0,
      unrouted: 0,
      violations: 0,
      expansions: 0,
    };
  };

  /** The same ground's local road, 30 m away: the marks must not touch its paint. */
  const roadLink = (): AlignedLink => {
    const N = 21;
    const points = new Float64Array(N * 3);
    let length = 0;
    let last: Vec3d | null = null;
    for (let i = 0; i < N; i++) {
      const d = at(-500 + i * 50, 0);
      points.set([d.x, d.y, d.z], i * 3);
      if (last) length += 2 * R * Math.asin(d.distanceTo(last) / (2 * R));
      last = d;
    }
    return {
      id: 0,
      network: NETWORK.Road,
      line: 0,
      points,
      design: Float32Array.from({ length: N }, (_, i) => 205 + 5 * Math.sin(i / 4)),
      ground: Float32Array.from({ length: N }, () => 200),
      structure: Uint8Array.from({ length: N }, () => STRUCTURE.Corridor),
      cls: Uint8Array.from({ length: N }, () => CLASS_KEYS.indexOf('local')),
      fellBack: 0,
      forced: 0,
      unrouted: 0,
      violations: 0,
      expansions: 0,
      length,
      crossings: new Float64Array(0),
    };
  };

  it('extends the surfaces: a mark’s code is its class, a path never carries fill', () => {
    expect(RoadSurface.Footpath).toBe(3);
    expect(RoadSurface.Trail).toBe(4);
    expect(PROFILE_TABLE).toHaveLength(5);
    // The paths' profiles: no potholes on a walked line.
    expect(ROAD_PROFILES[RoadSurface.Footpath]!.potholes).toBe(0);
    expect(ROAD_PROFILES[RoadSurface.Trail]!.potholes).toBe(0);
    // The codes: a path's mark is its class alone; a road's carries its fill above it,
    // in FILL_STEP m steps rounded up.
    expect(roadCode(RoadSurface.Trail)).toBe(RoadSurface.Trail);
    expect(roadCode(RoadSurface.Gravel, 3)).toBe(
      RoadSurface.Gravel + SURFACE_CODES * Math.ceil(3 / FILL_STEP),
    );
  });

  it('paints the marks on their own lists: the roads’ paint is untouched', () => {
    const roadsOnly = packAlignments([roadLink()], R, { ms: 0, tiles: 0 });
    const both = packAlignments([roadLink(), pathLink(markPlan('footpath', false), R)], R, {
      ms: 0,
      tiles: 0,
    });
    const a = new InfraScene(w.graph, R, roadsOnly);
    const b = new InfraScene(w.graph, R, both);
    // The roads' own segments: identical, point for point and code for code.
    expect(b.segments.count).toBe(a.segments.count);
    expect([...b.segments.data]).toEqual([...a.segments.data]);
    expect([...b.segments.codes!]).toEqual([...a.segments.codes!]);
    // The paths' own: every segment a footpath's full width and code, each a chord
    // of the record's points, none longer than the chord cap.
    expect(b.pathSegments.count).toBeGreaterThan(0);
    for (let q = 0; q < b.pathSegments.count; q++) {
      const o = q * 8;
      const data = b.pathSegments.data;
      expect(data[o + 6]).toBe(2 * FORMATION_HALF_WIDTH.footpath);
      expect(data[o + 7]).toBe(2 * FORMATION_HALF_WIDTH.footpath);
      expect(b.pathSegments.codes![q]).toBe(roadCode(RoadSurface.Footpath));
      const u = new Vec3d(data[o]!, data[o + 1]!, data[o + 2]!);
      const v = new Vec3d(data[o + 3]!, data[o + 4]!, data[o + 5]!);
      expect(u.distanceTo(v) * R).toBeLessThan(200);
    }
  });

  it('clears the trees under a valley bridge, but not the cover (WP-2.101b, D-654)', () => {
    // The road over 200 m of arches: points 8 to 12, the deck 40 m over the ground.
    const link = roadLink();
    for (let i = 8; i <= 12; i++) {
      link.structure[i] = STRUCTURE.Arches;
      link.design[i] = 240;
    }
    const al = packAlignments([link], R, { ms: 0, tiles: 0 });
    const scene = new InfraScene(w.graph, R, al);
    const bridges = bridgeRecords(al);
    expect(bridges.length).toBeGreaterThan(0);
    expect(bridges[0]!.line.style).toBe('stone');
    const o = al.offsets[0]!;
    const under = alignedPoint(al, 0, o + 10);
    const across = (m: number) =>
      under
        .clone()
        .addScaled(
          under
            .clone()
            .cross(alignedPoint(al, 0, o + 11))
            .normalize(),
          m / R,
        )
        .normalize();
    // No tree on the deck's line, by its piers' pilasters or a crown's reach beyond...
    expect(scene.isClear(under, false)).toBe(true);
    expect(scene.isClear(across(8), false)).toBe(true);
    expect(scene.isClear(across(-8), false)).toBe(true);
    // ...trees again beyond it, and the cover grows under the arches; buildings ignore it.
    expect(scene.isClear(across(20), false)).toBe(false);
    expect(scene.isClear(under, false, 0, 'tall')).toBe(false);
    expect(scene.isClear(under, false, 0, 'grass')).toBe(false);
    expect(scene.isClear(under, true)).toBe(false);
  });

  it('clears the walked line bare and thins the woods beside it', () => {
    const al = packAlignments([pathLink(markPlan('footpath', false), R)], R, { ms: 0, tiles: 0 });
    const scene = new InfraScene(w.graph, R, al);
    const o = al.offsets[0]!;
    const e = al.offsets[1]!;
    const mid = Math.floor((o + e) / 2);
    /** The stored path point `i`, and `m` m across it from the radial. */
    const acrossAt = (i: number, m: number): Vec3d => {
      const c = alignedPoint(al, 0, i);
      const f = alignedPoint(al, 0, Math.min(e - 1, i + 1));
      const b = alignedPoint(al, 0, Math.max(o, i - 1));
      const along = f.clone().sub(b).normalize();
      return c
        .clone()
        .addScaled(c.clone().cross(along).normalize(), m / R)
        .normalize();
    };
    // The walked line is clear of trees and of cover; the grass keeps close to it.
    expect(scene.isClear(alignedPoint(al, 0, mid), false)).toBe(true);
    expect(scene.isClear(acrossAt(mid, 0.5), false, 0, 'tall')).toBe(true);
    expect(scene.isClear(acrossAt(mid, 0.3), false, 0, 'grass')).toBe(true);
    // The carpet's tester heeds only the built works' clearings (Niklas, 2026-12-14:
    // the grass carpet grew over a ford) — a path's is one, so it keeps off too.
    expect(scene.isClear(alignedPoint(al, 0, mid), true)).toBe(true);
    expect(scene.isClear(acrossAt(mid, 0.5), true, 0, 'grass')).toBe(true);
    // Tall cover stands again beyond the clearing (half 0.75 + 0.35 clear).
    expect(scene.isClear(acrossAt(mid, 1.5), false, 0, 'tall')).toBe(false);
    expect(scene.isClear(acrossAt(mid, 3), false)).toBe(false);
    // The thin band (to 2.2 m): some trees go, some stand, and the same direction
    // always agrees with itself, whatever rebuilds the tiles.
    let thinned = 0;
    let kept = 0;
    for (let i = o + 2; i < e - 2; i += 3) {
      const d = acrossAt(i, 1.8);
      const first = scene.thinnedTree(d);
      expect(scene.thinnedTree(d)).toBe(first);
      if (first) thinned++;
      else kept++;
      // Outside the band, no tree goes.
      expect(scene.thinnedTree(acrossAt(i, 3))).toBe(false);
    }
    expect(thinned).toBeGreaterThan(0);
    expect(kept).toBeGreaterThan(0);
  });

  it('draws the footbridge as the kit’s rope bridge and lays the ford on the water', () => {
    // A stream wider than the ford width: the footbridge, and no ford under it.
    const wide = packAlignments([pathLink(markPlan('footpath', true), R)], R, { ms: 0, tiles: 0 });
    const bridges = bridgeRecords(wide);
    expect(bridges).toHaveLength(1);
    expect(bridges[0]!.foot).toBe(true);
    expect(bridges[0]!.line.style).toBe('rope');
    expect(bridges[0]!.span).toBe(60);
    expect(fordRecords(wide)).toEqual([]);
    // A stream a footpath wades: the ford, its stones breaking the water.
    const narrow = packAlignments([pathLink(markPlan('footpath', false), R)], R, {
      ms: 0,
      tiles: 0,
    });
    const fords = fordRecords(narrow);
    expect(fords).toHaveLength(1);
    const f = fords[0]!;
    expect(f.span).toBe(8);
    expect(f.line.style).toBe('ford');
    // The chord's grounds are the walked line's own round the crossing — the
    // fixture's 200 + 30 sin(i/8) at i = 50, interpolated along it — not
    // far-flung samples from eight stored points out on the link.
    const walked = 200 + 30 * Math.sin(50 / 8);
    for (const g of f.line.ground) expect(Math.abs(g - walked)).toBeLessThan(2.5);
    // The stones ride the water (200) plus their rise across the channel, and
    // the walked ground where that stands above the water — bank to bank.
    for (let i = 0; i < f.line.deck.length; i++)
      expect(f.line.deck[i]).toBeCloseTo(Math.max(200, f.line.ground[i]!) + FORD.rise, 6);
    // The chord spans the stream and a step beyond, crossing the record's point.
    expect(f.length).toBeGreaterThan(8);
    expect(f.length).toBeLessThan(8 + 2.4 + 2.1);
    const p = at(0, 30 + 3 * Math.sin(2));
    expect(f.center.distanceTo(p) * R).toBeLessThan(2);
    // A trail wades with nothing: no bridge, no stones (P-016).
    const trail = packAlignments([pathLink(markPlan('trail', true), R)], R, { ms: 0, tiles: 0 });
    expect(bridgeRecords(trail)).toEqual([]);
    expect(fordRecords(trail)).toEqual([]);
  });

  it('lays a ford’s stones on the walked line when the record’s water sits far above it', () => {
    // The record's surface 800 m over a ground that walks at about 200: the priced
    // water has lost the channel (D-583, the river's two-point profile). The stones
    // keep to the path's own ground — the chord's grounds are the walked line's, and
    // their deck rides at most a wade over its bank, breaking no water the world
    // does not draw.
    const al = packAlignments([pathLink(markPlan('footpath', false, 1000), R)], R, {
      ms: 0,
      tiles: 0,
    });
    const fords = fordRecords(al);
    expect(fords).toHaveLength(1);
    const f = fords[0]!;
    // The chord's grounds are the walked line's own round the crossing — the
    // fixture's 200 + 30 sin(i/8) at i = 50, interpolated along it — not
    // far-flung samples from eight stored points out on the link, so the stones
    // lie on the path the walker wades.
    const walked = 200 + 30 * Math.sin(50 / 8);
    for (const g of f.line.ground) expect(Math.abs(g - walked)).toBeLessThan(2.5);
    let bank = -Infinity;
    for (const g of f.line.ground) bank = Math.max(bank, g);
    for (const d of f.line.deck) expect(d).toBeCloseTo(bank + FORD.wade + FORD.rise, 3);
    // The sane ford above still breaks the record's water where the walked line
    // runs under it: the clamp only bites when the surface is more than a wade
    // over the chord's bank.
    const sane = packAlignments([pathLink(markPlan('footpath', false), R)], R, {
      ms: 0,
      tiles: 0,
    });
    const sf = fordRecords(sane)[0]!;
    for (let i = 0; i < sf.line.deck.length; i++)
      expect(sf.line.deck[i]).toBeCloseTo(Math.max(200, sf.line.ground[i]!) + FORD.rise, 6);
  });
});
