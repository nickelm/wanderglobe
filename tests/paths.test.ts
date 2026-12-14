/**
 * Footpaths and game trails (WP-2.6, D-066, D-581): the growth rules'
 * invariants on a generated world — footpaths between neighboring settlements,
 * out to the network and down to the mill streams; trails from the water up
 * toward the divides — and the acceptance rule that a path edits no terrain
 * (D-066): the record is topology only, and the alignment tier's paint order
 * holds a path below every corridor, so no formation of theirs can lift the
 * ground or enter a protected channel. The same seed builds the same paths.
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RIVER_TUNING } from '../src/world/rivers';
import { BRIDGE_MIN_DISCHARGE } from '../src/world/graph/movement';
import { CITY_MIN_POPULATION, hamletStart, PathClass, surfaceDistance } from '../src/world/graph/graph';
import { PATH_TUNING } from '../src/world/graph/paths';
import { CLASS_PRIORITY } from '../src/world/networks/alignments';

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
      const b: [number, number, number] = [
        p.points[o + 3]!,
        p.points[o + 4]!,
        p.points[o + 5]!,
      ];
      const d = surfaceDistance(a, b, R);
      // One landmass, both ends on it.
      expect(label[p.cells[2 * k]!]).toBeGreaterThanOrEqual(0);
      expect(label[p.cells[2 * k]!]).toBe(label[p.cells[2 * k + 1]!]);
      if (cls !== PathClass.Footpath) continue;
      // Every footpath starts at a settlement.
      const i = settleIdx.get(`${a[0]},${a[1]},${a[2]}`) ?? settleIdx.get(`${b[0]},${b[1]},${b[2]}`);
      expect(i, `footpath ${k} starts at a settlement`).toBeDefined();
      const both = settleIdx.has(`${a[0]},${a[1]},${a[2]}`) && settleIdx.has(`${b[0]},${b[1]},${b[2]}`);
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
          const c = settleIdx.has(`${a[0]},${a[1]},${a[2]}`) ? p.cells[2 * k + 1]! : p.cells[2 * k]!;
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
      const b: [number, number, number] = [
        p.points[o + 3]!,
        p.points[o + 4]!,
        p.points[o + 5]!,
      ];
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
