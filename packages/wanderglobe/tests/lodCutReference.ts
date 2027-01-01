/**
 * The terrain's cut and view tests as they stood before the cut was made cheap, kept for the tests
 * only (`tests/lodCutSame.test.ts`): `ReferenceCut` is `LodCut` of lodCut.ts as it rebuilt
 * everything from the six roots each step, `referenceViewTests` the view tests of quadtree.ts with
 * the horizon measured twice a node, and `referenceSelectTiles` the selection on them. The bodies
 * are copies; only the names and the imports differ. A tile's bounds come from the engine's own
 * `lodViewTests`, whose bounds did not change.
 */
import { childTiles, neighborTile, parentTile, tileKey } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import type { CubeFace } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import {
  CORNERS,
  EDGE_STEPS,
  MORPH_RATE,
  nodeId,
  OFFSCREEN_SSE,
} from '../src/render/common/terrain/lodCut';
import type { CutLeaf, CutResult } from '../src/render/common/terrain/lodCut';
import {
  DEFAULT_LOD,
  horizonMargin,
  lodViewTests,
  reliefError,
  vertexSpacing,
} from '../src/render/common/terrain/quadtree';
import type {
  CullView,
  HeightRange,
  LodOptions,
  LodSelection,
  LodView,
  NodeError,
  TileBounds,
  TileQuad,
} from '../src/render/common/terrain/quadtree';

type Bounds = TileBounds;

const arcScratch = new Vec3d();
const crossScratch = new Vec3d();

/** Angle between two unit vectors (radians), accurate near 0 and π. */
function angleBetween(a: Readonly<Vec3d>, b: Readonly<Vec3d>): number {
  return Math.atan2(crossScratch.copy(a).cross(b).length(), a.dot(b));
}

/**
 * Angular distance (radians) from a unit direction to the nearest point of a
 * tile: 0 inside it, else the distance to the nearest edge arc.
 */
export function referenceAngularDistance(q: TileQuad, d: Readonly<Vec3d>): number {
  const { corners, normals } = q;
  let inside = true;
  for (const n of normals) {
    if (d.dot(n) < 0) {
      inside = false;
      break;
    }
  }
  if (inside) return 0;
  let best = Math.PI;
  for (let i = 0; i < 4; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % 4]!;
    const n = normals[i]!;
    // The foot of d on the edge's great circle lies on the arc if it is past a
    // toward b and short of b: both sides measured about the normal.
    const s = d.dot(n);
    const foot = arcScratch.copy(d).addScaled(n, -s);
    const onArc =
      foot.lengthSq() > 1e-24 &&
      crossScratch.copy(a).cross(foot).dot(n) >= 0 &&
      crossScratch.copy(foot).cross(b).dot(n) >= 0;
    const dist = onArc
      ? Math.atan2(Math.abs(s), foot.length())
      : Math.min(angleBetween(d, a), angleBetween(d, b));
    best = Math.min(best, dist);
  }
  return best;
}

/** Angle from the camera's nadir to its horizon (0 at or below the sphere). */
function eyeHorizonAngle(eye: Readonly<Vec3d>, radius: number): number {
  const e = eye.length();
  return e > radius ? Math.acos(radius / e) : 0;
}

/** Angle past the horizon at which terrain `height` tall still shows above it. */
function peakHorizonAngle(height: number, radius: number): number {
  return Math.acos(radius / (radius + Math.max(0, height)));
}

/**
 * True if a bounding cap lies entirely beyond the horizon: no point of it,
 * up to `maxHeight` tall, can be seen from `eye` over a sphere of `radius`.
 */
function capBeyondHorizon(
  eye: Readonly<Vec3d>,
  capCenter: Readonly<Vec3d>,
  capAngle: number,
  radius: number,
  maxHeight: number,
): boolean {
  const e = eye.length();
  if (e <= radius) return false;
  // Horizon of the camera plus the distance at which a peak of maxHeight still shows above it.
  const horizon = Math.acos(radius / e) + Math.acos(radius / (radius + Math.max(0, maxHeight)));
  const nadirCos = capCenter.dot(eye) / e;
  const angle = Math.acos(Math.min(1, Math.max(-1, nadirCos)));
  return angle - capAngle > horizon;
}

/** The camera's frustum planes, computed once per selection. */
interface Frustum {
  right: Vec3d;
  up: Vec3d;
  tanX: number;
  tanY: number;
  nx: number;
  ny: number;
}

function frustumOf(view: CullView): Frustum {
  const right = view.forward.clone().cross(view.up).normalize();
  const up = right.clone().cross(view.forward).normalize();
  const tanY = Math.tan(view.fovY / 2);
  const tanX = tanY * view.aspect;
  return {
    right,
    up,
    tanX,
    tanY,
    nx: 1 / Math.sqrt(1 + tanX * tanX),
    ny: 1 / Math.sqrt(1 + tanY * tanY),
  };
}

const relScratch = new Vec3d();

function outsideFrustum(
  b: Pick<Bounds, 'center' | 'radius'>,
  view: CullView,
  f: Frustum = frustumOf(view),
): boolean {
  const { right, up, tanX, tanY, nx, ny } = f;
  const rel = relScratch.copy(b.center).sub(view.eye);
  const z = rel.dot(view.forward);
  if (z < -b.radius) return true; // behind the camera
  // Side planes through the eye; signed distance of the center, compared with the radius.
  const x = rel.dot(right);
  const y = rel.dot(up);
  if ((x - z * tanX) * nx > b.radius) return true;
  if ((-x - z * tanX) * nx > b.radius) return true;
  if ((y - z * tanY) * ny > b.radius) return true;
  if ((-y - z * tanY) * ny > b.radius) return true;
  return false;
}

/** What `lodViewTests` gave before: `visible` and `beyondHorizon` each measure the horizon anew. */
export interface ReferenceViewTests {
  bounds(t: TileKey): Bounds;
  sse(t: TileKey, b: Bounds, relief: number): number;
  visible(b: Bounds): boolean;
  beyondHorizon(b: Bounds, extra: number): boolean;
  marginAngle: number;
}

export function referenceViewTests(
  view: LodView,
  opts: LodOptions,
  heightRange: HeightRange = () => null,
): ReferenceViewTests {
  // The bounds are the engine's own, unchanged: its cache is not exported.
  const { bounds } = lodViewTests(view, opts, heightRange);
  const k = view.viewportHeight / (2 * Math.tan(view.fovY / 2));
  const sse = (t: TileKey, b: Bounds, relief: number) => {
    const dist = Math.max(1, view.eye.distanceTo(b.center) - b.radius);
    const s = vertexSpacing(t.level, view.radius);
    return (Math.max(relief, (s * s) / (8 * view.radius)) * k) / dist;
  };
  const frustum = frustumOf(view);
  const eyeLength = view.eye.length();
  const nadir = view.eye.clone().scale(1 / Math.max(1, eyeLength));
  // The horizon is the lowest sea's, and heights count from it.
  const { sunk = 0 } = view;
  const sea = view.radius - sunk;
  const eyeAngle = eyeHorizonAngle(view.eye, sea);
  const marginAngle = horizonMargin(view) / view.radius;
  // A tile wholly beyond the horizon of its own tallest terrain (capped at the
  // planet's tallest, so that nothing selected lies beyond horizonRange(view)),
  // plus `extra` radians.
  const beyondHorizon = (b: Bounds, extra: number) => {
    if (!opts.cull || eyeLength <= sea) return false;
    const top = Math.min(b.top, view.maxHeight) + sunk;
    const horizon = eyeAngle + peakHorizonAngle(top, sea) + extra;
    // The bounding cap is cheap and rejects most tiles; the exact distance settles the rest.
    // The margin widens the cap (it was subtracted, which culled tiles inside the horizon
    // wherever the horizon is shorter than the margin: low over the sea).
    if (capBeyondHorizon(view.eye, b.capCenter, b.capAngle + extra, sea, top)) return true;
    return referenceAngularDistance(b.quad, nadir) > horizon;
  };
  const visible = (b: Bounds) =>
    !opts.cull || !(beyondHorizon(b, 0) || outsideFrustum(b, view, frustum));
  return { bounds, sse, visible, beyondHorizon, marginAngle };
}

/**
 * Selects tiles to draw. `ready(tile)` says whether a tile can be drawn now
 * (its mesh exists or can be built immediately).
 */
export function referenceSelectTiles(
  view: LodView,
  ready: (t: TileKey) => boolean,
  opts: LodOptions = DEFAULT_LOD,
  heightRange: HeightRange = () => null,
  nodeError: NodeError = () => null,
): LodSelection {
  const {
    bounds: tileBounds,
    sse,
    visible,
    beyondHorizon,
    marginAngle,
  } = referenceViewTests(view, opts, heightRange);
  const out: LodSelection = { draw: [], wanted: [], keep: [], visited: 0 };

  const visit = (t: TileKey, b: Bounds, parentSse: number, parentRelief: number) => {
    out.visited++;
    const relief = reliefError(t.level, nodeError(t), parentRelief, view, opts);
    const e = sse(t, b, relief);
    const morph =
      t.level === 0
        ? 1
        : Math.min(1, Math.max(0, (parentSse / opts.sseThreshold - 1) / (opts.morphRange - 1)));
    if (e > opts.sseThreshold && t.level < opts.maxLevel) {
      // A tile splits only when its children are ready, seen or not: a child
      // outside the view would otherwise have no mesh when a turn brings it in, and
      // its parent, perhaps a level-0 tile, would stand in for the whole subtree for
      // a frame. Children past the horizon and its margin are left
      // out: no turn can show them, and the margin has them ready before the
      // camera moves close enough to see them.
      const kids = childTiles(t)
        .map((c) => ({ c, b: tileBounds(c) }))
        .filter((x) => !opts.cull || !beyondHorizon(x.b, marginAngle));
      const missing = kids.filter((x) => !ready(x.c));
      if (missing.length === 0) {
        out.keep.push(t);
        for (const x of kids) {
          if (visible(x.b)) visit(x.c, x.b, e, relief);
          else out.keep.push(x.c);
        }
        return;
      }
      for (const x of missing) out.wanted.push({ tile: x.c, priority: e });
    }
    out.draw.push({ tile: t, morph });
  };

  for (let f = 0; f < 6; f++) {
    const root = tileKey(f as CubeFace, 0, 0, 0);
    const b = tileBounds(root);
    if (!visible(b)) continue;
    if (!ready(root)) {
      out.wanted.push({ tile: root, priority: Infinity });
      continue;
    }
    visit(root, b, Infinity, Infinity);
  }
  return out;
}

type Four<T> = [T, T, T, T];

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

type Status = 'same' | 'finer' | 'coarser';

/** The CDLOD cut as it was. */
export class ReferenceCut {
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
    const tests = referenceViewTests(view, opts, heightRange);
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
    const neighbors = new Map<number, ReturnType<ReferenceCut['around']>>();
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
