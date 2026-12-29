/**
 * The router of the alignment tier (docs/world-design.md,
 * "World Generation Pipeline", step 10): one A* search for roads, with parameters per class.
 *
 * - **Lattice.** Square, `spacing` m, on a local plane in meters; moves go to
 *   the 16 neighbors of Galin et al.'s k = 2 neighborhood (the axes, diagonals
 *   and knight's moves), so paths are not held to 45° angles. The state is the
 *   node alone (a state per heading and straight run cost a
 *   hundred times the expansions on a real world's ground); each node keeps
 *   the heading of its best parent, against which turns are charged, as in
 *   Galin et al.
 * - **Grade** along the move: free up to a quarter of the class's maximum,
 *   then (grade over maximum)² × `gradeWeight`; above the maximum the ground
 *   must be cut or filled, costing STEEP_WEIGHT × the excess squared, and
 *   above the class's `maxOver` × the maximum a move is forbidden. On a face steeper than
 *   the maximum the cheapest way up is a zigzag: switchbacks emerge.
 * - **Curvature.** A turn costs `curveWeight` × the class's minimum radius ×
 *   its angle² (the arc it needs is radius × angle long), so a main road's
 *   300 m radius makes zigzags dear and a mountain road's 12 m leaves them
 *   cheap; turns sharper than 90° are forbidden unless the minimum radius is
 *   under the lattice spacing (hairpins). The radius itself is the plan's
 *   business (`fitPlan`).
 * - **Earthworks.** The ground's departure at the move's midpoint from the
 *   straight grade between its ends, as an estimate of cut and fill.
 * - **Ground**: a cost per meter at each node from the caller,
 *   at least 1 (forest, open water, a seeded field that stands for soil and
 *   field patterns), so a road on level ground wanders instead of running
 *   dead straight between its anchors.
 * - **Extra costs** (river crossings, attractors) come from the caller, as
 *   does the search's region (a band around the network's link).
 *
 * Pure and deterministic: ties break by node index. The ground is read where the search comes and
 * nowhere else (WP-2.175): the weighted search sees a part of its band, and a move whose length alone
 * makes it no better than the way already known is dropped before its midpoint is read. Neither
 * changes a sum that is compared, so the routes are the same to the bit; the caller's functions must
 * be pure and no extra cost negative.
 */
import * as exact from '../../core/exact';
import { MinHeap } from '../../core/heap';

/**
 * The five road classes (D-495, P-042's _The classes_): the great road (the code's `main`),
 * the cart road (`local`, and `mountainRoad` in the mountains), the track, the footpath and
 * the game trail. A route class (`ROUTE_CLASSES`) is how the router lays one out; its kind
 * says which of the five it is, and `ROAD_KINDS` holds the five's figures (D-503).
 */
export type RoadKind = 'great' | 'cart' | 'track' | 'footpath' | 'trail';

/** What may carry a road of a kind where the ground does not (P-042's classes table). */
export type StructureKind =
  | 'cutting'
  | 'gorge'
  | 'embankment'
  | 'causeway'
  | 'arch bridge'
  | 'rope bridge'
  | 'tunnel'
  | 'steps';

/**
 * The figures of a road kind (D-503; every figure a tuning value). The grades are the route
 * classes' own (`RouteClass.maxGrade`); the rest is the vertical profile's (`profile.ts`,
 * P-042's _Plan, profile, structures_) and the structures' (`structures.ts`).
 */
export interface RoadKindFigures {
  /** The in-world name. */
  name: string;
  /** Grade (m/m) the profile prefers: each meter steeper than it costs `PROFILE.prefer` × the excess². */
  preferredGrade: number;
  /** Steepest grade (m/m) climbed as a ramp; steeper, up to the route class's maximum, as steps (footpaths). */
  rampGrade: number;
  /** Steepest grade (m/m) in a tunnel; null where the kind never tunnels. */
  tunnelGrade: number | null;
  /** The vertical curve: meters of road per unit change of grade (P-042's `K`: 30 m per 10% is 300). */
  verticalCurve: number;
  /** Terrain following, P-042's `λ`: the cost of the profile's curvature, per (1/m)² per meter. */
  follow: number;
  /** Cost of a meter of road cut or filled `e` m: `cut` or `fill` × e^1.5 (P-042's `w_cut`, `w_fill`). */
  cut: number;
  fill: number;
  /** Deepest cut and fill (m) before the earthwork is a structure: a gorge, a causeway (D-503). */
  deepestCut: number;
  deepestFill: number;
  /** The structures the kind may have. */
  structures: readonly StructureKind[];
}

/**
 * D-503's table (P-042's classes; D-550 the profile's weights). The cut and fill costs grow
 * with the class (a great road keeps long even grades and pays for its earthworks; a
 * footpath follows the ground), and fill costs more than cut (P-036's "cut before fill",
 * D-494). `follow` sets the shortest bump a profile rides over rather than following it:
 * about 600 m on a great road, 250 m on a cart road, 120 m on a track, 40 m on a footpath.
 */
export const ROAD_KINDS: Record<RoadKind, RoadKindFigures> = {
  great: {
    name: 'great road',
    preferredGrade: 0.05,
    rampGrade: 0.08,
    tunnelGrade: 0.25,
    verticalCurve: 300,
    follow: 2e7,
    cut: 1,
    fill: 1.5,
    deepestCut: 15,
    deepestFill: 6,
    structures: ['cutting', 'gorge', 'embankment', 'causeway', 'arch bridge', 'tunnel'],
  },
  cart: {
    name: 'cart road',
    preferredGrade: 0.08,
    rampGrade: 0.14,
    tunnelGrade: 0.25,
    verticalCurve: 150,
    follow: 1.5e6,
    cut: 1,
    fill: 1.5,
    deepestCut: 10,
    deepestFill: 4,
    structures: [
      'cutting',
      'gorge',
      'embankment',
      'causeway',
      'arch bridge',
      'rope bridge',
      'tunnel',
    ],
  },
  track: {
    name: 'track',
    preferredGrade: 0.12,
    rampGrade: 0.2,
    tunnelGrade: null,
    verticalCurve: 80,
    follow: 1e5,
    cut: 0.8,
    fill: 1.2,
    deepestCut: 4,
    deepestFill: 2,
    structures: ['cutting', 'embankment', 'arch bridge'],
  },
  footpath: {
    name: 'footpath',
    preferredGrade: 0.2,
    rampGrade: 0.3,
    tunnelGrade: null,
    verticalCurve: 30,
    follow: 2e3,
    cut: 0.6,
    fill: 1,
    deepestCut: 1.5,
    deepestFill: 1,
    structures: ['cutting', 'embankment', 'rope bridge', 'steps'],
  },
  trail: {
    name: 'game trail',
    preferredGrade: exact.tan((50 * Math.PI) / 180),
    rampGrade: exact.tan((50 * Math.PI) / 180),
    tunnelGrade: null,
    verticalCurve: 1,
    follow: 0,
    cut: 1000,
    fill: 1000,
    deepestCut: 0,
    deepestFill: 0,
    structures: [],
  },
};

/** Design parameters of a road class (table, to be tuned). */
export interface RouteClass {
  name: string;
  /** Which of the five road classes it is (D-495). */
  kind: RoadKind;
  /** Steepest grade (m/m). */
  maxGrade: number;
  /** Tightest curve radius (m). */
  minRadius: number;
  /** Cost multiplier of a move at the maximum grade, beyond its length. */
  gradeWeight: number;
  /** Cost per radian² of turn, in multiples of the minimum radius (m). */
  curveWeight: number;
  /** Cost per meter of the ground's departure from the move's straight grade, per meter of move. */
  earthWeight: number;
  /**
   * Steepest ground taken, as a multiple of `maxGrade`; the profile cuts and
   * fills what is steeper than `maxGrade` (a main road tunnels under its deepest cuts).
   */
  maxOver: number;
}

export const ROUTE_CLASSES = {
  // P-016's table and D-100 (WP-2.2b): roads for carts and riders that bend with the land,
  // cheaper to turn than to cut or fill.
  main: {
    kind: 'great',
    name: 'main road',
    maxGrade: 0.08,
    minRadius: 60,
    gradeWeight: 4,
    curveWeight: 0.4,
    earthWeight: 0.14,
    maxOver: 2.2,
  },
  local: {
    kind: 'cart',
    name: 'local road',
    maxGrade: 0.12,
    minRadius: 20,
    gradeWeight: 3,
    curveWeight: 0.25,
    earthWeight: 0.22,
    maxOver: 2,
  },
  mountainRoad: {
    kind: 'cart',
    name: 'mountain road',
    maxGrade: 0.14,
    minRadius: 12,
    gradeWeight: 2,
    curveWeight: 0.2,
    earthWeight: 0.2,
    maxOver: 2.2,
  },
  track: {
    kind: 'track',
    name: 'track',
    maxGrade: 0.2,
    minRadius: 8,
    gradeWeight: 1.5,
    curveWeight: 0.1,
    earthWeight: 0.3,
    maxOver: 2.2,
  },
  // WP-2.93: the footpath and the game trail as classes, for WP-2.6 to route (D-495, D-503).
  // A footpath climbs 30% as a ramp and to 70% in steps; a trail takes what the walker
  // climbs (50°) and edits no ground.
  footpath: {
    kind: 'footpath',
    name: 'footpath',
    maxGrade: 0.7,
    minRadius: 3,
    gradeWeight: 1,
    curveWeight: 0.05,
    earthWeight: 0.5,
    maxOver: 1,
  },
  trail: {
    kind: 'trail',
    name: 'game trail',
    maxGrade: exact.tan((50 * Math.PI) / 180),
    minRadius: 0,
    gradeWeight: 1,
    curveWeight: 0,
    earthWeight: 0,
    maxOver: 1,
  },
} satisfies Record<string, RouteClass>;

export interface RouteProblem {
  /** Ground height (m) at plane coordinates (m). */
  height: (x: number, y: number) => number;
  start: readonly [number, number];
  goal: readonly [number, number];
  /** Lattice spacing (m). */
  spacing: number;
  /** The lattice covers this box (m); start and goal snap to its nodes. */
  bounds: { x0: number; y0: number; x1: number; y1: number };
  cls: RouteClass;
  /** Whether a node may be used (the band around the link); all by default. */
  allowed?: (x: number, y: number) => boolean;
  /** Extra cost of a move (river crossings, attractors); none by default. */
  extra?: (x0: number, y0: number, x1: number, y1: number) => number;
  /**
   * The ground's cost per meter at a node, at least 1 (forest, open
   * water, the seeded ground field); a move pays the mean of its ends. 1 by default.
   */
  factor?: (x: number, y: number) => number;
  /** Search budget in state expansions; the search gives up beyond it. */
  maxExpansions?: number;
  /**
   * Within this distance (m) of the start or the goal, moves steeper than
   * `maxOver` are allowed (at their steep cost): anchors sit on whatever ground
   * the network put them on, a summit or a gorge side. 0 by default.
   */
  relax?: number;
  /**
   * Weight on the distance heuristic (weighted A*): above 1 the search expands
   * far fewer nodes for a path at most that factor dearer. 1 by default.
   */
  greed?: number;
  /**
   * Allow moves steeper than `maxOver` everywhere at OVER_WEIGHT per meter on
   * top: the search never fails on grade, and `Route.over`
   * says how much of the path needed it.
   */
  anyGrade?: boolean;
}

export interface Route {
  /** Plane coordinates of the path's nodes, start to goal. */
  path: [number, number][];
  /** Length (m) of the path's moves steeper than `maxOver` away from its ends (`anyGrade`). */
  over: number;
  cost: number;
  expansions: number;
}

/** The 16 moves of the k = 2 neighborhood, counterclockwise from +x. */
export const MOVES: readonly (readonly [number, number])[] = (() => {
  const m: [number, number][] = [];
  for (let dx = -2; dx <= 2; dx++)
    for (let dy = -2; dy <= 2; dy++) {
      if (dx === 0 && dy === 0) continue;
      // Primitive moves only: no move that is a multiple of a shorter one.
      const g = gcd(Math.abs(dx), Math.abs(dy));
      if (g !== 1) continue;
      m.push([dx, dy]);
    }
  return m.sort((a, b) => exact.atan2(a[1], a[0]) - exact.atan2(b[1], b[0]));
})();

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

const ANGLE = MOVES.map(([x, y]) => exact.atan2(y, x));
const LENGTH = MOVES.map(([x, y]) => exact.hypot(x, y));

/** Cost of cut and fill per (excess grade over maximum)². */
export const STEEP_WEIGHT = 30;
/** With `anyGrade`, the extra cost per meter of a move steeper than `maxOver`, per (1 + excess). */
export const OVER_WEIGHT = 1000;

/** The cheapest path from start to goal, or null if there is none within the budget. */
export function route(p: RouteProblem): Route | null {
  const { spacing: s, bounds: b, cls } = p;
  const nx = Math.max(2, Math.round((b.x1 - b.x0) / s) + 1);
  const ny = Math.max(2, Math.round((b.y1 - b.y0) / s) + 1);
  const nodes = nx * ny;
  const X = (i: number) => b.x0 + (i % nx) * s;
  const Y = (i: number) => b.y0 + Math.floor(i / nx) * s;
  const snap = (q: readonly [number, number]) => {
    const ix = Math.min(nx - 1, Math.max(0, Math.round((q[0] - b.x0) / s)));
    const iy = Math.min(ny - 1, Math.max(0, Math.round((q[1] - b.y0) / s)));
    return iy * nx + ix;
  };
  const h = new Float32Array(nodes);
  const F = p.factor ? new Float32Array(nodes) : null;
  /** 0 a node not looked at, 1 one that may be used, 2 one that may not. */
  const ok = new Uint8Array(nodes);
  /** Reads node `i`, at (x, y); whether it may be used. */
  const read = (i: number, x: number, y: number): boolean => {
    const may = !p.allowed || p.allowed(x, y);
    ok[i] = may ? 1 : 2;
    if (may) {
      h[i] = p.height(x, y);
      if (F) F[i] = p.factor!(x, y);
    }
    return may;
  };
  const start = snap(p.start);
  const goal = snap(p.goal);
  for (const end of [start, goal]) {
    if (ok[end] !== 0 || read(end, X(end), Y(end))) continue;
    // An end outside the band is used all the same, at no more than its length.
    h[end] = p.height(X(end), Y(end));
    if (F) F[end] = 1;
    ok[end] = 1;
  }
  const g = new Float32Array(nodes).fill(Infinity);
  const from = new Int32Array(nodes).fill(-1);
  const dirIn = new Int8Array(nodes).fill(-1);
  const closed = new Uint8Array(nodes);
  const gx = X(goal);
  const gy = Y(goal);
  const greed = p.greed ?? 1;
  const heur = (i: number) => greed * exact.hypot(X(i) - gx, Y(i) - gy);
  const heap = new MinHeap();
  g[start] = 0;
  heap.push(heur(start), start);
  const budget = p.maxExpansions ?? 4_000_000;
  const hairpins = cls.minRadius < s;
  const maxTurn = hairpins ? (3 * Math.PI) / 4 + 1e-6 : Math.PI / 2 + 1e-6;
  let expansions = 0;
  const free = cls.maxGrade / 4;
  const relax2 = exact.pow(p.relax ?? 0, 2);
  const sx = X(start);
  const sy = Y(start);
  const within = (x: number, y: number) => x * x + y * y <= relax2;
  const nearEnd = (i: number) =>
    relax2 > 0 && (within(X(i) - sx, Y(i) - sy) || within(X(i) - gx, Y(i) - gy));
  while (heap.size > 0) {
    const node = heap.pop();
    if (closed[node]) continue;
    closed[node] = 1;
    if (node === goal) break;
    if (++expansions > budget) return null;
    const ix = node % nx;
    const iy = Math.floor(node / nx);
    const x0 = X(node);
    const y0 = Y(node);
    const dIn = dirIn[node]!;
    for (let m = 0; m < MOVES.length; m++) {
      const jx = ix + MOVES[m]![0];
      const jy = iy + MOVES[m]![1];
      if (jx < 0 || jy < 0 || jx >= nx || jy >= ny) continue;
      const next = jy * nx + jx;
      if (closed[next] || ok[next] === 2) continue;
      const x1 = b.x0 + jx * s;
      const y1 = b.y0 + jy * s;
      if (ok[next] === 0 && !read(next, x1, y1)) continue;
      const L = LENGTH[m]! * s;
      const grade = Math.abs(h[next]! - h[node]!) / L;
      const r = grade / cls.maxGrade;
      const overMove = r > cls.maxOver && !(nearEnd(node) && nearEnd(next));
      if (overMove && !p.anyGrade) continue;
      let turn = 0;
      if (dIn >= 0) {
        turn = Math.abs(ANGLE[m]! - ANGLE[dIn]!);
        if (turn > Math.PI) turn = 2 * Math.PI - turn;
        if (turn > maxTurn) continue;
      }
      const q = Math.min(Math.max(0, grade - free) / (cls.maxGrade - free), 1);
      const steep = Math.max(0, r - 1);
      const ground = F ? 0.5 * (F[node]! + F[next]!) : 1;
      let cost =
        L * (ground + cls.gradeWeight * (q * q) + STEEP_WEIGHT * (steep * steep)) +
        cls.curveWeight * cls.minRadius * turn * turn;
      // What is still to come only adds, and rounding keeps the order of sums.
      if (Math.fround(g[node]! + cost) >= g[next]!) continue;
      const mid = p.height(0.5 * (x0 + x1), 0.5 * (y0 + y1));
      cost += cls.earthWeight * Math.abs(mid - 0.5 * (h[node]! + h[next]!)) * L;
      if (overMove) cost += L * OVER_WEIGHT * (1 + r - cls.maxOver);
      if (p.extra) cost += p.extra(x0, y0, x1, y1);
      const ng = Math.fround(g[node]! + cost);
      if (ng < g[next]!) {
        g[next] = ng;
        from[next] = node;
        dirIn[next] = m;
        heap.push(ng + heur(next), next);
      }
    }
  }
  if (!closed[goal]) return null;
  const path: [number, number][] = [];
  let over = 0;
  for (let n = goal; n >= 0; n = from[n]!) {
    path.push([X(n), Y(n)]);
    const f = from[n]!;
    if (f >= 0 && !(nearEnd(f) && nearEnd(n))) {
      const L = exact.hypot(X(n) - X(f), Y(n) - Y(f));
      if (Math.abs(h[n]! - h[f]!) / L / cls.maxGrade > cls.maxOver) over += L;
    }
  }
  path.reverse();
  return { path, over, cost: g[goal]!, expansions };
}
