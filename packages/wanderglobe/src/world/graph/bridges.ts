/**
 * What each bridge is: its kind and span from the river, the land
 * and what it carries; the traffic over it; and the detour if it is closed.
 * Bridges are found where roads cross rivers that need one
 * (`findBridges` in roads.ts); every one is a planning fact. No random
 * numbers.
 *
 * - **Kind** (`bridgeKind`). Rope where a local road crosses a gorge with its
 *   deck at least `ropeHeight` over the ground or water and a span of at most
 *   `ropeSpan` (known only where the road is aligned: the coarse pass never
 *   chooses it). Otherwise timber for spans of at most `timberSpan`, on local
 *   roads, and where the land at the crossing is wooded (forest density of at
 *   least `timberForest`) or cold (tundra, taiga, alpine meadow, ice); stone
 *   arches otherwise, `archCount` of them (D-100, D-102).
 * - **Span.** The river's width plus abutments.
 * - **Detour.** The shortest way round on the same network with the bridge's
 *   cell removed, between its neighbors on opposite banks, less the way across,
 *   searched out to `detourReach`.
 */
import { MinHeap } from '../../core/heap';
import { Biome } from '../biomes';
import { BridgeKind, DETOUR_NONE, RoadClass } from './graph';
import type { BridgeList, RoadNetwork } from './graph';
import type { GraphContext } from './input';
import type { RiverGeometry } from './movement';

export const BRIDGE_TUNING = {
  /** Spans (m) up to this are timber whatever the road and the land. */
  timberSpan: 25,
  /** Forest density (0..1) at the crossing from which the land counts as wooded. */
  timberForest: 0.5,
  /** A local road's bridge whose deck stands this high (m) over a span of at most `ropeSpan` m is a rope bridge. */
  ropeHeight: 20,
  ropeSpan: 150,
  /** Span (m) of one stone arch: a stone bridge has span / `archSpan` arches, rounded, at least one. */
  archSpan: 25,
  /** Abutments: span = river width × `riverSpan` + `abutments` m. */
  riverSpan: 1.4,
  abutments: 20,
  /** Longest detour searched (m); beyond it there is none. */
  detourReach: 400e3,
};

/** Biomes cold enough that a bridge is built of timber. */
const COLD_BIOMES: ReadonlySet<number> = new Set([
  Biome.Tundra,
  Biome.Taiga,
  Biome.Alpine,
  Biome.IceSheet,
]);

/** Whether `biome` is cold land for the bridge-kind rule. */
export function coldBiome(biome: number): boolean {
  return COLD_BIOMES.has(biome);
}

/**
 * The kind of a bridge (see the module comment): rope for a local road high over a
 * gorge (`height`, the deck over the ground or water, where known); timber for a short
 * span, a local road, wooded or cold land; stone otherwise.
 */
export function bridgeKind(
  o: { span: number; main: boolean; forest?: number; cold?: boolean; height?: number },
  t: Pick<
    typeof BRIDGE_TUNING,
    'timberSpan' | 'timberForest' | 'ropeHeight' | 'ropeSpan'
  > = BRIDGE_TUNING,
): BridgeKind {
  if (!o.main && (o.height ?? 0) >= t.ropeHeight && o.span <= t.ropeSpan) return BridgeKind.Rope;
  if (o.span <= t.timberSpan || !o.main) return BridgeKind.Timber;
  if ((o.forest ?? 0) >= t.timberForest || o.cold) return BridgeKind.Timber;
  return BridgeKind.Stone;
}

/** The arches of a stone bridge of span `span` m. */
export function archCount(
  span: number,
  t: Pick<typeof BRIDGE_TUNING, 'archSpan'> = BRIDGE_TUNING,
): number {
  return Math.max(1, Math.round(span / t.archSpan));
}

/** The span (m) of a bridge over a river `width` m wide: the river and the abutments. */
export function bridgeSpan(
  width: number,
  t: Pick<typeof BRIDGE_TUNING, 'riverSpan' | 'abutments'> = BRIDGE_TUNING,
): number {
  return t.riverSpan * width + t.abutments;
}

/** Empty description arrays for a bridge list of `n` (filled by `describeBridges`). */
export function bridgeFields(
  n: number,
): Pick<BridgeList, 'kind' | 'span' | 'traffic' | 'detour' | 'names'> {
  return {
    kind: new Uint8Array(n),
    span: new Float32Array(n),
    traffic: new Float32Array(n),
    detour: new Float32Array(n),
    names: Array.from({ length: n }, () => ''),
  };
}

/** Fills kind, span, traffic and detour of every bridge of `b` on network `net`. */
export function describeBridges(
  ctx: GraphContext,
  rivers: RiverGeometry,
  b: BridgeList,
  net: RoadNetwork,
  t = BRIDGE_TUNING,
): void {
  const { grid } = ctx;
  const R = ctx.radius;
  // The network as cell adjacency, from its polylines.
  const adj = new Map<number, Set<number>>();
  const link = (x: number, y: number) => {
    let l = adj.get(x);
    if (!l) adj.set(x, (l = new Set()));
    l.add(y);
  };
  for (let k = 0; k < net.count; k++)
    for (let p = net.offsets[k]! + 1; p < net.offsets[k + 1]!; p++) {
      link(net.cells[p - 1]!, net.cells[p]!);
      link(net.cells[p]!, net.cells[p - 1]!);
    }
  const length = (x: number, y: number) => grid.angleBetween(x, y) * R;

  for (let i = 0; i < b.cells.length; i++) {
    const c = b.cells[i]!;
    // The land at the crossing: the cell and its banks, wooded or cold.
    let forest = ctx.forest[c]!;
    let cold = coldBiome(ctx.biome[c]!);
    let cells = 1;
    for (let k = 0; k < 8; k++) {
      const x = grid.neighbors8[c * 8 + k]!;
      if (x < 0 || rivers.side(c, x) === 0 || rivers.isBridged(x)) continue;
      forest += ctx.forest[x]!;
      cold ||= coldBiome(ctx.biome[x]!);
      cells++;
    }
    const span = bridgeSpan(b.riverWidth[i]!, t);
    const kind = bridgeKind(
      { span, main: b.roadClass[i]! === RoadClass.Main, forest: forest / cells, cold },
      t,
    );
    b.kind[i] = kind;
    b.span[i] = span;
    b.traffic[i] = b.road[i]! >= 0 ? net.traffic[b.road[i]!]! : 0;

    // Detour: remove the bridge's cell from the network, then the shortest path between
    // its network neighbors on opposite banks (a road along the valley keeps its other
    // river cells: only the crossing goes).
    const gone = new Set<number>([c]);
    const near = [...(adj.get(c) ?? [])].sort((p, q) => p - q);
    const left = near.filter((y) => rivers.side(c, y) > 0);
    const right = near.filter((y) => rivers.side(c, y) < 0);
    let from = -1;
    let to = -1;
    if (left.length > 0 && right.length > 0) {
      from = left[0]!;
      to = right[0]!;
    } else if (near.length >= 2) {
      // Along the river's line on both sides: the two neighbors farthest apart.
      let far = -1;
      for (let a = 0; a < near.length; a++)
        for (let q = a + 1; q < near.length; q++) {
          const dd = length(near[a]!, near[q]!);
          if (dd > far) {
            far = dd;
            from = near[a]!;
            to = near[q]!;
          }
        }
    }
    if (from < 0 || to < 0) {
      b.detour[i] = DETOUR_NONE;
      continue;
    }
    const across = length(from, c) + length(c, to);
    const dist = new Map<number, number>([[from, 0]]);
    const heap = new MinHeap();
    heap.push(0, from);
    let found = -1;
    while (heap.size > 0) {
      const x = heap.pop();
      const dx = dist.get(x)!;
      if (x === to) {
        found = dx;
        break;
      }
      if (dx > t.detourReach + across) break;
      for (const y of adj.get(x) ?? []) {
        if (gone.has(y)) continue;
        const nd = dx + length(x, y);
        if (nd < (dist.get(y) ?? Infinity)) {
          dist.set(y, nd);
          heap.push(nd, y);
        }
      }
    }
    b.detour[i] = found < 0 ? DETOUR_NONE : Math.max(0, found - across);
  }
}
