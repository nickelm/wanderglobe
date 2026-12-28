/**
 * The settlements' last places on the world graph (P-068, WP-2.202): `ashore.ts` finds, on the drawn
 * ground, which settlements move to dry land or to their water and which stand on piles, and this
 * puts it on the graph, in place, before anything is planned from it. It runs once, when a world is
 * generated, after the global pass and before the water plan, whose kernel keeps the ground round the
 * settlements; a stored world's graph has it (`open/openWorld.ts`).
 *
 * A settlement that moves keeps its name, people, kind, land and cell, and its number in every list.
 * What ends at it moves with it: the roads, tracks and paths, the port site it is and the shipping
 * routes from there. The roads, tracks and paths of a village on piles end on the shore its walkway
 * starts from. Its built-up polygon grows again round the new place.
 */
import * as exact from '../../core/exact';
import { directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import type { WorldSeed } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import type { GlobalWorld } from '../globalPipeline';
import type { TileSynthesizer } from '../gpu/tileSynth';
import { SETTLEMENT_PILES, settlementSlice } from '../graph/graph';
import type { Point, SettlementList, WorldGraph } from '../graph/graph';
import { regrowExtents } from '../graph/urban';
import { Coast } from '../water/coast';
import { waterFields } from '../water/fields';
import { deltaForm, MOUTH_TUNING } from '../water/mouths';
import { ASHORE, Ashore } from './ashore';
import type { AshoreMove, WaysTo } from './ashore';

/** The part of the graph the places are on. */
export type AshoreGraph = Pick<
  WorldGraph,
  'settlements' | 'roads' | 'tracks' | 'paths' | 'nodes' | 'lanes' | 'urban' | 'radius'
>;

/**
 * What finds the settlements' places on the drawn ground (`Ashore.find`). `landmass` is the coarse pass's label
 * per cell of its `cells` × `cells` grid a face, −1 at sea. `synth` draws the ground on which the
 * settlements `afloat` hold no shore.
 */
export function ashoreOf(
  radius: number,
  global: Pick<GlobalWorld, 'height' | 'n' | 'finish'>,
  seed: WorldSeed,
  land: { label: Int32Array; n: number },
  synth: (afloat?: ReadonlySet<number>) => Pick<TileSynthesizer, 'freeboardParts'>,
): Ashore {
  const coast = new Coast(global.height, global.n, radius, seed);
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const { n } = land;
  return new Ashore({
    radius,
    n: global.n,
    height: global.height,
    lakeDepth: global.finish.drainage.lakeDepth,
    rivers: global.finish.rivers,
    deltas: deltasOf(global, radius, coast),
    tidalRange: (d) => coast.tidalRange(d as Vec3d),
    landmass: (d) => {
      directionToCubeFace(d, uv);
      const i = Math.min(n - 1, Math.floor(uv.u * n));
      const j = Math.min(n - 1, Math.floor(uv.v * n));
      return land.label[(uv.face * n + j) * n + i]!;
    },
    parts: async (keys, afloat) =>
      (await synth(afloat).freeboardParts(keys, ASHORE.level, 0)).map((t) => ({
        key: t.key,
        over: t.height,
      })),
  });
}

/**
 * Where the rivers will build deltas (`shapeMouth`): the last land on each river to the sea with a
 * load its waves and tide leave there, and how far the land may reach from it (m); four numbers each.
 */
export function deltasOf(
  global: Pick<GlobalWorld, 'height' | 'n' | 'finish'>,
  radius: number,
  coast: Pick<Coast, 'waveHeight' | 'tidalRange'>,
): Float64Array {
  const { height, n } = global;
  const { rivers, drainage, biome, treeline, lithology, province } = global.finish;
  const { sediment } = waterFields({
    n,
    radius,
    height,
    drainage,
    biome,
    treeline,
    lithology,
    province,
  });
  const t = MOUTH_TUNING;
  const out: number[] = [];
  const d = new Vec3d();
  for (let k = 0; k < rivers.count; k++) {
    if (rivers.downstream[k]! >= 0) continue;
    let i = rivers.offsets[k + 1]! - 1;
    while (i >= rivers.offsets[k]! && height[rivers.cells[i]!]! <= 0) i--;
    if (i < rivers.offsets[k]!) continue;
    const load = sediment[rivers.cells[i]!]! / 1e6;
    d.set(rivers.points[3 * i]!, rivers.points[3 * i + 1]!, rivers.points[3 * i + 2]!).normalize();
    if (load < t.load || !deltaForm(load, coast.waveHeight(d), coast.tidalRange(d))) continue;
    const r = Math.min(t.radiusMax, t.radius[0] + t.radius[1] * Math.sqrt(load));
    out.push(d.x, d.y, d.z, r);
  }
  return Float64Array.from(out);
}

/** The moves of `first`, those that `then` moves on from there at their last places. */
export function movedOn(
  first: readonly AshoreMove[],
  then: readonly AshoreMove[],
  from: Pick<SettlementList, 'points'>,
  radius: number,
): AshoreMove[] {
  const next = new Map(then.map((m) => [m.settlement, m]));
  return first.map((m) => {
    const to = next.get(m.settlement)?.to;
    if (!to) return m;
    const [x, y, z] = from.points.subarray(3 * m.settlement, 3 * m.settlement + 3);
    return { ...m, to, distance: exact.hypot(to[0] - x!, to[1] - y!, to[2] - z!) * radius };
  });
}

/**
 * The last points before each settlement of the ways that end there: its roads', without one its
 * tracks', without either its paths'.
 */
export function waysTo(
  graph: Pick<AshoreGraph, 'settlements' | 'roads' | 'tracks' | 'paths'>,
): WaysTo {
  const ends = [graph.roads, graph.tracks, graph.paths].map(({ count, offsets, points }) => {
    const at = new Map<string, Point[]>();
    const point = (e: number): Point => [points[3 * e]!, points[3 * e + 1]!, points[3 * e + 2]!];
    for (let k = 0; k < count; k++) {
      const [first, last] = [offsets[k]!, offsets[k + 1]! - 1];
      if (last <= first) continue;
      for (const [end, before] of [
        [first, first + 1],
        [last, last - 1],
      ] as const) {
        const key = point(end).join();
        const list = at.get(key);
        if (list) list.push(point(before));
        else at.set(key, [point(before)]);
      }
    }
    return at;
  });
  const { points } = graph.settlements;
  return (i) => {
    const key = points.subarray(3 * i, 3 * i + 3).join();
    for (const at of ends) if (at.has(key)) return at.get(key)!;
    return [];
  };
}

/** Puts the moves on `graph`, in place. */
export function putAshore(graph: AshoreGraph, moves: readonly AshoreMove[], seed: WorldSeed): void {
  const s = graph.settlements;
  const to = new Map<string, Point>();
  /** Where its ways on land end, by the old place. */
  const ends = new Map<string, Point>();
  const moved = new Set<number>();
  for (const m of moves) {
    const i = m.settlement;
    if (m.kind === 'piles') s.flags[i] = s.flags[i]! | SETTLEMENT_PILES;
    const old = s.points.slice(3 * i, 3 * i + 3);
    if (m.foot) ends.set(old.join(), m.foot);
    if (old.every((v, k) => v === m.to[k])) continue;
    to.set(old.join(), m.to);
    moved.add(i);
  }
  /** Moves every point of a list that is a moved settlement's. */
  const carry = (points: Float64Array, to: ReadonlyMap<string, Point>): void => {
    for (let k = 0; k < points.length; k += 3) {
      const p = to.get(points.subarray(k, k + 3).join());
      if (p) points.set(p, k);
    }
  };
  for (const net of [graph.roads, graph.tracks, graph.paths])
    carry(net.points, new Map([...to, ...ends]));
  for (const node of graph.nodes) carry(node.ports.points, to);
  for (const lane of graph.lanes) carry(lane.points, to);
  for (const m of moves) s.points.set(m.to, 3 * m.settlement);
  if (moved.size === 0) return;
  // The hamlets have no polygon.
  const outlined = settlementSlice(s, graph.urban.area.length);
  regrowExtents(outlined, graph.roads, graph.radius, seed, moved, graph.urban);
}
