/**
 * Crossing sites on the coarse rivers: where they are, what
 * they score, and how they pull settlements and discount bridges.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { buildWorldGraphWithContext } from '../src/world/graph/builder';
import { CROSSING_TUNING, crossingScores } from '../src/world/graph/crossings';
import { BridgeKind, DETOUR_NONE, graphBuffers, RoadClass } from '../src/world/graph/graph';
import { BRIDGE_TUNING, bridgeKind } from '../src/world/graph/bridges';
import { RIVER_TUNING } from '../src/world/rivers';
import { BRIDGE_MIN_DISCHARGE, RiverGeometry } from '../src/world/graph/movement';
import { habitability } from '../src/world/graph/settlements';
import { boxWorld, graphFingerprint, RADIUS } from './helpers/syntheticWorld';

const RIVER_LON = -50;

/** A continent with a river flowing south along lon −50° in a gentle valley, bending once. */
function valleyWorld(seed: number) {
  const input = boxWorld(
    96,
    [{ lat: [-20, 20], lon: [-80, 20] }],
    (_lat, lon) => (RADIUS / 6_371_000) * (300 + 120 * Math.abs(lon - RIVER_LON)),
  );
  const g = input.grid;
  const receiver = new Int32Array(g.cellCount).fill(-1);
  const discharge = new Float32Array(g.cellCount);
  const river: number[] = [];
  let c = g.cellOfDirection(latLonToDirection(18 * DEG, RIVER_LON * DEG));
  const target = latLonToDirection(-40 * DEG, RIVER_LON * DEG);
  const seen = new Set<number>();
  for (let guard = 0; guard < 1000 && input.height[c]! > 0; guard++) {
    river.push(c);
    seen.add(c);
    discharge[c] = 4 * BRIDGE_MIN_DISCHARGE;
    let next = -1;
    let best = -Infinity;
    for (let k = 0; k < 8; k++) {
      const nb = g.neighbors8[c * 8 + k]!;
      if (nb < 0 || seen.has(nb)) continue;
      const p = g.center(nb);
      const lon = Math.atan2(p.x, p.z) / DEG;
      const score = p.dot(target) - Math.abs(lon - RIVER_LON) * 0.01;
      if (score > best) {
        best = score;
        next = nb;
      }
    }
    receiver[c] = next;
    c = next;
  }
  input.discharge = discharge;
  input.receiver = receiver;
  input.seed = seed;
  return { build: buildWorldGraphWithContext(input), river };
}

describe('crossing sites', () => {
  const { build, river } = valleyWorld(1983);
  const { graph, ctx } = build;
  const onRiver = new Set(river);
  const index = new Map(river.map((c, i) => [c, i]));

  it('lie on the river, one per reach, with scores above the threshold', () => {
    const cr = graph.crossings;
    expect(cr.cells.length).toBeGreaterThan(3);
    const at = [...cr.cells].map((c) => index.get(c)!).sort((a, b) => a - b);
    for (const [i, c] of [...cr.cells].entries()) {
      expect(onRiver.has(c)).toBe(true);
      expect(cr.score[i]).toBeGreaterThanOrEqual(CROSSING_TUNING.minScore);
      expect(cr.score[i]).toBeLessThanOrEqual(1);
      expect(cr.riverWidth[i]).toBeGreaterThan(0);
    }
    for (let i = 1; i < at.length; i++)
      expect(at[i]! - at[i - 1]!).toBeGreaterThan(CROSSING_TUNING.spacing);
  });

  it('score nothing off the river, at the mouth or on flat, soft banks', () => {
    const rivers = new RiverGeometry(ctx);
    const scores = crossingScores(ctx, rivers);
    for (let c = 0; c < ctx.grid.cellCount; c++) if (!onRiver.has(c)) expect(scores[c]).toBe(0);
    expect(scores[river[river.length - 1]!]).toBe(0);
    // The same river on a flat plain: soft banks everywhere, no crossing scores.
    const flatCtx = { ...ctx, slope: new Float32Array(ctx.grid.cellCount) };
    const flat = crossingScores(flatCtx, new RiverGeometry(flatCtx));
    expect(Math.max(...flat)).toBe(0);
  });

  it('pull settlements toward the crossings', () => {
    const ports = new Set<number>();
    const pulled = habitability(ctx, ports);
    const plain = habitability({ ...ctx, crossingNear: undefined }, ports);
    for (const c of graph.crossings.cells) expect(pulled[c]!).toBeGreaterThan(plain[c]!);
    let differs = 0;
    for (let c = 0; c < ctx.grid.cellCount; c++) if (pulled[c] !== plain[c]) differs++;
    // Only the sites and their neighbors change.
    expect(differs).toBeLessThanOrEqual(graph.crossings.cells.length * 9);
  });

  it('travel with the graph and are deterministic', () => {
    const buffers = graphBuffers(graph);
    expect(buffers).toContain(graph.crossings.cells.buffer);
    expect(buffers).toContain(graph.crossings.score.buffer);
    expect(graphFingerprint(valleyWorld(1983).build.graph)).toBe(graphFingerprint(graph));
    expect([...valleyWorld(1983).build.graph.crossings.cells]).toEqual([...graph.crossings.cells]);
  });
});

describe('bridges', () => {
  const { build } = valleyWorld(1983);
  const { graph } = build;

  it('each has a kind, a span over its river, traffic, a detour and a unique name', () => {
    const names = new Set<string>();
    let total = 0;
    const b = graph.bridges;
    for (let i = 0; i < b.cells.length; i++) {
      total++;
      expect(Object.values(BridgeKind)).toContain(b.kind[i]);
      expect(b.span[i]).toBeGreaterThanOrEqual(b.riverWidth[i]!);
      expect(b.traffic[i]).toBeGreaterThanOrEqual(0);
      expect(b.detour[i] === DETOUR_NONE || b.detour[i]! >= 0).toBe(true);
      expect(b.names[i]).toMatch(/ Bridge( [IVX]+| \d+)?$/);
      expect(names.has(b.names[i]!)).toBe(false);
      names.add(b.names[i]!);
    }
    expect(total).toBeGreaterThan(0);
    // A river with several bridges: some can be bypassed over another.
    expect([...graph.bridges.detour].some((d) => d > 0)).toBe(true);
  });

  it('builds timber for short spans, local roads and wooded or cold land, stone otherwise', () => {
    const t = BRIDGE_TUNING;
    expect(bridgeKind({ span: t.timberSpan, main: true })).toBe(BridgeKind.Timber);
    expect(bridgeKind({ span: t.timberSpan + 1, main: true })).toBe(BridgeKind.Stone);
    expect(bridgeKind({ span: 300, main: false })).toBe(BridgeKind.Timber);
    expect(bridgeKind({ span: 300, main: true, forest: t.timberForest })).toBe(BridgeKind.Timber);
    expect(bridgeKind({ span: 300, main: true, forest: 0.2 })).toBe(BridgeKind.Stone);
    expect(bridgeKind({ span: 300, main: true, cold: true })).toBe(BridgeKind.Timber);
    // Rope: a local road with its deck high over a gorge of short span; never a main road.
    const deep = { span: t.ropeSpan, height: t.ropeHeight };
    expect(bridgeKind({ ...deep, main: false })).toBe(BridgeKind.Rope);
    expect(bridgeKind({ ...deep, main: true })).toBe(BridgeKind.Stone);
    expect(bridgeKind({ ...deep, height: t.ropeHeight - 1, main: false })).toBe(BridgeKind.Timber);
    expect(bridgeKind({ ...deep, span: t.ropeSpan + 1, main: false })).toBe(BridgeKind.Timber);
    // On the world: stone only on main roads over spans longer than the timber limit.
    const b = graph.bridges;
    for (let i = 0; i < b.cells.length; i++) {
      if (b.roadClass[i] !== RoadClass.Main || b.span[i]! <= t.timberSpan)
        expect(b.kind[i]).toBe(BridgeKind.Timber);
      if (b.kind[i] === BridgeKind.Stone) expect(b.roadClass[i]).toBe(RoadClass.Main);
      // The coarse pass never knows a deck's height: rope comes only from the alignment.
      expect(b.kind[i]).not.toBe(BridgeKind.Rope);
    }
  });

  it('cross every river that needs one, down to the rivers the world draws', () => {
    expect(BRIDGE_MIN_DISCHARGE).toBe(RIVER_TUNING.minDischarge);
  });
});
