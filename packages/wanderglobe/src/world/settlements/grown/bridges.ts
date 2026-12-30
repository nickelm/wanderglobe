/**
 * A settlement's own bridges (WP-2.234): the deck its street runs over between two banks, with its
 * rails and what carries it, in the settlement's own way of building. A deck of planks on posts for
 * the timber packs, a walk of beaten earth between low walls over arches for the earthen one.
 *
 * Plain records in the settlement's plane (x east, y north, meters; z the height over the sphere)
 * and the readings of them that the harbor's decks have (`structures/piles.ts`): what is drawn at
 * each level (`bridgeParts`; an earthen one is a mesh of its own, `earthBridge.ts` in the renderer,
 * over the `openings` given here), what a body meets (`bridgeSolids`) and the height walked on
 * (`bridgeAt`). The bed is only read: piers stand on it, and nothing is filled (D-124).
 */
import * as exact from '../../../core/exact';
import { PILES } from '../../structures/piles';
import type { PileLevel, PileSolid, Timber } from '../../structures/piles';
import { footprint } from './lines';
import type { Footprint } from './lines';
import type { HeightAt } from './levels';

export type BridgeStyle = 'timber' | 'earth';

/** Proportions (m); the timbers' own sizes are the pile works' (`PILES`). */
export const BRIDGE = {
  /** How far the deck's underside clears the highest water, over a river and over a brook. */
  flood: 0.5,
  brook: 0.25,
  /** Water this wide carries boats, whose people want this much air over it. */
  boats: 16,
  air: 2.2,
  /** The steepest its deck climbs (rise over run). */
  grade: 0.14,
  /** The deck's own depth: planks on beams. */
  slab: 0.36,
  /** The widest a deck is (half); a cart and a walker pass. */
  half: { timber: 1.9, earth: 1.9 } as Record<BridgeStyle, number>,
  /** The longest way between two rows of what carries it. */
  bent: { timber: 6, earth: 6.4 } as Record<BridgeStyle, number>,
  /** A rail begins where the deck stands this high over the ground. */
  rail: 0.35,
  /** How far each end runs on into the ground, and how much it falls there. */
  toe: 1.6,
  dip: 0.4,
  /** An earthen bridge's low wall: height and thickness, and a pier's half length. */
  wall: 0.8,
  thick: 0.36,
  pier: 0.72,
  /** How far its buttresses stand out at the water. */
  out: 0.4,
} as const;

/** A row of what carries a bridge: where along it (m), and its foot's height. */
export interface Bent {
  at: number;
  foot: number;
}

export interface TownBridge {
  /** The street that runs over it: index into the plan's streets. */
  street: number;
  style: BridgeStyle;
  /** Its ends on the street's middle line, on the ground. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The deck's half width. */
  halfWidth: number;
  /** The deck's height at even steps from one end to the other. */
  z: number[];
  /** The highest water under it, and how much of its length lies over water: from, to (m). */
  water: number;
  wet: [number, number];
  bents: Bent[];
  /** Where its rails run: from, to (m along it). */
  rails: [number, number];
}

/** What a bridge's line asks of its deck, in meters along it from its first end. */
export interface Span {
  length: number;
  wet: [number, number];
  /** The highest water under it. */
  water: number;
  /** Whether that is open water, not only a brook's narrow bed. */
  river: boolean;
  /** The ground along it. */
  ground: (s: number) => number;
}

/** How many even steps a deck's profile has: short ones over a brook, whose camber is short too. */
export const stepsOf = (length: number): number =>
  Math.max(2, Math.round(length / (length < 14 ? 1.2 : 2.5)));

/** How far the deck's top stands over the water at its lowest. */
export const clearance = (river: boolean): number =>
  BRIDGE.slab + (river ? BRIDGE.flood : BRIDGE.brook);

/**
 * The deck's heights at even steps: over the flood wherever there is water, over the ground on the
 * banks, as high over the middle of a boats' river as its length allows, and never steeper than
 * `BRIDGE.grade` but where its two banks differ by more.
 */
export function deckProfile(s: Span): number[] {
  const n = stepsOf(s.length);
  const step = s.length / n;
  const [w0, w1] = s.wet;
  const ends = [s.ground(0), s.ground(s.length)] as const;
  const steep = Math.max(BRIDGE.grade, (1.15 * Math.abs(ends[1] - ends[0])) / s.length);
  // What each sample needs, and the ramps that lead up to it.
  const need: [number, number][] = [
    [0, ends[0]],
    [s.length, ends[1]],
  ];
  const low = s.water + clearance(s.river);
  need.push([w0, low], [w1, low]);
  for (let q = 1; q < s.length; q += 1) if (q < w0 || q > w1) need.push([q, s.ground(q) + 0.05]);
  const z: number[] = [];
  for (let k = 0; k <= n; k++) {
    const q = k * step;
    let h = ends[0] + ((ends[1] - ends[0]) * q) / s.length;
    if (q >= w0 && q <= w1) h = Math.max(h, low);
    for (const [at, v] of need) h = Math.max(h, v - steep * Math.abs(q - at));
    z.push(h);
  }
  // A camber: the crown a little up, or up for boats as far as the ramps reach.
  const wide = w1 - w0;
  const crown =
    s.river && wide >= BRIDGE.boats
      ? s.water + BRIDGE.air + BRIDGE.slab
      : Math.max(...z) + 0.02 * s.length;
  for (let k = 1; k < n; k++) {
    const q = k * step;
    const climb = Math.min(z[0]! + steep * q, z[n]! + steep * (s.length - q), crown);
    z[k] = Math.max(z[k]!, climb);
  }
  // Rounded over the breaks, no lower than the flood allows.
  const floor = z.map((_, k) => {
    const q = k * step;
    return q > w0 - 0.5 && q < w1 + 0.5 ? low : s.ground(q) + 0.05;
  });
  for (let pass = 0; pass < 2; pass++) {
    const was = z.slice();
    for (let k = 1; k < n; k++)
      z[k] = Math.max(floor[k]!, 0.5 * was[k]! + 0.25 * (was[k - 1]! + was[k + 1]!));
  }
  return z;
}

/** A bridge over a span between two points, whose deck heights `z` are given. */
export function raiseBridge(
  o: Pick<TownBridge, 'street' | 'style' | 'x0' | 'y0' | 'x1' | 'y1' | 'halfWidth' | 'z'>,
  s: Pick<Span, 'wet' | 'water'>,
  bed: HeightAt,
): TownBridge {
  const b: TownBridge = { ...o, water: s.water, wet: s.wet, bents: [], rails: [0, 0] };
  const { length, dx, dy } = lineOf(b);
  const at = (q: number, v = 0): number => bed(b.x0 + dx * q - dy * v, b.y0 + dy * q + dx * v);
  // The rows stand on the banks and evenly between them.
  const [a0, a1] = [Math.max(0.4, s.wet[0] - 0.5), Math.min(length - 0.4, s.wet[1] + 0.5)];
  const rows = Math.max(1, Math.ceil((a1 - a0) / BRIDGE.bent[b.style] - 0.01));
  for (let k = 0; k <= rows; k++) {
    const q = a0 + ((a1 - a0) * k) / rows;
    const low = Math.min(at(q), at(q, b.halfWidth), at(q, -b.halfWidth));
    // The patch's lattice is coarse: over water the bed lies deeper than it tells.
    const sunk = q > s.wet[0] && q < s.wet[1] ? Math.min(low, s.water - 1.2) : low;
    b.bents.push({ at: q, foot: sunk - PILES.foot });
  }
  // The rails begin where a fall would hurt.
  const n = Math.ceil(length / 0.25);
  const high = (k: number): boolean => {
    const q = (length * k) / n;
    if (q > s.wet[0] && q < s.wet[1]) return true;
    const z = deckHeight(b, q);
    return z - Math.min(at(q, b.halfWidth), at(q, -b.halfWidth)) > BRIDGE.rail;
  };
  let from = 0;
  let to = n;
  while (from < n && !high(from)) from++;
  while (to > from && !high(to)) to--;
  const pad = 0.6;
  b.rails = [
    Math.max(0.1, Math.min((length * from) / n, s.wet[0]) - pad),
    Math.min(length - 0.1, Math.max((length * to) / n, s.wet[1]) + pad),
  ];
  return b;
}

/** A bridge's length, its unit direction and its angle. */
export function lineOf(b: Pick<TownBridge, 'x0' | 'y0' | 'x1' | 'y1'>): {
  length: number;
  dx: number;
  dy: number;
  angle: number;
} {
  const [x, y] = [b.x1 - b.x0, b.y1 - b.y0];
  const length = exact.hypot(x, y);
  return { length, dx: x / length, dy: y / length, angle: exact.atan2(y, x) };
}

/** The deck's height `q` m along it. */
export function deckHeight(
  b: Pick<TownBridge, 'x0' | 'y0' | 'x1' | 'y1' | 'z'>,
  q: number,
): number {
  const n = b.z.length - 1;
  const f = Math.max(0, Math.min(n, (q / lineOf(b).length) * n));
  const k = Math.min(n - 1, Math.floor(f));
  return b.z[k]! + (b.z[k + 1]! - b.z[k]!) * (f - k);
}

/** The deck's height at a plan point; null off it. */
export function bridgeAt(b: TownBridge, x: number, y: number, grow = 0): number | null {
  const { length, dx, dy } = lineOf(b);
  const u = (x - b.x0) * dx + (y - b.y0) * dy;
  const v = (y - b.y0) * dx - (x - b.x0) * dy;
  if (u < -grow || u > length + grow || Math.abs(v) > b.halfWidth + grow) return null;
  return deckHeight(b, u);
}

/** The ground a bridge takes, with `end` m of its approaches at either end. */
export function bridgeGround(b: TownBridge, end = 0): Footprint {
  const { length, angle } = lineOf(b);
  const [x, y] = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  return footprint(x, y, angle, length / 2 + end, b.halfWidth);
}

// ---- What is drawn ------------------------------------------------------------------------------

/** One straight stretch along a bridge, sheared to its slope: from, to (m), and the tops there. */
interface Leg {
  a: number;
  b: number;
  za: number;
  zb: number;
}

/** The deck's stretches, each end run on into the ground. */
function legs(b: TownBridge): Leg[] {
  const { length } = lineOf(b);
  const n = b.z.length - 1;
  const { toe, dip } = BRIDGE;
  const out: Leg[] = [{ a: -toe, b: 0, za: b.z[0]! - dip, zb: b.z[0]! }];
  for (let k = 0; k < n; k++)
    out.push({ a: (length * k) / n, b: (length * (k + 1)) / n, za: b.z[k]!, zb: b.z[k + 1]! });
  out.push({ a: length, b: length + toe, za: b.z[n]!, zb: b.z[n]! - dip });
  return out;
}

/** The same between two places along it, following the deck. */
function legsOn(b: TownBridge, from: number, to: number): Leg[] {
  const out: Leg[] = [];
  for (const l of legs(b)) {
    const [a, c] = [Math.max(l.a, from), Math.min(l.b, to)];
    if (c - a < 0.02) continue;
    out.push({ a, b: c, za: deckHeight(b, a), zb: deckHeight(b, c) });
  }
  return out;
}

/** The timbers of a bridge of planks at a level of the pile works: near all, middle no small timber, far the masses. */
export function* bridgeParts(b: TownBridge, level: PileLevel): Generator<Timber> {
  if (b.style === 'earth') return;
  const { dx, dy, angle } = lineOf(b);
  const hv = b.halfWidth;
  const at = (q: number, v: number) => ({
    x: b.x0 + dx * q - dy * v,
    y: b.y0 + dy * q + dx * v,
  });
  /** A box along a leg at `v` across it, its top `up` over the deck. */
  const along = (
    l: Leg,
    v: number,
    up: number,
    deep: number,
    half: number,
    look: Timber['look'],
  ): Timber => ({
    look,
    ...at((l.a + l.b) / 2, v),
    z: (l.za + l.zb) / 2 + up - deep / 2,
    angle,
    grade: (l.zb - l.za) / (l.b - l.a),
    half: [(l.b - l.a) / 2, deep / 2, half],
  });
  const upright = (
    q: number,
    v: number,
    z0: number,
    z1: number,
    r: number,
    look: 'post' | 'pile',
  ): Timber => ({
    look,
    ...at(q, v),
    z: (z0 + z1) / 2,
    angle: look === 'pile' ? 0 : angle,
    grade: 0,
    half: [r, (z1 - z0) / 2, r],
  });
  const board = PILES.board;
  for (const l of legs(b)) {
    yield along(l, 0, 0, level === 2 ? BRIDGE.slab : board, hv, 'deck');
    if (level === 2) continue;
    // The beams the planks lie on.
    for (const v of level === 0 ? [-hv + 0.3, 0, hv - 0.3] : [-hv + 0.3, hv - 0.3])
      yield along(l, v, -board + 0.01, BRIDGE.slab - board, 0.12, 'beam');
  }
  const across = hv - 0.3;
  const under = (q: number): number => deckHeight(b, q) - BRIDGE.slab;
  for (const row of b.bents) {
    for (const v of [-across, across])
      yield upright(row.at, v, row.foot, under(row.at) + 0.05, PILES.pile, 'pile');
    if (level > 0) continue;
    const cross = (z0: number, z1: number, deep: number, thick: number): Timber => ({
      look: 'beam',
      ...at(row.at, 0),
      z: (z0 + z1) / 2,
      angle: angle + Math.PI / 2,
      grade: (z1 - z0) / (2 * across),
      half: [across + (z0 === z1 ? 0.35 : 0), deep, thick],
    });
    const top = under(row.at) - PILES.cap.depth / 2 + 0.02;
    yield cross(top, top, PILES.cap.depth / 2, PILES.cap.half);
    // Braces from pile to pile where they stand tall.
    const low = Math.max(row.foot + PILES.foot, b.water - 0.4);
    if (top - low > 1.1) {
      yield cross(low, top - 0.1, 0.07, 0.05);
      yield cross(top - 0.1, low, 0.07, 0.05);
    }
  }
  if (level === 2) return;
  const [r0, r1] = b.rails;
  for (const side of [-1, 1]) {
    const v = side * (hv - PILES.post - 0.03);
    for (const l of legsOn(b, r0, r1)) {
      yield along(l, v, PILES.rail, 0.1, 0.06, 'beam');
      if (level === 0) yield along(l, v, 0.6 * PILES.rail, 0.1, 0.03, 'beam');
    }
    const n = Math.max(1, Math.ceil((r1 - r0) / PILES.bay - 0.05));
    for (let i = 0; i <= n; i++) {
      const q = r0 + PILES.post + ((r1 - r0 - 2 * PILES.post) * i) / n;
      const z = deckHeight(b, q);
      const end = i === 0 || i === n;
      yield upright(q, v, z - 0.45, z + PILES.rail + (end ? 0.22 : 0.02), end ? 0.1 : 0.07, 'post');
    }
  }
}

// ---- An earthen bridge's arches -----------------------------------------------------------------

/** The air between two piers: from and to (m along the bridge), where its arch springs and its rise. */
export interface Opening {
  from: number;
  to: number;
  spring: number;
  rise: number;
}

/** Half an earthen pier's length along its bridge: less where the next stands close, over a brook. */
export function pierHalf(b: TownBridge, k: number): number {
  const at = b.bents.map((row) => row.at);
  const near = Math.min(at[k]! - (at[k - 1] ?? -Infinity), (at[k + 1] ?? Infinity) - at[k]!);
  return Math.min(BRIDGE.pier, 0.2 * near);
}

/** Whether an earthen pier has a buttress on each side: not where the wall's end post stands by it. */
export function buttressed(b: TownBridge, k: number): boolean {
  const at = b.bents[k]!.at;
  return Math.min(at - b.rails[0], b.rails[1] - at) >= 1.8;
}

/** The arches of an earthen bridge, as high as its deck lets them be, half round at the most. */
export function openings(b: TownBridge): Opening[] {
  const out: Opening[] = [];
  for (let k = 0; k + 1 < b.bents.length; k++) {
    const from = b.bents[k]!.at + pierHalf(b, k);
    const to = b.bents[k + 1]!.at - pierHalf(b, k + 1);
    if (to - from < 0.6) continue;
    const half = (to - from) / 2;
    const low = b.water - 0.15;
    let rise = Infinity;
    for (let i = 1; i < 24; i++) {
      const t = i / 12 - 1;
      const room = deckHeight(b, from + half * (1 + t)) - BRIDGE.slab - low;
      rise = Math.min(rise, room / Math.sqrt(1 - t * t));
    }
    if (rise < 0.1) continue;
    const round = Math.min(rise, half);
    out.push({ from, to, spring: low + rise - round, rise: round });
  }
  return out;
}

// ---- What a body meets --------------------------------------------------------------------------

/** The solids of a bridge: its deck carries, its rails and what stands under it stop. */
export function bridgeSolids(b: TownBridge): PileSolid[] {
  const { dx, dy, angle } = lineOf(b);
  const out: PileSolid[] = [];
  const earth = b.style === 'earth';
  const put = (
    what: string,
    cls: PileSolid['cls'],
    l: Leg,
    v: number,
    half: number,
    under: number,
    over: number,
    open: boolean,
  ): void => {
    const q = (l.a + l.b) / 2;
    const z = (l.za + l.zb) / 2;
    out.push({
      what,
      cls,
      x: b.x0 + dx * q - dy * v,
      y: b.y0 + dy * q + dx * v,
      angle,
      // Pieces lap, so that no body finds the seam.
      halfLength: (l.b - l.a) / 2 + 0.02,
      halfWidth: half,
      radius: 0,
      base: z - under,
      top: z + over,
      grade: (l.zb - l.za) / (l.b - l.a),
      open,
    });
  };
  for (const l of legs(b)) put('bridge', 'step', l, 0, b.halfWidth, BRIDGE.slab, 0, false);
  const [half, top] = earth
    ? [BRIDGE.thick / 2 + 0.03, BRIDGE.wall]
    : [PILES.post, PILES.rail as number];
  for (const side of [-1, 1])
    for (const l of legsOn(b, ...b.rails))
      put(
        earth ? 'parapet' : 'rail',
        'block',
        l,
        side * (b.halfWidth - half),
        half,
        0,
        top,
        !earth,
      );
  for (const [k, row] of b.bents.entries()) {
    const top = deckHeight(b, row.at) - BRIDGE.slab;
    const pile = (v: number, r: number): void => {
      out.push({
        what: earth ? 'pier' : 'pile',
        cls: 'block',
        x: b.x0 + dx * row.at - dy * v,
        y: b.y0 + dy * row.at + dx * v,
        angle,
        halfLength: earth ? pierHalf(b, k) : 0,
        halfWidth: earth ? b.halfWidth + (buttressed(b, k) ? BRIDGE.out : 0) : 0,
        radius: earth ? 0 : r,
        base: row.foot,
        top,
        grade: 0,
        open: false,
      });
    };
    if (earth) pile(0, 0);
    else for (const v of [0.3 - b.halfWidth, b.halfWidth - 0.3]) pile(v, PILES.pile * 1.1);
  }
  if (!earth) return out;
  // Between its piers' arches a body stoops into a haunch, and the banks' ends are whole.
  const fill = (from: number, to: number, base: number, top: number): void => {
    if (to - from < 0.05 || top - base < 0.05) return;
    const q = (from + to) / 2;
    out.push({
      what: 'pier',
      cls: 'block',
      x: b.x0 + dx * q,
      y: b.y0 + dy * q,
      angle,
      halfLength: (to - from) / 2,
      halfWidth: b.halfWidth,
      radius: 0,
      base,
      top,
      grade: 0,
      open: false,
    });
  };
  const under = (q: number, r: number): number =>
    Math.min(deckHeight(b, q), deckHeight(b, r)) - BRIDGE.slab;
  for (const o of openings(b)) {
    const reach = 0.14 * (o.to - o.from);
    // The arch's height at a haunch's far edge.
    const base = o.spring + 0.69 * o.rise;
    fill(o.from, o.from + reach, base, under(o.from, o.from + reach));
    fill(o.to - reach, o.to, base, under(o.to - reach, o.to));
  }
  const { length } = lineOf(b);
  const [first, last] = [b.bents[0]!, b.bents.at(-1)!];
  fill(0, first.at, first.foot, under(0, first.at));
  fill(last.at, length, last.foot, under(last.at, length));
  return out;
}
