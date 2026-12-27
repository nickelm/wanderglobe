/**
 * Decks on piles (P-068): walkways, platforms and landings of planks that stand in the water, with
 * their rails, their ramps up from the shore and their steps down into the water. Plain records in
 * a settlement's plane (x east, y north, meters; z is the height over the sphere) and three
 * readings of them: how the parts are laid (`Decking`), the timbers that are drawn at each level
 * (`pileTimbers`) and the solids a body meets (`pileSolids`).
 *
 * Nothing here knows a settlement: a village over the water and a harbor's quay lay the same decks.
 * The bed is only read, never changed: piles are models that stand on it (D-124).
 *
 * - **Decks** are level rectangles. Two that meet lap over each other, a few centimeters apart in
 *   height (`DECK_STEP`), so neither a gap nor two faces in one plane is left between them.
 * - **Slopes** are ramps (planks, on land) and steps (treads, into the water). A body meets both as
 *   one sloped solid, so nothing in them is higher than a foot can go.
 * - **Rails** stand along the edges asked for, but where another deck or a slope joins on.
 */
import * as exact from '../../core/exact';
import type { SolidClass } from '../obstacles/solid';

/** Proportions (m). The bents and the rails follow the timber bridges' (`TIMBER`). */
export const PILES = {
  /** A deck's planks and joists, one box. */
  slab: 0.52,
  /** The beam across a bent's heads: half its width, and its depth under the slab. */
  cap: { half: 0.13, depth: 0.2 },
  /** The longest way between bents, and between the piles of one. */
  bent: 6,
  across: 5.4,
  /** A pile's radius, how far it stands in from the deck's edge, and how deep it goes. */
  pile: 0.17,
  inset: 0.4,
  foot: 1.5,
  /** The rail over the deck, its posts and their spacing, and the shortest one worth building. */
  rail: 1.05,
  post: 0.07,
  bay: 2.6,
  least: 1.1,
  /** Rise over run of the steps into the water and of the ramp from the land. */
  steps: 0.62,
  ramp: 0.2,
  /** One tread's rise. */
  riser: 0.24,
  /** A ramp's or the steps' own depth. */
  board: 0.16,
} as const;

/** How far one kind of deck lies over the last, so that laps have no two faces in one plane (m). */
export const DECK_STEP = 0.02;
/** The order of the kinds, from the lowest up. */
const LAP: Record<DeckKind, number> = { walk: 0, bend: 1, gangway: 2, platform: 3, landing: 3 };

export type DeckKind = 'walk' | 'bend' | 'gangway' | 'platform' | 'landing';

export interface Deck {
  kind: DeckKind;
  /** Its middle, the direction of its length (rad from east) and half sizes. */
  x: number;
  y: number;
  angle: number;
  halfLength: number;
  halfWidth: number;
  /** Its top. */
  z: number;
}

/** A sloped way from its foot to its head. */
export interface DeckSlope {
  kind: 'ramp' | 'steps';
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  halfWidth: number;
}

export interface Pile {
  x: number;
  y: number;
  /** Its foot, under the bed, and its head, in the slab. */
  foot: number;
  top: number;
}

/** A straight piece of timber between two points at one height: a cap or a railing's line. */
export interface Span {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** A cap's top, a railing's deck. */
  z: number;
}

/** A frame that nets dry on. */
export interface NetRack {
  x: number;
  y: number;
  z: number;
  /** Direction of its length. */
  angle: number;
}

export interface PileWork {
  decks: Deck[];
  slopes: DeckSlope[];
  piles: Pile[];
  caps: Span[];
  rails: Span[];
  racks: NetRack[];
  /** Cranes on a wharf (WP-2.201). */
  cranes?: Crane[];
  /** Short posts on a jetty's edge that boats are moored to: where each stands on its deck. */
  bollards?: { x: number; y: number; z: number }[];
}

/** A treadwheel crane: its post on the deck, its jib out over the water. */
export interface Crane {
  x: number;
  y: number;
  z: number;
  /** The jib's direction. */
  angle: number;
}

type Height = (x: number, y: number) => number;

/** A deck's frame: a plan point as along and across it (m). */
function within(d: Deck, x: number, y: number, grow = 0): boolean {
  const c = exact.cos(d.angle);
  const s = exact.sin(d.angle);
  const u = (x - d.x) * c + (y - d.y) * s;
  const v = -(x - d.x) * s + (y - d.y) * c;
  return Math.abs(u) <= d.halfLength + grow && Math.abs(v) <= d.halfWidth + grow;
}

/** The height of a slope at a plan point, null off it. */
function onSlope(q: DeckSlope, x: number, y: number, grow = 0): number | null {
  const dx = q.x1 - q.x0;
  const dy = q.y1 - q.y0;
  const l = exact.hypot(dx, dy);
  const u = ((x - q.x0) * dx + (y - q.y0) * dy) / l;
  const v = ((y - q.y0) * dx - (x - q.x0) * dy) / l;
  if (u < -grow || u > l + grow || Math.abs(v) > q.halfWidth + grow) return null;
  return q.z0 + ((q.z1 - q.z0) * Math.max(0, Math.min(l, u))) / l;
}

/** The highest deck or slope over a plan point, null where there is none. */
export function deckAt(
  w: Pick<PileWork, 'decks' | 'slopes'>,
  x: number,
  y: number,
  grow = 0,
): number | null {
  let z: number | null = null;
  for (const d of w.decks) if ((z === null || d.z > z) && within(d, x, y, grow)) z = d.z;
  for (const q of w.slopes) {
    const h = onSlope(q, x, y, grow);
    if (h !== null && (z === null || h > z)) z = h;
  }
  return z;
}

/** Lays decks on their piles over a bed. */
export class Decking {
  readonly work: PileWork = { decks: [], slopes: [], piles: [], caps: [], rails: [], racks: [] };

  /**
   * @param bed The ground's height, the sea bed's included.
   * @param top The lowest deck's top.
   */
  constructor(
    private readonly bed: Height,
    readonly top: number,
  ) {}

  /** The top of a kind of deck. */
  level(kind: DeckKind): number {
    return this.top + DECK_STEP * LAP[kind];
  }

  /** A deck with its bents. Without `piles` it hangs between the decks at its ends. */
  deck(
    kind: DeckKind,
    x: number,
    y: number,
    angle: number,
    halfLength: number,
    halfWidth: number,
    piles = true,
  ): Deck {
    const d = { kind, x, y, angle, halfLength, halfWidth, z: this.level(kind) };
    this.work.decks.push(d);
    if (piles) this.bents(d);
    return d;
  }

  /** A straight deck from one point to another. */
  between(
    kind: DeckKind,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    halfWidth: number,
    piles = true,
  ): Deck {
    const dx = x1 - x0;
    const dy = y1 - y0;
    return this.deck(
      kind,
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      exact.atan2(dy, dx),
      exact.hypot(dx, dy) / 2,
      halfWidth,
      piles,
    );
  }

  /** Rows of piles across a deck, each under its cap. */
  private bents(d: Deck): void {
    const { inset, bent, across } = PILES;
    const c = exact.cos(d.angle);
    const s = exact.sin(d.angle);
    const hu = Math.max(0, d.halfLength - inset);
    const hv = Math.max(0, d.halfWidth - inset);
    const rows = Math.max(1, Math.ceil((2 * hu) / bent - 0.01));
    const cols = Math.max(1, Math.ceil((2 * hv) / across - 0.01));
    const under = d.z - PILES.slab;
    for (let i = 0; i <= rows; i++) {
      const u = hu * ((2 * i) / rows - 1);
      const at = (v: number): [number, number] => [d.x + u * c - v * s, d.y + u * s + v * c];
      for (let j = 0; j <= cols; j++) {
        const [x, y] = at(hv * ((2 * j) / cols - 1));
        this.pile(x, y, d.z - 0.2);
      }
      const [x0, y0] = at(-hv - 0.3);
      const [x1, y1] = at(hv + 0.3);
      this.work.caps.push({ x0, y0, x1, y1, z: under });
    }
  }

  /** One pile, its foot well under the bed at it. */
  pile(x: number, y: number, top: number): void {
    this.work.piles.push({ x, y, top, foot: this.bed(x, y) - PILES.foot });
  }

  /**
   * Steps from a deck's edge at (x, y) down into the water along the unit direction (dx, dy): to
   * `lowest` (m), or into the bed where that lies higher.
   */
  steps(deck: Deck, x: number, y: number, dx: number, dy: number, lowest: number, half = 1): void {
    const z1 = deck.z - 0.005;
    let run = 0;
    let z0: number;
    do {
      run += 0.1;
      z0 = z1 - PILES.steps * run;
    } while (z0 > lowest && z0 > this.bed(x + dx * run, y + dy * run) - 0.15);
    // Its head lies in the deck's edge.
    const lap = 0.05;
    const q: DeckSlope = {
      kind: 'steps',
      x0: x + dx * run,
      y0: y + dy * run,
      z0,
      x1: x - dx * lap,
      y1: y - dy * lap,
      z1,
      halfWidth: half,
    };
    this.work.slopes.push(q);
    // Two short piles carry it halfway, where it stands over the bed.
    const m = 0.55 * run;
    const z = z1 - PILES.steps * m - 0.1;
    if (z - this.bed(x + dx * m, y + dy * m) > 0.3)
      for (const v of [-half + 0.1, half - 0.1])
        this.pile(x + dx * m - dy * v, y + dy * m + dx * v, z);
  }

  /** A ramp from a deck's edge at (x, y) down along (dx, dy) until it runs into the ground. */
  ramp(deck: Deck, x: number, y: number, dx: number, dy: number, half: number): DeckSlope {
    const z1 = deck.z - 0.005;
    let run = 0;
    let z0: number;
    // Buried deep enough that no coarser ground lies under its foot.
    do {
      run += 0.1;
      z0 = z1 - PILES.ramp * run;
    } while (run < 60 && z0 > this.bed(x + dx * run, y + dy * run) - 0.3);
    const q: DeckSlope = {
      kind: 'ramp',
      x0: x + dx * run,
      y0: y + dy * run,
      z0,
      x1: x - dx * 0.05,
      y1: y - dy * 0.05,
      z1,
      halfWidth: half,
    };
    this.work.slopes.push(q);
    return q;
  }

  /**
   * Rails round the decks of `kinds`, once everything is laid: along each edge but where another
   * deck or a slope lies beside it, and along the ramps where they stand off the ground.
   */
  rails(of: (d: Deck) => boolean): void {
    const { decks, slopes, rails } = this.work;
    for (const d of decks) {
      if (!of(d)) continue;
      const c = exact.cos(d.angle);
      const s = exact.sin(d.angle);
      const others = {
        decks: decks.filter(
          (o) =>
            o !== d &&
            exact.hypot(o.x - d.x, o.y - d.y) <
              1 + exact.hypot(o.halfLength, o.halfWidth) + exact.hypot(d.halfLength, d.halfWidth),
        ),
        slopes,
      };
      for (const [u0, v0, u1, v1] of [
        [-1, -1, 1, -1],
        [1, -1, 1, 1],
        [1, 1, -1, 1],
        [-1, 1, -1, -1],
      ] as const) {
        const at = (u: number, v: number, off: number): [number, number] => {
          const a = u * (d.halfLength + off);
          const b = v * (d.halfWidth + off);
          return [d.x + a * c - b * s, d.y + a * s + b * c];
        };
        const [ax, ay] = at(u0, v0, -PILES.post - 0.03);
        const [bx, by] = at(u1, v1, -PILES.post - 0.03);
        // Outward of the edge.
        const l = exact.hypot(bx - ax, by - ay);
        const [ox, oy] = [(0.25 * (by - ay)) / l, (-0.25 * (bx - ax)) / l];
        const n = Math.ceil(l / 0.1);
        let from = -1;
        for (let i = 0; i <= n + 1; i++) {
          const t = i / n;
          const x = ax + (bx - ax) * t;
          const y = ay + (by - ay) * t;
          const free =
            i <= n && deckAt(others, x + ox, y + oy) === null && deckAt(others, x, y) === null;
          if (free) {
            if (from < 0) from = i;
            continue;
          }
          if (from >= 0 && ((i - 1 - from) * l) / n >= PILES.least) {
            const p = (k: number): [number, number] => [
              ax + ((bx - ax) * k) / n,
              ay + ((by - ay) * k) / n,
            ];
            const [x0, y0] = p(from);
            const [x1, y1] = p(i - 1);
            rails.push({ x0, y0, x1, y1, z: d.z });
          }
          from = -1;
        }
      }
    }
  }
}

// ---- What is drawn ------------------------------------------------------------------------------

/** How a level of the timberwork is drawn, from the nearest out. */
export type PileLevel = 0 | 1 | 2;

/** One piece of timber: a box, sheared up its length by `grade` (rise over run). */
export interface Timber {
  /** `deck` has its planks across its length, a `beam`'s grain runs along it; a `pile` is round. */
  look: 'deck' | 'beam' | 'post' | 'pile' | 'net';
  x: number;
  y: number;
  z: number;
  /** The direction of its length (rad from east). */
  angle: number;
  grade: number;
  /** Half sizes along its length, up and across. */
  half: [number, number, number];
}

/**
 * The timbers of a work at a level. Near: everything. Middle: no caps, no lower rails, the steps a
 * plain slope. Far: the decks, the slopes and the piles, which every level has, so that nothing
 * floats at any distance.
 */
export function* pileTimbers(w: PileWork, level: PileLevel): Generator<Timber> {
  // From afar a deck is thinner than a pixel: there it takes in its caps and their shadow.
  const deep = level === 2 ? PILES.slab + 0.4 : PILES.slab;
  for (const d of w.decks)
    yield {
      look: 'deck',
      x: d.x,
      y: d.y,
      z: d.z - deep / 2,
      angle: d.angle,
      grade: 0,
      half: [d.halfLength, deep / 2, d.halfWidth],
    };
  for (const p of w.piles)
    yield {
      look: 'pile',
      x: p.x,
      y: p.y,
      z: (p.foot + p.top) / 2,
      angle: 0,
      grade: 0,
      half: [PILES.pile, (p.top - p.foot) / 2, PILES.pile],
    };
  for (const q of w.slopes) yield* slopeTimbers(q, level);
  for (const c of w.cranes ?? []) yield* craneTimbers(c, level);
  if (level === 2) return;
  for (const b of w.bollards ?? [])
    yield {
      look: 'post',
      x: b.x,
      y: b.y,
      z: b.z + BOLLARD.top / 2 - 0.1,
      angle: 0,
      grade: 0,
      half: [BOLLARD.half, BOLLARD.top / 2 + 0.1, BOLLARD.half],
    };
  const line = (r: Span, z: number, half: number, deep: number, look: Timber['look']): Timber => ({
    look,
    x: (r.x0 + r.x1) / 2,
    y: (r.y0 + r.y1) / 2,
    z,
    angle: exact.atan2(r.y1 - r.y0, r.x1 - r.x0),
    grade: 0,
    half: [exact.hypot(r.x1 - r.x0, r.y1 - r.y0) / 2, deep, half],
  });
  for (const r of w.rails) {
    yield line(r, r.z + PILES.rail - 0.04, 0.055, 0.045, 'beam');
    if (level === 0) yield line(r, r.z + 0.56 * PILES.rail, 0.03, 0.05, 'beam');
    const l = exact.hypot(r.x1 - r.x0, r.y1 - r.y0);
    const n = Math.max(1, Math.ceil(l / PILES.bay - 0.05));
    const h = PILES.rail + 0.35;
    for (let i = 0; i <= n; i++) {
      const t = (PILES.post + (l - 2 * PILES.post) * (i / n)) / l;
      yield {
        look: 'post',
        x: r.x0 + (r.x1 - r.x0) * t,
        y: r.y0 + (r.y1 - r.y0) * t,
        z: r.z - 0.3 + h / 2,
        angle: exact.atan2(r.y1 - r.y0, r.x1 - r.x0),
        grade: 0,
        half: [PILES.post, h / 2, PILES.post],
      };
    }
  }
  if (level === 0)
    for (const c of w.caps)
      yield line(c, c.z - PILES.cap.depth / 2 + 0.01, PILES.cap.half, PILES.cap.depth / 2, 'beam');
  for (const r of w.racks) yield* rackTimbers(r, level);
}

function* slopeTimbers(q: DeckSlope, level: PileLevel): Generator<Timber> {
  const l = exact.hypot(q.x1 - q.x0, q.y1 - q.y0);
  const [dx, dy] = [(q.x1 - q.x0) / l, (q.y1 - q.y0) / l];
  const angle = exact.atan2(dy, dx);
  const grade = (q.z1 - q.z0) / l;
  const middle = { x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2, z: (q.z0 + q.z1) / 2 };
  if (q.kind === 'ramp' || level > 0) {
    yield {
      look: 'deck',
      ...middle,
      z: middle.z - PILES.board / 2,
      angle,
      grade,
      half: [l / 2, PILES.board / 2, q.halfWidth],
    };
    return;
  }
  // Two strings, and a tread every riser between them, their edges on the solid's slope.
  for (const v of [-1, 1])
    yield {
      look: 'beam',
      x: middle.x - dy * v * (q.halfWidth - 0.05),
      y: middle.y + dx * v * (q.halfWidth - 0.05),
      z: middle.z - 0.13,
      angle,
      grade,
      half: [l / 2, 0.12, 0.05],
    };
  const n = Math.max(1, Math.floor((q.z1 - q.z0) / PILES.riser));
  const run = l / n;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    yield {
      look: 'beam',
      x: q.x0 + (q.x1 - q.x0) * t,
      y: q.y0 + (q.y1 - q.y0) * t,
      z: q.z0 + (q.z1 - q.z0) * t - 0.03,
      angle: angle + Math.PI / 2,
      grade: 0,
      half: [q.halfWidth - 0.1, 0.03, 0.42 * run],
    };
  }
}

/** A net rack's size: half its length, its height and its feet's spread (m). */
export const RACK = { half: 1.7, height: 1.85, spread: 0.5, top: 1.72, hem: 0.45 } as const;

/** Two trestles, a pole on them and a net over the pole. */
function* rackTimbers(r: NetRack, level: PileLevel): Generator<Timber> {
  const c = exact.cos(r.angle);
  const s = exact.sin(r.angle);
  const at = (u: number, v: number) => ({ x: r.x + u * c - v * s, y: r.y + u * s + v * c });
  for (const u of [-RACK.half + 0.15, RACK.half - 0.15])
    for (const side of [-1, 1])
      // A leg leans to the pole: a thin box sheared steeply along its short length.
      yield {
        look: 'beam',
        ...at(u, side * RACK.spread * 0.5),
        z: r.z + RACK.height / 2,
        angle: r.angle + Math.PI / 2,
        grade: (-side * RACK.height) / RACK.spread,
        half: [RACK.spread / 2 + 0.03, 0.12, 0.04],
      };
  yield {
    look: 'beam',
    x: r.x,
    y: r.y,
    z: r.z + RACK.top,
    angle: r.angle,
    grade: 0,
    half: [RACK.half, 0.045, 0.045],
  };
  if (level > 0) return;
  // The net's cords, slantwise both ways, hang a little off the pole on one side.
  const w = RACK.half - 0.3;
  const h = RACK.top - RACK.hem;
  const step = 0.3;
  for (const way of [-1, 1])
    for (let a = -w - h + step; a < w; a += step) {
      const u0 = Math.max(-w, a);
      const u1 = Math.min(w, a + h);
      if (u1 - u0 < 0.05) continue;
      const mid = (u0 + u1) / 2;
      yield {
        look: 'net',
        ...at(way * mid, 0.05 + 0.02 * way),
        z: r.z + RACK.hem + (mid - a),
        angle: r.angle,
        grade: way,
        half: [(u1 - u0) / 2, 0.012, 0.006],
      };
    }
}

/** A mooring post's half width, and its height over the deck (m). */
export const BOLLARD = { half: 0.11, top: 0.65 } as const;

/** A crane's sizes (m): its frame, the post over it, the jib, and the wheel men walk in. */
export const CRANE = {
  half: 1.1,
  frame: 2.7,
  post: 6.2,
  jib: 4.8,
  rise: 0.34,
  wheel: 1.15,
} as const;

/** Four legs under a cap, a post with its jib and stay, a treadwheel behind it, and the rope. */
function* craneTimbers(q: Crane, level: PileLevel): Generator<Timber> {
  const { half, frame, post, jib, rise, wheel } = CRANE;
  const c = exact.cos(q.angle);
  const s = exact.sin(q.angle);
  const at = (u: number, v: number) => ({ x: q.x + u * c - v * s, y: q.y + u * s + v * c });
  const upright = (u: number, v: number, z0: number, z1: number, r: number): Timber => ({
    look: 'post',
    ...at(u, v),
    z: q.z + (z0 + z1) / 2,
    angle: q.angle,
    grade: 0,
    half: [r, (z1 - z0) / 2, r],
  });
  const beam = (
    u0: number,
    u1: number,
    v: number,
    z0: number,
    z1: number,
    deep: number,
    thick: number,
  ): Timber => ({
    look: 'beam',
    ...at((u0 + u1) / 2, v),
    z: q.z + (z0 + z1) / 2,
    angle: q.angle,
    grade: (z1 - z0) / (u1 - u0),
    half: [(u1 - u0) / 2, deep, thick],
  });
  yield upright(0, 0, -0.1, post, 0.17);
  // The jib runs back over the post, where a stay holds it down.
  const top = post - 0.35;
  yield beam(-1.7, jib, 0, top - 1.7 * rise, top + jib * rise, 0.13, 0.11);
  yield beam(0.1, 2.9, 0, frame + 0.5, top + 2.9 * rise - 0.1, 0.1, 0.08);
  for (const u of [-half, half])
    for (const v of [-half, half]) yield upright(u, v, -0.1, frame, 0.1);
  for (const v of [-half, half]) yield beam(-half - 0.2, half + 0.2, v, frame, frame, 0.09, 0.1);
  if (level === 2) return;
  for (const u of [-half, half])
    yield {
      look: 'beam',
      ...at(u, 0),
      z: q.z + frame + 0.12,
      angle: q.angle + Math.PI / 2,
      grade: 0,
      half: [half + 0.2, 0.08, 0.1],
    };
  // The wheel: two rims of eight pieces, and the boards between them that feet turn it by.
  const hub = 1.35;
  for (const v of [-0.42, 0.42]) {
    const side = wheel * 0.7654 * 0.5;
    const flat = wheel * 0.9239;
    for (const w of [-1, 1]) {
      yield beam(-side, side, v, hub + w * flat, hub + w * flat, 0.07, 0.05);
      yield upright(w * flat, v, hub - side, hub + side, 0.06);
      for (const k of [-1, 1])
        yield beam(
          Math.min(w * side, w * flat),
          Math.max(w * side, w * flat),
          v,
          hub + (w < 0 ? k * side : k * flat),
          hub + (w < 0 ? k * flat : k * side),
          0.09,
          0.05,
        );
    }
    if (level === 0) yield beam(-flat, flat, v, hub, hub, 0.05, 0.04);
  }
  if (level === 0)
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * 2 * Math.PI;
      const m = wheel * 0.93;
      yield {
        look: 'beam',
        ...at(m * exact.cos(a), 0),
        z: q.z + hub + m * exact.sin(a),
        angle: q.angle + Math.PI / 2,
        grade: 0,
        half: [0.42, 0.03, 0.05],
      };
    }
  // The rope down from the jib's end, and the hook's block.
  const tip = top + jib * rise;
  yield upright(jib - 0.15, 0, tip - 3.4, tip, 0.025);
  yield upright(jib - 0.15, 0, tip - 3.8, tip - 3.4, 0.11);
}

// ---- What a body meets --------------------------------------------------------------------------

/** A solid of a work: a box, or a disc where it has a radius, sloped along its length by `grade`. */
export interface PileSolid {
  what: string;
  cls: SolidClass;
  x: number;
  y: number;
  angle: number;
  halfLength: number;
  halfWidth: number;
  radius: number;
  base: number;
  top: number;
  grade: number;
  /** Sight passes it: a railing, a net. */
  open: boolean;
}

/** A long deck is met in pieces of this length (m): a solid belongs to the ground under its middle. */
const PIECE = 12;

/**
 * What a body meets: decks it walks on and swims under, rails and piles that stop it, and slopes
 * that carry it from the water and from the land.
 */
export function pileSolids(w: PileWork): PileSolid[] {
  const out: PileSolid[] = [];
  const cut = (
    s: Omit<PileSolid, 'radius' | 'grade' | 'open'> & Partial<Pick<PileSolid, 'grade' | 'open'>>,
  ): void => {
    const n = Math.max(1, Math.ceil((2 * s.halfLength) / PIECE));
    const c = exact.cos(s.angle);
    const q = exact.sin(s.angle);
    const grade = s.grade ?? 0;
    for (let i = 0; i < n; i++) {
      const u = s.halfLength * ((2 * i + 1) / n - 1);
      out.push({
        open: false,
        ...s,
        radius: 0,
        grade,
        x: s.x + u * c,
        y: s.y + u * q,
        // Pieces lap, so that no body finds the seam.
        halfLength: s.halfLength / n + (n > 1 ? 0.02 : 0),
        base: s.base + grade * u,
        top: s.top + grade * u,
      });
    }
  };
  for (const d of w.decks)
    cut({
      what: 'deck',
      cls: 'step',
      x: d.x,
      y: d.y,
      angle: d.angle,
      halfLength: d.halfLength,
      halfWidth: d.halfWidth,
      base: d.z - PILES.slab,
      top: d.z,
    });
  for (const q of w.slopes) {
    const l = exact.hypot(q.x1 - q.x0, q.y1 - q.y0);
    const z = (q.z0 + q.z1) / 2;
    cut({
      what: q.kind === 'ramp' ? 'ramp' : 'steps',
      cls: 'step',
      x: (q.x0 + q.x1) / 2,
      y: (q.y0 + q.y1) / 2,
      angle: exact.atan2(q.y1 - q.y0, q.x1 - q.x0),
      halfLength: l / 2,
      halfWidth: q.halfWidth,
      base: z - PILES.board,
      top: z,
      grade: (q.z1 - q.z0) / l,
    });
  }
  for (const p of w.piles)
    out.push({
      what: 'pile',
      cls: 'block',
      x: p.x,
      y: p.y,
      angle: 0,
      halfLength: 0,
      halfWidth: 0,
      radius: PILES.pile * 1.1,
      base: p.foot,
      top: p.top,
      grade: 0,
      open: false,
    });
  for (const r of w.rails)
    cut({
      what: 'rail',
      cls: 'block',
      x: (r.x0 + r.x1) / 2,
      y: (r.y0 + r.y1) / 2,
      angle: exact.atan2(r.y1 - r.y0, r.x1 - r.x0),
      halfLength: exact.hypot(r.x1 - r.x0, r.y1 - r.y0) / 2,
      halfWidth: PILES.post,
      base: r.z,
      top: r.z + PILES.rail,
      open: true,
    });
  for (const b of w.bollards ?? [])
    out.push({
      what: 'bollard',
      cls: 'block',
      x: b.x,
      y: b.y,
      angle: 0,
      halfLength: 0,
      halfWidth: 0,
      radius: BOLLARD.half * 1.1,
      base: b.z,
      top: b.z + BOLLARD.top,
      grade: 0,
      open: true,
    });
  for (const c of w.cranes ?? [])
    cut({
      what: 'crane',
      cls: 'block',
      x: c.x,
      y: c.y,
      angle: c.angle,
      halfLength: CRANE.half + 0.1,
      halfWidth: CRANE.half + 0.1,
      base: c.z,
      top: c.z + CRANE.post,
      open: true,
    });
  for (const r of w.racks)
    cut({
      what: 'net rack',
      cls: 'block',
      x: r.x,
      y: r.y,
      angle: r.angle,
      halfLength: RACK.half,
      halfWidth: RACK.spread / 2,
      base: r.z,
      top: r.z + RACK.height,
      open: true,
    });
  return out;
}
