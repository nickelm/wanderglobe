/**
 * The decks of a village on piles (P-068): where its walkway leaves the shore, how it bends out to
 * the platform of the hall, the side walkways that meet there and before it, the landings at their
 * ends, and a platform for every house. Houses, props and records come after (`index.ts`).
 *
 * Everything is in the settlement's plane (x east, y north, m). A walkway is a line of points; its
 * decks are straight pieces with a square deck over each bend.
 */
import * as exact from '../../../../core/exact';
import type { Rng } from '../../../../core/rng';
import type { Deck, Decking } from '../../../structures/piles';
import { arcs, footprint, footprintsMeet, onLine } from '../lines';
import type { Footprint, OnLine } from '../lines';

/** Lengths (m) and shares; tuning values chosen for look and feel. */
export const LAYOUT = {
  /** Half the walkways' width: the one from the shore, the side ones, and a house's gangway. */
  main: 2.1,
  side: 1.6,
  gangway: 0.8,
  /** The longest straight piece of a walkway, and how far it swings to either side. */
  piece: 36,
  swing: 0.05,
  /** The side walkways: from the hall to either side, on past it, and across before it. */
  arms: 125,
  onward: 105,
  across: 68,
  /** How far before the hall the cross walkway lies. */
  before: 95,
  /** The hall's court, from its porch to the edge toward the shore, and the way past its end. */
  court: 10.5,
  passage: 5,
  /** A landing's half sizes, along and across its walkway. */
  landing: [3.6, 3.1] as const,
  /** Room round a house on its platform: to the sides and behind, before its door. */
  yard: 1.35,
  front: 2.3,
  /** The gap a gangway spans, least and most, and the one kept between platforms. */
  reach: [2.2, 5.6] as const,
  apart: [3.5, 14] as const,
};

/** A walkway: its line, how wide it is, and what it is to the village. */
export interface Walk {
  kind: 'main' | 'arm' | 'onward' | 'across';
  points: number[];
  halfWidth: number;
  /** Arc length from which houses may stand on it, and up to which. */
  from: number;
  to: number;
}

/** An end over the water, where boats lie. */
export interface Landing {
  deck: Deck;
  /** Unit direction out along its walkway. */
  dx: number;
  dy: number;
  /** The side the steps go down on: 1 the left of (dx, dy), −1 the right. */
  side: number;
  walk: number;
}

type V2 = [number, number];
const left = ([x, y]: V2): V2 => [-y, x];

/** The dry ground a walkway can start from. */
export interface Shore {
  /** The waterline nearest to the village's middle. */
  x: number;
  y: number;
}

/**
 * The nearest shore of real land (`least` m² and more in one piece) to a point, on a grid of
 * heights: a skerry is no shore. Null where the grid has none.
 */
export function nearestShore(
  g: { x0: number; y0: number; cell: number; nx: number; ny: number; height: ArrayLike<number> },
  x: number,
  y: number,
  above: number,
  least: number,
): Shore | null {
  const n = g.nx * g.ny;
  const land = new Int32Array(n).fill(-1);
  const sizes: number[] = [];
  for (let k = 0; k < n; k++) {
    if (land[k]! >= 0 || g.height[k]! <= above) continue;
    const id = sizes.length;
    const queue = [k];
    land[k] = id;
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q]!;
      const i = c % g.nx;
      for (const o of [i > 0 ? -1 : 0, i + 1 < g.nx ? 1 : 0, -g.nx, g.nx]) {
        const m = c + o;
        if (o === 0 || m < 0 || m >= n || land[m]! >= 0 || g.height[m]! <= above) continue;
        land[m] = id;
        queue.push(m);
      }
    }
    sizes.push(queue.length * g.cell * g.cell);
  }
  let best: Shore | null = null;
  let d = Infinity;
  for (let k = 0; k < n; k++) {
    if (land[k]! < 0 || sizes[land[k]!]! < least) continue;
    const px = g.x0 + (k % g.nx) * g.cell;
    const py = g.y0 + Math.floor(k / g.nx) * g.cell;
    const e = exact.hypot(px - x, py - y);
    if (e < d) {
      d = e;
      best = { x: px, y: py };
    }
  }
  return best;
}

/** A line from a to b that swings gently to both sides, its ends kept. */
export function swinging(a: V2, b: V2, r: Rng, pieces?: number): number[] {
  const l = exact.hypot(b[0] - a[0], b[1] - a[1]);
  const [dx, dy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const n = pieces ?? Math.max(1, Math.round(l / LAYOUT.piece));
  const most = LAYOUT.swing * l * r.range(0.7, 1) * (r.chance(0.5) ? 1 : -1);
  const waves = l > 260 ? 2 : 1;
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const o =
      i === 0 || i === n ? 0 : most * exact.sin(Math.PI * waves * t) + r.range(-0.012, 0.012) * l;
    out.push(a[0] + dx * l * t - dy * o, a[1] + dy * l * t + dx * o);
  }
  return out;
}

export class PileLayout {
  readonly walks: Walk[] = [];
  readonly landings: Landing[] = [];
  /** What stands in the water already, for the platforms to keep clear of. */
  private readonly taken: { f: Footprint; gap: number }[] = [];

  constructor(readonly decking: Decking) {}

  private keep(x: number, y: number, angle: number, hu: number, hv: number, gap = 0): void {
    this.taken.push({ f: footprint(x, y, angle, hu, hv), gap });
  }

  /**
   * Lays a walkway's decks along its line; the first `skip` and the last `tail` pieces of it lie on
   * a platform and need none.
   */
  walk(w: Walk, skip = 0, tail = 0): number {
    const p = w.points;
    const { decking: d } = this;
    for (let i = 2 * skip; i + 3 < p.length - 2 * tail; i += 2) {
      const [ax, ay, bx, by] = [p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!];
      const deck = d.between('walk', ax, ay, bx, by, w.halfWidth);
      this.keep(deck.x, deck.y, deck.angle, deck.halfLength, deck.halfWidth);
      // A square over the bend, turned halfway between its two pieces.
      if (i > 2 * skip) {
        const a0 = exact.atan2(ay - p[i - 1]!, ax - p[i - 2]!);
        const turn = exact.atan2(by - ay, bx - ax);
        const mid = exact.atan2(exact.sin(a0) + exact.sin(turn), exact.cos(a0) + exact.cos(turn));
        d.deck('bend', ax, ay, mid, w.halfWidth + 0.25, w.halfWidth + 0.25, false);
      }
    }
    this.walks.push(w);
    return this.walks.length - 1;
  }

  /** A landing over a walkway's end, with steps down into the water at one side. */
  landing(walk: number, dx: number, dy: number, side: number, lowest: number): Landing {
    const p = this.walks[walk]!.points;
    const [x, y] = [p[p.length - 2]!, p[p.length - 1]!];
    const [hu, hv] = LAYOUT.landing;
    const deck = this.decking.deck('landing', x, y, exact.atan2(dy, dx), hu, hv);
    const [nx, ny] = left([dx, dy]).map((v) => v * side) as V2;
    // Beside the middle, so that the way through stays free.
    const along = 1.5;
    const [sx, sy] = [x + dx * along + nx * hv, y + dy * along + ny * hv];
    this.decking.steps(deck, sx, sy, nx, ny, lowest);
    this.keep(x, y, deck.angle, hu + 4, hv + 6);
    const l = { deck, dx, dy, side, walk };
    this.landings.push(l);
    return l;
  }

  /** A deck that others keep clear of. */
  platform(x: number, y: number, angle: number, hu: number, hv: number): Deck {
    this.keep(x, y, angle, hu, hv);
    return this.decking.deck('platform', x, y, angle, hu, hv);
  }

  /** Whether a footprint keeps `gap` m from all that is laid. */
  clear(f: Footprint, gap: number): boolean {
    return !this.taken.some((t) => footprintsMeet(f, t.f, Math.max(gap, t.gap)));
  }
}

/** A house's platform before it is placed: its rectangle and its door, about the house's origin. */
export interface Stand {
  /** Along the house's u and v axes (m): the platform's extents, the front at `v0`. */
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** Where along u the main door is. */
  door: number;
}

export interface Placed {
  /** The house's origin and angle. */
  x: number;
  y: number;
  angle: number;
  /** Its walkway, the arc length its platform faces, and the side (1 left, −1 right). */
  walk: number;
  a: number;
  side: number;
  platform: Deck;
  gangway: Deck;
}

/** One side of one walkway as it fills up from the hall outward. */
interface Row {
  walk: number;
  side: number;
  /** The arc length reached, and which way it goes on. */
  at: number;
  way: 1 | -1;
  /** Counted to its distance (m), so that the rows do not fill in step. */
  late: number;
}

/**
 * Finds the houses their places: the free side of a walkway nearest to the hall takes the next.
 */
export class Rows {
  private readonly rows: Row[] = [];
  private readonly arc: number[][];

  constructor(
    private readonly l: PileLayout,
    private readonly wet: (x: number, y: number) => boolean,
    private readonly r: Rng,
  ) {
    this.arc = l.walks.map((w) => arcs(w.points));
    l.walks.forEach((w, walk) => {
      // The one from the shore fills up from its far end.
      const inward = w.kind === 'main';
      for (const side of [1, -1])
        this.rows.push({
          walk,
          side,
          at: inward ? w.to : w.from,
          way: inward ? -1 : 1,
          // The cross walkway lies farther off; some live there all the same.
          late: r.range(0, 45) - (w.kind === 'across' ? LAYOUT.before / 2 : 0),
        });
    });
  }

  /** How far from the hall a row has come. */
  private far(q: Row): number {
    const w = this.l.walks[q.walk]!;
    const o = onLine(w.points, this.arc[q.walk]!, q.at);
    return exact.hypot(o.x, o.y) + q.late;
  }

  private left(q: Row): boolean {
    const w = this.l.walks[q.walk]!;
    return q.at >= w.from && q.at <= w.to;
  }

  /** Lays a platform and its gangway for the next house, or null where no walkway has room. */
  place(s: Stand): Placed | null {
    const open = this.rows.filter((q) => this.left(q));
    open.sort((a, b) => this.far(a) - this.far(b) || a.walk - b.walk || b.side - a.side);
    for (const q of open) {
      const w = this.l.walks[q.walk]!;
      const start = q.at;
      const half = 0.5 * (s.u1 - s.u0);
      for (let k = 0; ; k++) {
        const a = start + q.way * (half + 1.5 * k);
        if (a < w.from + (q.way < 0 ? half : 0) || a > w.to - (q.way > 0 ? half : 0)) break;
        const o = onLine(w.points, this.arc[q.walk]!, a);
        const got = this.stand(s, q, w, o);
        if (!got) continue;
        q.at = a + q.way * (half + this.r.range(LAYOUT.apart[0], LAYOUT.apart[1]));
        return { ...got, walk: q.walk, a, side: q.side };
      }
    }
    return null;
  }

  private stand(
    s: Stand,
    q: Row,
    w: Walk,
    o: OnLine,
  ): Pick<Placed, 'x' | 'y' | 'angle' | 'platform' | 'gangway'> | null {
    const reach = this.r.range(LAYOUT.reach[0], LAYOUT.reach[1]);
    // v leads away from the walkway, u to the right of it; a house stands a little askew.
    const askew = this.r.range(-0.05, 0.05);
    const out = left([o.tx, o.ty]).map((c) => c * q.side) as V2;
    const [c, z] = [exact.cos(askew), exact.sin(askew)];
    const v: V2 = [out[0] * c - out[1] * z, out[0] * z + out[1] * c];
    const u: V2 = [v[1], -v[0]];
    const um = 0.5 * (s.u0 + s.u1);
    const deep = w.halfWidth + reach - s.v0;
    const x = o.x + v[0] * deep - u[0] * um;
    const y = o.y + v[1] * deep - u[1] * um;
    const angle = exact.atan2(u[1], u[0]);
    const at = (a: number, b: number): V2 => [x + u[0] * a + v[0] * b, y + u[1] * a + v[1] * b];
    const [px, py] = at(um, 0.5 * (s.v0 + s.v1));
    const hu = 0.5 * (s.u1 - s.u0);
    const hv = 0.5 * (s.v1 - s.v0);
    const f = footprint(px, py, angle, hu, hv);
    if (!this.l.clear(f, LAYOUT.reach[0] - 0.4)) return null;
    for (const i of [-1, 0, 1])
      for (const j of [-1, 0, 1])
        if (!this.wet(...at(um + i * hu, 0.5 * (s.v0 + s.v1) + j * hv))) return null;
    // Straight out from the door, over the platform's edge and on to the walkway.
    const lap = 0.3;
    const [gx, gy] = at(s.door, s.v0 + lap);
    let run = lap;
    const over = (d: number): number => {
      const [ex, ey] = at(s.door, s.v0 + lap - d);
      return Math.abs((ex - o.x) * out[0] + (ey - o.y) * out[1]);
    };
    while (run < 14 && over(run) > w.halfWidth - lap) run += 0.05;
    const [ex, ey] = at(s.door, s.v0 + lap - run);
    const platform = this.l.platform(px, py, angle, hu, hv);
    const gangway = this.l.decking.between('gangway', gx, gy, ex, ey, LAYOUT.gangway, false);
    return { x, y, angle, platform, gangway };
  }
}
