/**
 * The roads and tracks of the world's graph as one web to walk: how far it is by road from a place to
 * any other, and which way it goes. Distances are the graph's, between the middles of its cells; the
 * road as it is laid winds a little more.
 */
import type { WorldGraph } from '@nickelm/wanderglobe/contract';
import { MinHeap } from '@nickelm/wanderglobe/core';
import { Near, span } from './near';

/** How far (m) the end of a track may lie from what it joins: a village moved to its shore. */
const JOIN = 4_000;

export class Web {
  /** The nodes: the settlements first, by their index in the graph, then the bends of the roads. */
  readonly nodes: Near;
  readonly settlements: number;
  private readonly links: number[][] = [];

  constructor(
    graph: Pick<WorldGraph, 'settlements' | 'roads' | 'tracks'>,
    readonly radius: number,
  ) {
    const { settlements: s, roads, tracks } = graph;
    this.nodes = new Near(5_000, radius);
    this.settlements = s.population.length;
    const node = (x: number, y: number, z: number): number => {
      this.links.push([]);
      return this.nodes.add(x, y, z);
    };
    for (let i = 0; i < this.settlements; i++)
      node(s.points[3 * i]!, s.points[3 * i + 1]!, s.points[3 * i + 2]!);
    const bends = new Map<number, number>();
    for (let k = 0; k < roads.count; k++) {
      let last = -1;
      for (let p = roads.offsets[k]!; p < roads.offsets[k + 1]!; p++) {
        const cell = roads.cells[p]!;
        let at = bends.get(cell);
        if (at === undefined) {
          at = node(roads.points[3 * p]!, roads.points[3 * p + 1]!, roads.points[3 * p + 2]!);
          bends.set(cell, at);
        }
        if (last >= 0 && last !== at) this.link(last, at);
        last = at;
      }
    }
    for (let i = 0; i < this.settlements; i++) {
      const at = bends.get(s.cells[i]!);
      if (at !== undefined) this.link(i, at);
    }
    for (let k = 0; k < tracks.count; k++) {
      const p = 3 * tracks.offsets[k]!;
      const q = 3 * (tracks.offsets[k + 1]! - 1);
      const t = tracks.points;
      const a = this.nodes.nearest(t[p]!, t[p + 1]!, t[p + 2]!, JOIN).id;
      const b = this.nodes.nearest(t[q]!, t[q + 1]!, t[q + 2]!, JOIN).id;
      if (a >= 0 && b >= 0 && a !== b) this.link(a, b);
    }
  }

  private link(a: number, b: number): void {
    this.links[a]!.push(b);
    this.links[b]!.push(a);
  }

  /** Whether a road or a track leads away from a node. */
  joined(node: number): boolean {
    return this.links[node]!.length > 0;
  }

  between(a: number, b: number): number {
    const p = this.nodes.xyz;
    return (
      span(p[3 * a]!, p[3 * a + 1]!, p[3 * a + 2]!, p[3 * b]!, p[3 * b + 1]!, p[3 * b + 2]!) *
      this.radius
    );
  }

  /**
   * The distance by road (m) from a node to every other as far as `reach`, Infinity beyond, and the
   * node before each. `dear`: links whose ends are both in it count `by` times their length.
   */
  from(
    node: number,
    reach: number,
    dear?: ReadonlySet<number>,
    by = 3,
  ): { length: Float64Array; cost: Float64Array; before: Int32Array } {
    const n = this.nodes.count;
    const cost = new Float64Array(n).fill(Infinity);
    const length = new Float64Array(n).fill(Infinity);
    const before = new Int32Array(n).fill(-1);
    const heap = new MinHeap();
    cost[node] = length[node] = 0;
    heap.push(0, node);
    const done = new Uint8Array(n);
    while (heap.size > 0) {
      const a = heap.pop();
      if (done[a]) continue;
      done[a] = 1;
      for (const b of this.links[a]!) {
        const d = this.between(a, b);
        const c = cost[a]! + (dear?.has(a) && dear.has(b) ? by * d : d);
        if (c < cost[b]! && length[a]! + d <= reach) {
          cost[b] = c;
          length[b] = length[a]! + d;
          before[b] = a;
          heap.push(c, b);
        }
      }
    }
    return { length, cost, before };
  }
}

/** The nodes from the one a search began at to `end`. */
export function pathTo(before: Int32Array, end: number): number[] {
  const out = [end];
  for (let a = before[end]!; a >= 0; a = before[a]!) out.push(a);
  return out.reverse();
}
