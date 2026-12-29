/**
 * The CDLOD cut (P-017 package 4, WP-2.13b): the leaves of the terrain's quadtree, kept from
 * frame to frame, each with a morph toward its parent's surface, so that the shared grid of
 * WP-2.13c can draw every leaf with one mesh, without skirts, with no crack, no T-junction and
 * no pop. Pure TypeScript, float64.
 *
 * **The surface a leaf draws.** A leaf at level L draws its grid with each vertex at
 * mix(parent, own, μ): `own` its own surface, `parent` the surface of level L − 1 under it
 * (at an even vertex the parent's height there, at an odd vertex inside the grid the midpoint
 * of the parent's edge or diagonal it splits, at an odd vertex on the leaf's boundary the
 * parent's vertex at one end of it: the end whose index along the edge is a multiple of four,
 * `snapEnd`, the same end from both sides of a face seam). At μ = 0 the leaf's triangles lie
 * in its parent's: its odd boundary vertices sit on the parent's vertices, so a leaf at μ = 0
 * meets a coarser neighbor's edge vertex for vertex, not at a T-junction.
 *
 * **Which μ.** Every leaf has a morph m (0..1). Its interior vertices take m; each edge and
 * each corner takes a value both sides agree on (`CutLeaf.edges`, `corners`):
 * - an edge shared with a leaf of the same level: the smaller of the two morphs;
 * - an edge facing a coarser leaf: 0 (the leaf lies on its parent's surface there, which is
 *   the coarser leaf's own surface);
 * - an edge facing finer leaves: 1 (its own surface, which the finer leaves' edges lie on);
 * - a corner: 1 if a finer leaf touches it, else 0 if a coarser one does, else the least
 *   morph of the leaves of its level around it.
 *
 * **The rules that keep it closed and continuous.** The leaves around any point span at most
 * two levels: a leaf's eight neighbors lie within one level of it (a restricted quadtree). A leaf
 * splits only when its morph is 1, its children are ready, every leaf of its level among its
 * eight neighbors has a morph of 1, and none of them is coarser (a coarser neighbor is asked to
 * split first); its children start at morph 0, where they show exactly its surface. Four leaves
 * merge into their parent only when all four have a morph of 0, the parent is ready, and no
 * finer leaf touches any of them; the parent starts at morph 1. A leaf's morph follows its
 * parent's screen-space error (0 at the threshold, 1 at `morphRange` times it), raised to 1
 * while it wants to split, while a neighbor of its level wants to, and while a finer leaf
 * touches it; it moves toward that target at `rate` per second, in view or not (an edge in view
 * may take its morph from a leaf out of view), and in a still view (no time passing) at once. So
 * no split, merge or change of a neighbor moves a point of the surface: everything on screen
 * moves by at most `rate` × dt of the morph per frame.
 *
 * The node error is the selection's (`reliefError`, WP-2.13a). Nothing here needs it to halve
 * from level to level: a leaf that wants to split raises its own target to 1 and waits for it.
 */
import { childTiles, neighborTile, parentTile, tileKey } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import type { CubeFace } from '../../../core/coords';
import { lodViewTests, reliefError, TILE_SEGMENTS } from './quadtree';
import type { HeightRange, LodOptions, LodView, NodeError } from './quadtree';

/** Morph units per second a node in view moves toward its target. */
export const MORPH_RATE = 3;
/** How much an out-of-view node's screen-space error counts: one level coarser behind the camera. */
export const OFFSCREEN_SSE = 0.5;

/** Edges: 0 bottom (j = 0), 1 top (j = last), 2 left (i = 0), 3 right (i = last). */
export const EDGE_STEPS: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];
/** Corners: 0 (i0, j0), 1 (i1, j0), 2 (i0, j1), 3 (i1, j1), with their diagonal step and edges. */
export const CORNERS: readonly {
  step: readonly [number, number];
  edges: readonly [number, number];
}[] = [
  { step: [-1, -1], edges: [0, 2] },
  { step: [1, -1], edges: [0, 3] },
  { step: [-1, 1], edges: [1, 2] },
  { step: [1, 1], edges: [1, 3] },
];

type Four<T> = [T, T, T, T];

/** A drawn leaf and the morphs its vertices take. */
export interface CutLeaf {
  tile: TileKey;
  /** The interior's morph. */
  morph: number;
  /** Each edge's morph (EDGE_STEPS order). */
  edges: Four<number>;
  /** Each corner's morph (CORNERS order). */
  corners: Four<number>;
  /** Whether each edge faces a coarser leaf. */
  coarser: Four<boolean>;
}

export interface CutResult {
  /** Leaves in view, with their morphs now. */
  draw: CutLeaf[];
  /**
   * The same leaves with the morphs they had in the previous frame (0 for a leaf split this
   * frame, 1 for one merged): the drawn surface without this frame's step of the morph.
   */
  drawPrevious: CutLeaf[];
  /** Tiles to make ready, with priorities (screen-space error, higher first). */
  wanted: { tile: TileKey; priority: number }[];
  /** Ready children of leaves that want to split: they wait for siblings or for a neighbor. */
  held: TileKey[];
  /** The leaves that want to split and could not yet: for a child, a neighbor or a morph. */
  waiting: TileKey[];
  /** Every node of the cut, leaves and split nodes, whose meshes must stay. */
  keep: TileKey[];
  /** Nodes visited. */
  visited: number;
  /** Leaves in view whose morph has not reached its target, or that wait to split or merge. */
  settling: number;
  /** Splits and merges this frame. */
  splits: number;
  merges: number;
}

interface Node {
  tile: TileKey;
  id: number;
  split: boolean;
  morph: number;
  /** The morph drawn last frame. */
  prev: number;
  target: number;
  /** Screen-space error, as the selection counts it (out of view: OFFSCREEN_SSE of it). */
  sse: number;
  relief: number;
  visible: boolean;
  /** Wholly beyond the horizon and its margin. */
  beyond: boolean;
  /** Asked to split by a finer neighbor (balance). */
  forced: boolean;
}

/** A numeric key, unique for levels up to 20. */
export function nodeId(t: TileKey): number {
  return (t.level * 6 + t.face) * 2 ** 40 + t.y * 2 ** 20 + t.x;
}

type Status = 'same' | 'finer' | 'coarser';

/** The CDLOD cut. One per terrain; `reset` when its meshes are dropped. */
export class LodCut {
  private readonly nodes = new Map<number, Node>();
  /** Morph units per second; Infinity moves at once. */
  rate = MORPH_RATE;
  /** Leaves whose morph moved in the last step. */
  private moved = 0;

  constructor() {
    this.reset();
  }

  /** Back to the six faces, each a leaf at morph 1. */
  reset(): void {
    this.nodes.clear();
    for (let f = 0; f < 6; f++) this.add(tileKey(f as CubeFace, 0, 0, 0), 1);
  }

  /** Every leaf, in view or not, with its morphs now or as they were (tests and tools). */
  leaves(previous = false): CutLeaf[] {
    return [...this.nodes.values()].filter((n) => !n.split).map((n) => this.leafOf(n, previous));
  }

  /** Whether a tile is a node of the cut, and whether it is split (tests and tools). */
  node(t: TileKey): { split: boolean; morph: number } | null {
    const n = this.nodes.get(nodeId(t));
    return n ? { split: n.split, morph: n.morph } : null;
  }

  private add(tile: TileKey, morph: number): Node {
    const n: Node = {
      tile,
      id: nodeId(tile),
      split: false,
      morph,
      prev: morph,
      target: morph,
      sse: 0,
      relief: 0,
      visible: false,
      beyond: false,
      forced: false,
    };
    this.nodes.set(n.id, n);
    return n;
  }

  /** The same-level tile across a step, and how the cut stands there. */
  private status(t: TileKey, dx: number, dy: number): { status: Status; node: Node | null } {
    const m = neighborTile(t, dx, dy);
    const n = this.nodes.get(nodeId(m));
    if (!n) {
      // A coarser leaf covers it: its parent (or above, where the balance is still restoring).
      for (let p = parentTile(m); p; p = parentTile(p)) {
        const a = this.nodes.get(nodeId(p));
        if (a) return { status: 'coarser', node: a };
      }
      return { status: 'coarser', node: null };
    }
    return { status: n.split ? 'finer' : 'same', node: n };
  }

  /** The eight neighbors' standing: edges first (EDGE_STEPS), then the diagonals (CORNERS). */
  private around(t: TileKey) {
    const out: { status: Status; node: Node | null }[] = [];
    for (const [dx, dy] of EDGE_STEPS) out.push(this.status(t, dx, dy));
    for (const c of CORNERS) out.push(this.status(t, c.step[0], c.step[1]));
    return out;
  }

  /**
   * Advances the cut one frame: errors, targets, morphs, then splits and merges, and the leaves
   * to draw. `dt` is the time since the last frame (s); 0 or less is a still view, in which every
   * morph reaches its target at once.
   */
  update(
    view: LodView,
    opts: LodOptions,
    ready: (t: TileKey) => boolean,
    dt: number,
    heightRange: HeightRange = () => null,
    nodeError: NodeError = () => null,
  ): CutResult {
    // A still view goes as far as what is ready allows in one call: morphs move at once, so
    // each round's splits and merges are invisible, and a jump of the camera lands on its cut.
    let r = this.step(view, opts, ready, dt, heightRange, nodeError);
    if (dt > 0) return r;
    let splits = r.splits;
    let merges = r.merges;
    for (
      let round = 0;
      round < 4 * opts.maxLevel + 4 && r.splits + r.merges + this.moved > 0;
      round++
    ) {
      r = this.step(view, opts, ready, dt, heightRange, nodeError);
      splits += r.splits;
      merges += r.merges;
    }
    return { ...r, splits, merges };
  }

  private step(
    view: LodView,
    opts: LodOptions,
    ready: (t: TileKey) => boolean,
    dt: number,
    heightRange: HeightRange,
    nodeError: NodeError,
  ): CutResult {
    const tests = lodViewTests(view, opts, heightRange);
    const tau = opts.sseThreshold;
    const out: CutResult = {
      draw: [],
      drawPrevious: [],
      wanted: [],
      held: [],
      waiting: [],
      keep: [],
      visited: 0,
      settling: 0,
      splits: 0,
      merges: 0,
    };

    // 1. Errors, visibility and morph targets, top down (a parent before its children).
    const leaves: Node[] = [];
    const parentsOfLeaves: Node[] = [];
    const visit = (n: Node, parentSse: number, parentRelief: number) => {
      out.visited++;
      const b = tests.bounds(n.tile);
      n.relief = reliefError(n.tile.level, nodeError(n.tile), parentRelief, view, opts);
      n.beyond = tests.beyondHorizon(b, tests.marginAngle);
      n.visible = !n.beyond && tests.visible(b);
      const sse = tests.sse(n.tile, b, n.relief);
      n.sse = n.beyond ? 0 : n.visible ? sse : sse * OFFSCREEN_SSE;
      n.forced = false;
      n.target =
        n.tile.level === 0
          ? 1
          : clamp01((parentSse / tau - 1) / Math.max(1e-6, opts.morphRange - 1));
      out.keep.push(n.tile);
      if (!n.split) {
        leaves.push(n);
        return;
      }
      let leafKids = 0;
      for (const c of childTiles(n.tile)) {
        const k = this.nodes.get(nodeId(c));
        if (!k) continue;
        if (!k.split) leafKids++;
        visit(k, n.sse, n.relief);
      }
      if (leafKids === 4) parentsOfLeaves.push(n);
    };
    for (let f = 0; f < 6; f++) {
      const root = this.nodes.get(nodeId(tileKey(f as CubeFace, 0, 0, 0)))!;
      visit(root, Infinity, Infinity);
    }

    // 2. What each leaf wants, and the targets that follow from it.
    const wantsSplit = (n: Node) => (n.sse > tau || n.forced) && n.tile.level < opts.maxLevel;
    const neighbors = new Map<number, ReturnType<LodCut['around']>>();
    const aroundOf = (n: Node) => {
      let a = neighbors.get(n.id);
      if (!a) {
        a = this.around(n.tile);
        neighbors.set(n.id, a);
      }
      return a;
    };
    // A leaf that would split past a coarser neighbor asks it to split first (to the root of
    // the imbalance: the asked leaf may itself have a coarser neighbor).
    for (let pass = 0; pass < opts.maxLevel; pass++) {
      let asked = 0;
      for (const n of leaves) {
        if (!wantsSplit(n)) continue;
        for (const a of aroundOf(n)) {
          if (a.status === 'coarser' && a.node && !a.node.split && !a.node.forced) {
            a.node.forced = true;
            asked++;
          }
        }
      }
      if (asked === 0) break;
    }
    for (const n of leaves) {
      const a = aroundOf(n);
      const touchesFiner = a.some((x) => x.status === 'finer');
      if (wantsSplit(n) || touchesFiner) n.target = 1;
      if (wantsSplit(n))
        for (const x of a) if (x.status === 'same' && x.node && !x.node.split) x.node.target = 1;
    }

    // 3. Morphs: toward the target at the rate, at once in a still view. Out of view too: a leaf
    // in view shares its edges with leaves out of it, and an edge takes the lesser morph (the
    // summit's turn popped where leaves out of view moved at once).
    const step = dt > 0 ? this.rate * dt : Infinity;
    this.moved = 0;
    for (const n of leaves) {
      n.prev = n.morph;
      n.morph =
        n.morph < n.target
          ? Math.min(n.target, n.morph + step)
          : Math.max(n.target, n.morph - step);
      if (n.morph !== n.prev) this.moved++;
    }

    // 4. Splits: a leaf at morph 1 whose neighbors of its level are at 1 and none is coarser.
    for (const n of leaves) {
      if (n.split || !wantsSplit(n)) continue;
      const kids = childTiles(n.tile);
      const missing = kids.filter((c) => !ready(c));
      if (missing.length < 4) for (const c of kids) if (!missing.includes(c)) out.held.push(c);
      if (missing.length > 0) {
        for (const c of missing) out.wanted.push({ tile: c, priority: Math.max(n.sse, tau) });
        out.waiting.push(n.tile);
        if (n.visible) out.settling++;
        continue;
      }
      // Complete since the last frame too: a split never shares a frame with the morph's step,
      // so what moved and what split stay apart (the benchmark's pops of the selection).
      const complete = (x: Node) => x.morph === 1 && x.prev === 1;
      const a = this.around(n.tile);
      const blocked =
        !complete(n) ||
        a.some((x) => x.status === 'coarser' || (x.status === 'same' && !complete(x.node!)));
      if (blocked) {
        out.waiting.push(n.tile);
        if (n.visible) out.settling++;
        continue;
      }
      n.split = true;
      out.splits++;
      for (const c of kids) {
        const k = this.add(c, 0);
        k.visible = n.visible;
        k.prev = 0;
      }
    }

    // 5. Merges, finest first: four leaves at morph 0 that no finer leaf touches.
    parentsOfLeaves.sort((a, b) => b.tile.level - a.tile.level);
    for (const p of parentsOfLeaves) {
      if (!p.split || p.sse > tau) continue;
      const kids = childTiles(p.tile).map((c) => this.nodes.get(nodeId(c))!);
      if (kids.some((k) => !k || k.split)) continue;
      if (!ready(p.tile)) {
        out.wanted.push({ tile: p.tile, priority: tau });
        if (p.visible) out.settling++;
        continue;
      }
      const touched = kids.some((k) => this.around(k.tile).some((x) => x.status === 'finer'));
      if (touched || kids.some((k) => k.morph > 0 || k.prev > 0)) {
        if (p.visible && !touched) out.settling++;
        continue;
      }
      for (const k of kids) this.nodes.delete(k.id);
      p.split = false;
      p.morph = p.prev = p.target = 1;
      out.merges++;
    }

    // 6. The leaves to draw, now and as they were.
    for (const n of this.nodes.values()) {
      if (n.split || !n.visible) continue;
      if (n.morph !== n.target) out.settling++;
      const a = this.around(n.tile);
      out.draw.push(this.leafOf(n, false, a));
      out.drawPrevious.push(this.leafOf(n, true, a));
    }
    return out;
  }

  /** A leaf with its edge and corner morphs, from the morphs now or as they were. */
  private leafOf(n: Node, previous: boolean, a = this.around(n.tile)): CutLeaf {
    const m = (x: Node) => (previous ? x.prev : x.morph);
    const own = m(n);
    const edges: Four<number> = [0, 0, 0, 0];
    const coarser: Four<boolean> = [false, false, false, false];
    for (let e = 0; e < 4; e++) {
      const x = a[e]!;
      coarser[e] = x.status === 'coarser';
      edges[e] = x.status === 'finer' ? 1 : x.status === 'coarser' ? 0 : Math.min(own, m(x.node!));
    }
    const corners: Four<number> = [0, 0, 0, 0];
    CORNERS.forEach((c, k) => {
      const touching = [a[c.edges[0]]!, a[c.edges[1]]!, a[4 + k]!];
      if (touching.some((x) => x.status === 'finer')) corners[k] = 1;
      else if (touching.some((x) => x.status === 'coarser')) corners[k] = 0;
      else corners[k] = Math.min(own, ...touching.map((x) => m(x.node!)));
    });
    return { tile: n.tile, morph: own, edges, corners, coarser };
  }
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

const S = TILE_SEGMENTS;

/** The morph μ that vertex (i, j) (0..TILE_SEGMENTS each) of a drawn leaf takes. */
export function vertexMorph(leaf: CutLeaf, i: number, j: number): number {
  const ei = i === 0 || i === S;
  const ej = j === 0 || j === S;
  if (ei && ej) return leaf.corners[(i === S ? 1 : 0) + (j === S ? 2 : 0)]!;
  if (j === 0) return leaf.edges[0];
  if (j === S) return leaf.edges[1];
  if (i === 0) return leaf.edges[2];
  if (i === S) return leaf.edges[3];
  return leaf.morph;
}

/**
 * The two grid vertices of tile `t` (even ones: the parent's) whose surface the morph target
 * of vertex (i, j) is the midpoint of: the vertex itself when even; the ends of the parent's
 * edge or diagonal it splits inside the grid; on the boundary, twice the end of its edge whose
 * index along the edge is a multiple of four (the same end from either side of a face seam).
 */
export function morphSources(
  t: TileKey,
  i: number,
  j: number,
): readonly [readonly [number, number], readonly [number, number]] {
  const oi = (i & 1) === 1;
  const oj = (j & 1) === 1;
  if (!oi && !oj)
    return [
      [i, j],
      [i, j],
    ];
  if (oi && (j === 0 || j === S)) {
    const end = (t.x * S + i - 1) % 4 === 0 ? i - 1 : i + 1;
    return [
      [end, j],
      [end, j],
    ];
  }
  if (oj && (i === 0 || i === S)) {
    const end = (t.y * S + j - 1) % 4 === 0 ? j - 1 : j + 1;
    return [
      [i, end],
      [i, end],
    ];
  }
  if (oi && !oj)
    return [
      [i - 1, j],
      [i + 1, j],
    ];
  if (!oi && oj)
    return [
      [i, j - 1],
      [i, j + 1],
    ];
  return [
    [i - 1, j - 1],
    [i + 1, j + 1],
  ];
}

/**
 * The benchmark's T-junction check (WP-2.13d): how many of `drawn`'s edges and corners break
 * the cut's rules against all its leaves (`all`). An edge breaks them where its neighbors are
 * two levels apart, where two leaves of one level give their shared edge different morphs,
 * where a leaf facing a coarser one is not flagged and flat (0) on that edge, or the coarser
 * one not at its own surface (1) there, and where a leaf facing finer ones is not at 1; a corner
 * where its morph is not the one its touching leaves imply. Zero means no vertex of a drawn edge
 * lies anywhere but on the vertices of the leaves around it.
 */
export function cutJunctionErrors(all: readonly CutLeaf[], drawn: readonly CutLeaf[]): number {
  const byId = new Map(all.map((l) => [nodeId(l.tile), l]));
  const facing = (from: TileKey, to: TileKey) =>
    EDGE_STEPS.findIndex(([dx, dy]) => nodeId(neighborTile(from, dx, dy)) === nodeId(to));
  const standing = (t: TileKey, dx: number, dy: number) => {
    const m = neighborTile(t, dx, dy);
    const same = byId.get(nodeId(m));
    if (same) return { status: 'same' as const, leaf: same, key: m };
    const p = parentTile(m);
    const coarse = p ? byId.get(nodeId(p)) : undefined;
    if (coarse) return { status: 'coarser' as const, leaf: coarse, key: m };
    for (let a = p ? parentTile(p) : null; a; a = parentTile(a))
      if (byId.has(nodeId(a))) return { status: 'unbalanced' as const, leaf: null, key: m };
    return { status: 'finer' as const, leaf: null, key: m };
  };
  let errors = 0;
  for (const leaf of drawn) {
    const t = leaf.tile;
    EDGE_STEPS.forEach(([dx, dy], e) => {
      const s = standing(t, dx, dy);
      const mine = leaf.edges[e];
      if (s.status === 'unbalanced') errors++;
      else if (s.status === 'finer') {
        if (mine !== 1 || leaf.coarser[e]) errors++;
      } else if (s.status === 'coarser') {
        const back = facing(s.leaf.tile, parentTile(t)!);
        if (!leaf.coarser[e] || mine !== 0 || back < 0 || s.leaf.edges[back] !== 1) errors++;
      } else {
        const back = facing(s.leaf.tile, t);
        if (leaf.coarser[e] || back < 0 || s.leaf.edges[back] !== mine) errors++;
      }
    });
    CORNERS.forEach((c, k) => {
      const touching = [
        standing(t, ...EDGE_STEPS[c.edges[0]]!),
        standing(t, ...EDGE_STEPS[c.edges[1]]!),
        standing(t, c.step[0], c.step[1]),
      ];
      if (touching.some((x) => x.status === 'unbalanced')) return void errors++;
      const want = touching.some((x) => x.status === 'finer')
        ? 1
        : touching.some((x) => x.status === 'coarser')
          ? 0
          : Math.min(leaf.morph, ...touching.map((x) => x.leaf!.morph));
      if (leaf.corners[k] !== want) errors++;
    });
  }
  return errors;
}
