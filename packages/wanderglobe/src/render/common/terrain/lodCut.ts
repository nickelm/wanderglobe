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
import {
  HORIZON_BEYOND,
  HORIZON_INSIDE,
  lodViewTests,
  reliefError,
  TILE_SEGMENTS,
} from './quadtree';
import type { HeightRange, LodOptions, LodView, NodeError, TileBounds } from './quadtree';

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
  /**
   * The children of a split node, in `childTiles`' order: the nodes the map has under their ids.
   * Set by the split and dropped by the merge; nothing else adds or removes a node but `reset`,
   * which makes all anew.
   */
  kids: Node[] | null;
  /**
   * The eight neighbors' standing, edges first (EDGE_STEPS), then the diagonals (CORNERS): the
   * node there, the leaf that covers it where the cut is coarser, and in `standing` two bits
   * each (SAME, FINER, COARSER). They hang on which nodes exist and which are split alone, so
   * they hold while `aroundAt` is the cut's `topology`, which every split and merge raises.
   */
  around: (Node | null)[] | null;
  standing: number;
  aroundAt: number;
  /** The leaf last handed out with the morphs of its frame, handed out again while it still holds. */
  leaf: CutLeaf | null;
  /**
   * The tile's bounds for the height range `lo`..`hi` on a planet of `radius`, which are all
   * they hang on: held while a step's range and radius are these, asked anew when one differs.
   */
  bounds: TileBounds | null;
  lo: number;
  hi: number;
  radius: number;
  /** The nodes added before and after this one that are still nodes: the order leaves are drawn in. */
  older: Node | null;
  newer: Node | null;
}

/** A numeric key, unique for levels up to 20. */
export function nodeId(t: TileKey): number {
  return (t.level * 6 + t.face) * 2 ** 40 + t.y * 2 ** 20 + t.x;
}

/** How the cut stands at a neighbor: a leaf of the same level, finer leaves, a coarser leaf. */
const SAME = 0;
const FINER = 1;
const COARSER = 2;
/** The bits of `Node.standing` that say a neighbor is finer, or coarser. */
const ANY_FINER = 0x5555;
const ANY_COARSER = 0xaaaa;
/** The eight steps of `Node.around`. */
const STEP_X: readonly number[] = [
  ...EDGE_STEPS.map((s) => s[0]),
  ...CORNERS.map((c) => c.step[0]),
];
const STEP_Y: readonly number[] = [
  ...EDGE_STEPS.map((s) => s[1]),
  ...CORNERS.map((c) => c.step[1]),
];
/** A corner's two edges (CORNERS order). */
const CORNER_EDGE_A: readonly number[] = CORNERS.map((c) => c.edges[0]);
const CORNER_EDGE_B: readonly number[] = CORNERS.map((c) => c.edges[1]);

/** Whether a leaf holds these morphs and flags, bit for bit. */
function sameLeaf(l: CutLeaf, own: number, e: Float64Array, coarser: number): boolean {
  const { edges, corners, coarser: c } = l;
  return (
    Object.is(l.morph, own) &&
    Object.is(edges[0], e[0]) &&
    Object.is(edges[1], e[1]) &&
    Object.is(edges[2], e[2]) &&
    Object.is(edges[3], e[3]) &&
    Object.is(corners[0], e[4]) &&
    Object.is(corners[1], e[5]) &&
    Object.is(corners[2], e[6]) &&
    Object.is(corners[3], e[7]) &&
    c[0] === ((coarser & 1) !== 0) &&
    c[1] === ((coarser & 2) !== 0) &&
    c[2] === ((coarser & 4) !== 0) &&
    c[3] === ((coarser & 8) !== 0)
  );
}

/**
 * The CDLOD cut. One per terrain; `reset` when its meshes are dropped.
 *
 * **What a step costs.** Every step walks the whole cut from the six roots, since every node's
 * error and place in the view hang on the eye, and asks `ready`, the height range and the node
 * error anew, a node once, in the order of the walk: nothing of the view or of the callers'
 * answers is kept. What hangs on neither is kept on the node, each with what ends it:
 * - a split node's children (`Node.kids`): until its merge;
 * - a leaf's eight neighbors (`Node.around`): until the next split or merge anywhere
 *   (`topology`), which are rare against frames; a finer watch would save little;
 * - a tile's bounds (`Node.bounds`): while the height range a step is answered with and the
 *   planet's radius are those they were made for, compared each step, so a range that changes
 *   in place is seen by the step that is told it;
 * - the leaf last handed out (`Node.leaf`): compared value for value each step and handed out
 *   again only where nothing differs, so a drawn leaf that holds still costs no new object. A
 *   `CutLeaf` is never written after it is made, and a step's lists are its own.
 * A `reset` makes every node anew, with nothing kept.
 */
export class LodCut {
  private readonly nodes = new Map<number, Node>();
  private readonly roots: Node[] = [];
  /**
   * The nodes in the order they were added, as the map lists them, without its iterator: the
   * drawn leaves come in this order. `add` and `remove` keep the two alike.
   */
  private oldest: Node | null = null;
  private newest: Node | null = null;
  /** Morph units per second; Infinity moves at once. */
  rate = MORPH_RATE;
  /** Leaves whose morph moved in the last step. */
  private moved = 0;
  /** Raised by every split and merge: what `Node.around` is good for. */
  private topology = 0;
  /** A step's lists, kept for their room only: the leaves, the parents of four, the nodes to keep. */
  private readonly leafList: Node[] = [];
  private readonly parentList: Node[] = [];
  private readonly keepList: TileKey[] = [];
  private readonly drawList: CutLeaf[] = [];
  private readonly previousList: CutLeaf[] = [];
  /** A leaf's edge and corner morphs while it is made. */
  private readonly morphs = new Float64Array(8);

  constructor() {
    this.reset();
  }

  /** Back to the six faces, each a leaf at morph 1. */
  reset(): void {
    this.nodes.clear();
    this.oldest = this.newest = null;
    this.roots.length = 0;
    for (let f = 0; f < 6; f++) this.roots.push(this.add(tileKey(f as CubeFace, 0, 0, 0), 1));
    // The lists hold last step's nodes until the next step writes over them: let them go.
    this.leafList.length = this.parentList.length = this.keepList.length = 0;
    this.drawList.length = this.previousList.length = 0;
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
      kids: null,
      around: null,
      standing: 0,
      aroundAt: -1,
      leaf: null,
      bounds: null,
      lo: Number.NaN,
      hi: Number.NaN,
      radius: Number.NaN,
      older: this.newest,
      newer: null,
    };
    this.nodes.set(n.id, n);
    if (this.newest) this.newest.newer = n;
    else this.oldest = n;
    this.newest = n;
    return n;
  }

  private remove(n: Node): void {
    this.nodes.delete(n.id);
    if (n.older) n.older.newer = n.newer;
    else this.oldest = n.newer;
    if (n.newer) n.newer.older = n.older;
    else this.newest = n.older;
    n.older = n.newer = null;
    n.around = null;
  }

  /**
   * The eight neighbors of a node, edges first (EDGE_STEPS), then the diagonals (CORNERS), with
   * `n.standing` set: at each the same-level tile across the step, if it is a node (a leaf, SAME,
   * or split, FINER), else the coarser leaf that covers it (COARSER: its parent, or above, where
   * the balance is still restoring). Looked up anew only after the cut's topology changed.
   */
  private around(n: Node): (Node | null)[] {
    const a = (n.around ??= [null, null, null, null, null, null, null, null]);
    if (n.aroundAt === this.topology) return a;
    const { nodes } = this;
    const t = n.tile;
    const level = t.level;
    const size = 2 ** level;
    let standing = 0;
    for (let k = 0; k < 8; k++) {
      let face: number = t.face;
      let x = t.x + STEP_X[k]!;
      let y = t.y + STEP_Y[k]!;
      if (x < 0 || y < 0 || x >= size || y >= size) {
        // Over the face's edge.
        const m = neighborTile(t, STEP_X[k]!, STEP_Y[k]!);
        face = m.face;
        x = m.x;
        y = m.y;
      }
      let at = nodes.get((level * 6 + face) * 2 ** 40 + y * 2 ** 20 + x) ?? null;
      let status = COARSER;
      if (at) status = at.split ? FINER : SAME;
      else {
        for (let l = level - 1; l >= 0 && !at; l--) {
          x >>= 1;
          y >>= 1;
          at = nodes.get((l * 6 + face) * 2 ** 40 + y * 2 ** 20 + x) ?? null;
        }
      }
      a[k] = at;
      standing |= status << (2 * k);
    }
    n.standing = standing;
    n.aroundAt = this.topology;
    return a;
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
    const maxLevel = opts.maxLevel;
    const morphSpan = Math.max(1e-6, opts.morphRange - 1);
    const wanted: CutResult['wanted'] = [];
    const held: TileKey[] = [];
    const waiting: TileKey[] = [];
    let settling = 0;
    let splits = 0;
    let merges = 0;

    // 1. Errors, visibility and morph targets, top down (a parent before its children).
    const leaves = this.leafList;
    const parentsOfLeaves = this.parentList;
    const keep = this.keepList;
    let leafCount = 0;
    let parentCount = 0;
    let visited = 0;
    const { radius, maxHeight } = view;
    const visit = (n: Node, parent: Node | null) => {
      const t = n.tile;
      // The tile's bounds, made anew only where its height range or the planet changed.
      const range = heightRange(t);
      const lo = range ? range[0] : 0;
      const hi = range ? range[1] : maxHeight;
      let b = n.bounds;
      if (!b || n.lo !== lo || n.hi !== hi || n.radius !== radius) {
        b = n.bounds = tests.boundsIn(t, lo, hi);
        n.lo = lo;
        n.hi = hi;
        n.radius = radius;
      }
      n.relief = reliefError(t.level, nodeError(t), parent ? parent.relief : Infinity, view, opts);
      const horizon = tests.horizon(b);
      n.beyond = horizon === HORIZON_BEYOND;
      n.visible = horizon === HORIZON_INSIDE && tests.inFrustum(b);
      const sse = tests.sse(t, b, n.relief);
      n.sse = n.beyond ? 0 : n.visible ? sse : sse * OFFSCREEN_SSE;
      n.forced = false;
      n.target = parent ? Math.min(1, Math.max(0, (parent.sse / tau - 1) / morphSpan)) : 1;
      keep[visited++] = t;
      const kids = n.kids;
      if (!kids) {
        leaves[leafCount++] = n;
        return;
      }
      let leafKids = 0;
      for (let i = 0; i < kids.length; i++) {
        const k = kids[i]!;
        if (!k.split) leafKids++;
        visit(k, n);
      }
      if (leafKids === 4) parentsOfLeaves[parentCount++] = n;
    };
    for (let f = 0; f < 6; f++) visit(this.roots[f]!, null);

    // 2. What each leaf wants, and the targets that follow from it.
    const wantsSplit = (n: Node) => (n.sse > tau || n.forced) && n.tile.level < maxLevel;
    // A leaf that would split past a coarser neighbor asks it to split first (to the root of
    // the imbalance: the asked leaf may itself have a coarser neighbor).
    for (let pass = 0; pass < maxLevel; pass++) {
      let asked = 0;
      for (let i = 0; i < leafCount; i++) {
        const n = leaves[i]!;
        if (!wantsSplit(n)) continue;
        const a = this.around(n);
        if ((n.standing & ANY_COARSER) === 0) continue;
        for (let k = 0; k < 8; k++) {
          const x = a[k];
          if (((n.standing >> (2 * k)) & 3) === COARSER && x && !x.split && !x.forced) {
            x.forced = true;
            asked++;
          }
        }
      }
      if (asked === 0) break;
    }
    for (let i = 0; i < leafCount; i++) {
      const n = leaves[i]!;
      const a = this.around(n);
      const wants = wantsSplit(n);
      if (wants || (n.standing & ANY_FINER) !== 0) n.target = 1;
      if (wants)
        for (let k = 0; k < 8; k++) if (((n.standing >> (2 * k)) & 3) === SAME) a[k]!.target = 1;
    }

    // 3. Morphs: toward the target at the rate, at once in a still view. Out of view too: a leaf
    // in view shares its edges with leaves out of it, and an edge takes the lesser morph (the
    // summit's turn popped where leaves out of view moved at once).
    const step = dt > 0 ? this.rate * dt : Infinity;
    let moved = 0;
    for (let i = 0; i < leafCount; i++) {
      const n = leaves[i]!;
      n.prev = n.morph;
      n.morph =
        n.morph < n.target
          ? Math.min(n.target, n.morph + step)
          : Math.max(n.target, n.morph - step);
      if (n.morph !== n.prev) moved++;
    }
    this.moved = moved;

    // 4. Splits: a leaf at morph 1 whose neighbors of its level are at 1 and none is coarser.
    for (let i = 0; i < leafCount; i++) {
      const n = leaves[i]!;
      if (n.split || !wantsSplit(n)) continue;
      const kids = childTiles(n.tile);
      let missing = 0;
      for (let c = 0; c < kids.length; c++) if (!ready(kids[c]!)) missing |= 1 << c;
      if (missing !== 15)
        for (let c = 0; c < kids.length; c++) if (!(missing & (1 << c))) held.push(kids[c]!);
      if (missing !== 0) {
        const priority = Math.max(n.sse, tau);
        for (let c = 0; c < kids.length; c++)
          if (missing & (1 << c)) wanted.push({ tile: kids[c]!, priority });
        waiting.push(n.tile);
        if (n.visible) settling++;
        continue;
      }
      // Complete since the last frame too: a split never shares a frame with the morph's step,
      // so what moved and what split stay apart (the benchmark's pops of the selection).
      let blocked = !(n.morph === 1 && n.prev === 1);
      if (!blocked) {
        const a = this.around(n);
        blocked = (n.standing & ANY_COARSER) !== 0;
        for (let k = 0; k < 8 && !blocked; k++) {
          const x = a[k]!;
          blocked = ((n.standing >> (2 * k)) & 3) === SAME && !(x.morph === 1 && x.prev === 1);
        }
      }
      if (blocked) {
        waiting.push(n.tile);
        if (n.visible) settling++;
        continue;
      }
      n.split = true;
      splits++;
      const made: Node[] = [];
      for (const c of kids) {
        const k = this.add(c, 0);
        k.visible = n.visible;
        k.prev = 0;
        made.push(k);
      }
      n.kids = made;
      n.around = null;
      this.topology++;
    }

    // 5. Merges, finest first: four leaves at morph 0 that no finer leaf touches. Only a parent
    // whose error is within the threshold is a candidate; they keep the walk's order by level.
    let candidates = 0;
    for (let i = 0; i < parentCount; i++) {
      const p = parentsOfLeaves[i]!;
      if (!p.split || p.sse > tau) continue;
      let at = candidates++;
      for (; at > 0 && parentsOfLeaves[at - 1]!.tile.level < p.tile.level; at--)
        parentsOfLeaves[at] = parentsOfLeaves[at - 1]!;
      parentsOfLeaves[at] = p;
    }
    for (let i = 0; i < candidates; i++) {
      const p = parentsOfLeaves[i]!;
      const kids = p.kids!;
      if (kids[0]!.split || kids[1]!.split || kids[2]!.split || kids[3]!.split) continue;
      if (!ready(p.tile)) {
        wanted.push({ tile: p.tile, priority: tau });
        if (p.visible) settling++;
        continue;
      }
      let touched = false;
      let moving = false;
      for (const k of kids) {
        this.around(k);
        if ((k.standing & ANY_FINER) !== 0) touched = true;
        if (k.morph > 0 || k.prev > 0) moving = true;
      }
      if (touched || moving) {
        if (p.visible && !touched) settling++;
        continue;
      }
      for (const k of kids) this.remove(k);
      p.split = false;
      p.kids = null;
      p.morph = p.prev = p.target = 1;
      merges++;
      this.topology++;
    }

    // 6. The leaves to draw, now and as they were.
    const draw = this.drawList;
    const drawPrevious = this.previousList;
    let drawn = 0;
    for (let n = this.oldest; n; n = n.newer) {
      if (n.split || !n.visible) continue;
      if (n.morph !== n.target) settling++;
      const before = n.leaf;
      const now = this.leafOf(n, false, before);
      n.leaf = now;
      draw[drawn] = now;
      drawPrevious[drawn++] = this.leafOf(n, true, now, before);
    }
    return {
      draw: draw.slice(0, drawn),
      drawPrevious: drawPrevious.slice(0, drawn),
      wanted,
      held,
      waiting,
      keep: keep.slice(0, visited),
      visited,
      settling,
      splits,
      merges,
    };
  }

  /**
   * A leaf with its edge and corner morphs, from the morphs now or as they were: `kept` or
   * `other` where one of them holds exactly these, else a new one.
   */
  private leafOf(
    n: Node,
    previous: boolean,
    kept: CutLeaf | null = null,
    other: CutLeaf | null = null,
  ): CutLeaf {
    const a = this.around(n);
    const standing = n.standing;
    const own = previous ? n.prev : n.morph;
    const m = this.morphs;
    let coarser = 0;
    for (let e = 0; e < 4; e++) {
      const status = (standing >> (2 * e)) & 3;
      if (status === COARSER) coarser |= 1 << e;
      const x = a[e];
      m[e] =
        status === FINER
          ? 1
          : status === COARSER
            ? 0
            : Math.min(own, previous ? x!.prev : x!.morph);
    }
    for (let k = 0; k < 4; k++) {
      const ea = CORNER_EDGE_A[k]!;
      const eb = CORNER_EDGE_B[k]!;
      // The three that touch the corner: its two edges' neighbors and the diagonal one.
      const touching = (3 << (2 * ea)) | (3 << (2 * eb)) | (3 << (2 * (4 + k)));
      if ((standing & touching & ANY_FINER) !== 0) m[4 + k] = 1;
      else if ((standing & touching & ANY_COARSER) !== 0) m[4 + k] = 0;
      else {
        const p = a[ea]!;
        const q = a[eb]!;
        const d = a[4 + k]!;
        m[4 + k] = previous
          ? Math.min(own, p.prev, q.prev, d.prev)
          : Math.min(own, p.morph, q.morph, d.morph);
      }
    }
    if (kept && sameLeaf(kept, own, m, coarser)) return kept;
    if (other && sameLeaf(other, own, m, coarser)) return other;
    return {
      tile: n.tile,
      morph: own,
      edges: [m[0]!, m[1]!, m[2]!, m[3]!],
      corners: [m[4]!, m[5]!, m[6]!, m[7]!],
      coarser: [(coarser & 1) !== 0, (coarser & 2) !== 0, (coarser & 4) !== 0, (coarser & 8) !== 0],
    };
  }
}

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
