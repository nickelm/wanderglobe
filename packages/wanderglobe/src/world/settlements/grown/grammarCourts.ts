/**
 * The blocks of a flat-roofed house (P-069, WP-2.209): rooms round an open court behind a wall and
 * a gate, upper stories set back behind a terrace, a stair outside up to it, and domes. All of it
 * is cut out of the record's own rectangle, as `grammarMasses.ts` cuts a lean-to, and asked for by
 * the pack's rules alone.
 */
import type { Rng } from '../../../core/rng';
import {
  mass,
  rectOf,
  type LeanTo,
  type Mass,
  type Rect,
  type Side,
  type SideUse,
} from './grammarMasses';
import type { HouseRule, Range, WallKind } from './stylePack';
import type { House } from './types';

/** The court wall's outer face inside the house's own, and its thickness (m). */
export const COURT_LINE = 0.3;
export const COURT_THICK = 0.36;
/** A court wall's full height (m). */
export const COURT_HIGH = 2.1;

/** An open court: its ground from wall face to wall face, side rooms not taken off. */
export interface Court extends Rect {
  /** Its floor under the rooms' (m). */
  floor: number;
  /** Its walls: a side, and from where to where along x or z (m). */
  walls: { side: Side; from: number; to: number; corner: [boolean, boolean] }[];
  /** Where the gate stands along the front wall (x). */
  gate: number;
  /** What one enters by: a gate with leaves, an arch without, or a plain gap between round ends. */
  way: 'gate' | 'arch' | 'gap';
  /** The height of its walls (m), and whether a low sill crosses the gap. */
  high: number;
  sill: boolean;
}

/** A ladder behind a house, on the ground the grammar left free for it. */
export interface YardLadder {
  mass: number;
  side: Side;
  /** Along that side (m). */
  at: number;
}

/** A straight stair outside against a wall, up to the terrace over that wall. */
export interface Stair {
  /** The block it leads up to, by `massesOf`, and the side of it that the stair stands on. */
  mass: number;
  side: Side;
  /** Along that side (x or z): where the lowest step begins and where the landing ends (m). */
  foot: number;
  head: number;
  /** From the ground at its foot up to the terrace (m), in so many risers. */
  y0: number;
  y1: number;
  risers: number;
}

export interface Dome {
  mass: number;
  x: number;
  z: number;
  /** Half its width (m). */
  radius: number;
}

export const STAIR = { width: 0.95, tread: 0.27, riser: 0.2, landing: 1 } as const;
/**
 * A pole ladder as a body walks it: `rise` and `run` a rung, the flat `sill` at its head, half the
 * `gap` in the parapet, the highest it goes (m). The kit's is `made` m high at the same `lean`.
 */
export const LADDER = {
  rise: 0.28,
  run: 0.12,
  sill: 0.25,
  gap: 0.52,
  most: 3.8,
  made: 3,
  lean: 0.12 / 0.28,
} as const;
/** The strip a stair takes off a house (m). */
const STRIP = 1;
/** The least width of a room's block, and of the open middle of a court (m). */
const ROOM = 2.9;
const MIDDLE = 4.6;
/** What a gate and what a door take of a wall (m). */
const BAY = 2.4;

export interface Heights {
  drop: number;
  front: number;
  stories: number;
  ground: WallKind;
  upper: WallKind;
  leanTo: LeanTo | null;
}

export interface Blocks {
  main: Mass;
  ranges: Mass[];
  court: Court | null;
  stair: Stair | null;
  ladder?: YardLadder;
  domes: Dome[];
  /** The rectangle all blocks stand in, a stair's strip taken off. */
  foot: Rect;
}

const within = (r: Range, u: number): number => r[0] + (r[1] - r[0]) * u;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const risersOf = (rise: number): number => Math.max(2, Math.ceil(rise / STAIR.riser - 1e-6));
const stairLength = (rise: number): number => (risersOf(rise) - 1) * STAIR.tread + STAIR.landing;

/**
 * Decides the blocks. `court` is known at once, so that nothing else is cut from a house that has
 * one; `blocks` lays them out in what a lean-to has left of the rectangle.
 */
export function terraced(
  house: House,
  rule: HouseRule,
  foot: Readonly<Rect>,
  r: Rng,
): { court: boolean; blocks: (foot: Rect, h: Heights) => Blocks } {
  // Every draw is made, so that one feature does not move another.
  const u = Array.from({ length: 16 }, () => r.nextFloat());
  const wide = foot.x1 - foot.x0;
  const deep = foot.z1 - foot.z0;
  const c = rule.court;
  const court = !!c && u[0]! < c.chance && wide >= 2 * ROOM + 2 && deep >= ROOM + 5.4;
  return {
    court,
    blocks: (f, h) => (court ? courted(house, rule, f, h, u) : block(house, rule, f, h, u)),
  };
}

const sidesOf = (house: House, foot: Rect, at: Rect): Record<Side, SideUse> => ({
  front: 'free',
  back: 'free',
  left: house.partyLeft && at.x0 <= foot.x0 + 0.01 ? 'party' : 'free',
  right: house.partyRight && at.x1 >= foot.x1 - 0.01 ? 'party' : 'free',
});

/** Rooms behind, along the sides, and a wall with a gate before the open middle. */
function courted(
  house: House,
  rule: HouseRule,
  foot: Rect,
  h: Heights,
  u: readonly number[],
): Blocks {
  const c = rule.court!;
  const wide = foot.x1 - foot.x0;
  const deep = foot.z1 - foot.z0;
  const make = (role: Mass['role'], at: Rect, stories: number): Mass =>
    mass(role, at, stories, rule, 'x', sidesOf(house, foot, at), 0, h.ground, h.upper);
  const back = clamp(within(c.back, u[1]!), ROOM, deep - 5.4);
  const main = make('main', { ...foot, z1: foot.z0 + back }, h.stories);
  const most = Math.min(2, Math.floor((wide - MIDDLE) / ROOM));
  const count = Math.min(most, Math.round(within(c.sides, u[2]!)));
  const room = count ? (wide - MIDDLE) / count : 0;
  const apart = u[3]! < c.apart && deep - back > 6.6 ? 1.4 : 0;
  const ranges: Mass[] = [];
  const order: Side[] = u[4]! < 0.5 ? ['left', 'right'] : ['right', 'left'];
  order.slice(0, count).forEach((side, i) => {
    const w = clamp(within(c.side, u[5 + i]!), ROOM, room);
    const z0 = foot.z0 + back + apart;
    // One in two reaches the street; the other leaves the corner to the court.
    const short = u[7 + i]! < 0.5 ? 0 : (foot.z1 - z0) * 0.32;
    const z1 = foot.z1 - (foot.z1 - z0 - short < 3.2 ? 0 : short);
    ranges.push(
      make(
        'range',
        side === 'left'
          ? { x0: foot.x0, x1: foot.x0 + w, z0, z1 }
          : { x0: foot.x1 - w, x1: foot.x1, z0, z1 },
        1,
      ),
    );
  });
  const floor = -Math.min(h.front, 0.16);
  const court: Court = {
    ...close(foot, main, ranges, floor, u[9]!),
    ...wayIn(house, rule, u[13]!, u[14]!, u[15]!),
  };
  const stair = u[10]! < (rule.stair ?? 0) ? inCourt(main, ranges, floor, foot.z1) : null;
  const all = [main, ...ranges];
  return { main, ranges, court, stair, domes: domesOf(rule, all, stair, u), foot };
}

/** What one enters a court by: the poorer the house, the plainer. */
function wayIn(
  house: House,
  rule: HouseRule,
  u: number,
  low: number,
  sill: number,
): Pick<Court, 'way' | 'high' | 'sill'> {
  const c = rule.court!;
  const poor = 1.35 - 0.7 * house.wealth;
  const open = Math.min(0.95, (c.open ?? 0) * poor);
  // A sign and a lamp want a gate to hang on.
  const gap = !rule.extras.includes('sign') && u < open * 0.62;
  const way = gap ? 'gap' : u < open ? 'arch' : 'gate';
  const high = way === 'gap' && low < (c.low ?? 0) * poor ? 1.05 + 0.3 * sill : COURT_HIGH;
  return { way, high, sill: sill < 0.45 };
}

/** The court's walls where no block closes it, and its gate. */
function close(
  foot: Rect,
  main: Mass,
  ranges: Mass[],
  floor: number,
  u: number,
): Omit<Court, 'way' | 'high' | 'sill'> {
  const z0 = rectOf(main).z1;
  const line = { x0: foot.x0 + COURT_LINE, x1: foot.x1 - COURT_LINE, z1: foot.z1 - COURT_LINE };
  const walls: Court['walls'] = [];
  const ends: [number, number] = [line.x0, line.x1];
  const corner: [boolean, boolean] = [true, true];
  (['left', 'right'] as const).forEach((side, i) => {
    const m = ranges.find((q) =>
      side === 'left' ? rectOf(q).x0 === foot.x0 : rectOf(q).x1 === foot.x1,
    );
    const r = m ? rectOf(m) : null;
    if (r && r.z0 > z0 + 0.1) walls.push({ side, from: z0, to: r.z0, corner: [false, false] });
    if (r && r.z1 > line.z1) {
      ends[i] = side === 'left' ? r.x1 : r.x0;
      corner[i] = false;
    } else walls.push({ side, from: r ? r.z1 : z0, to: line.z1, corner: [false, true] });
  });
  walls.push({ side: 'front', from: ends[0], to: ends[1], corner });
  const half = BAY / 2 + 0.3;
  // A side room that stops short of the street keeps clear of the way in through the gate.
  let [low, high] = [ends[0] + half, ends[1] - half];
  for (const r of ranges.map(rectOf)) {
    if (line.z1 - r.z1 > 2.8) continue;
    if (r.x0 === foot.x0) low = Math.max(low, r.x1 + 1.05);
    else high = Math.min(high, r.x0 - 1.05);
  }
  const gate = clamp(ends[0] + (ends[1] - ends[0]) * (0.36 + 0.28 * u), low, Math.max(low, high));
  return { x0: foot.x0, x1: foot.x1, z0, z1: foot.z1, floor, walls, gate };
}

/** A stair on a court's side of a block one story high, that leaves room for a door beside it. */
function inCourt(main: Mass, ranges: Mass[], floor: number, street: number): Stair | null {
  for (let i = 0; i < ranges.length; i++) {
    const m = ranges[i]!;
    const r = rectOf(m);
    const rise = m.eaves - floor;
    const long = stairLength(rise);
    // Room to step on to it before the court's wall.
    if (Math.min(r.z1, street - COURT_LINE - COURT_THICK) - r.z0 < long + 1.4) continue;
    const side: Side = r.x0 < rectOf(main).x0 + 0.01 ? 'right' : 'left';
    // Its head is by the rooms behind, whose roof may go on from there.
    const head = r.z0 + 0.45;
    return {
      mass: 1 + i,
      side,
      foot: head + long,
      head,
      y0: floor,
      y1: m.eaves,
      risers: risersOf(rise),
    };
  }
  if (main.levels.length > 1) return null;
  const long = stairLength(main.eaves - floor);
  const r = rectOf(main);
  const from = Math.max(
    r.x0,
    ...ranges.filter((q) => rectOf(q).x0 === r.x0).map((q) => rectOf(q).x1),
  );
  const to = Math.min(
    r.x1,
    ...ranges.filter((q) => rectOf(q).x1 === r.x1).map((q) => rectOf(q).x0),
  );
  if (to - from < long + BAY + 0.9) return null;
  const head = from + 0.45;
  return {
    mass: 0,
    side: 'front',
    foot: head + long,
    head,
    y0: floor,
    y1: main.eaves,
    risers: risersOf(main.eaves - floor),
  };
}

/** One block, or a high one beside a low one with a terrace, and a stair behind or at an end. */
function block(
  house: House,
  rule: HouseRule,
  foot: Rect,
  h: Heights,
  u: readonly number[],
): Blocks {
  const make = (role: Mass['role'], at: Rect, stories: number): Mass =>
    mass(role, at, stories, rule, 'x', sidesOf(house, foot, at), 0, h.ground, h.upper);
  const wide = foot.x1 - foot.x0;
  const s = rule.setback;
  const lower = !!s && h.stories > 1 && u[1]! < s.chance && wide >= 7.4;
  const right = house.partyLeft !== house.partyRight ? house.partyLeft : u[2]! < 0.5;
  const open = h.stories === 1 || lower;
  const rise = rule.ground + h.drop;
  let stair: Omit<Stair, 'mass'> | null = null;
  // On falling ground the foot of a stair would hang over it or lie buried.
  if (open && !h.leanTo && u[3]! < (rule.stair ?? 0) && h.drop - h.front < 0.5) {
    const long = stairLength(rise);
    const steps = { y0: -h.drop, y1: rule.ground, risers: risersOf(rise) };
    const end: Side = right ? 'right' : 'left';
    const free = end === 'right' ? !house.partyRight : !house.partyLeft;
    const d = foot.z1 - foot.z0;
    if (free && wide >= 6.4 && d >= long + 0.7 && u[4]! < 0.6) {
      if (right) foot.x1 -= STRIP;
      else foot.x0 += STRIP;
      stair = { side: end, foot: foot.z1 - 0.25, head: foot.z1 - 0.25 - long, ...steps };
    } else if (!house.shutBack && d >= 5.6 && wide >= long + 0.8) {
      foot.z0 += STRIP;
      const head = right ? foot.x1 - 0.45 : foot.x0 + 0.45;
      stair = { side: 'back', foot: head + (right ? -long : long), head, ...steps };
    }
  }
  // A ladder behind it does for a house with no room, or no means, for a stair.
  const rungs = Math.ceil(rise / LADDER.rise) * LADDER.run + LADDER.sill;
  const ladder =
    open &&
    !house.shutBack &&
    !stair &&
    !h.leanTo &&
    rise <= LADDER.most &&
    h.drop - h.front < 0.5 &&
    foot.z1 - foot.z0 >= rungs + 4.4 &&
    u[13]! < (rule.ladder ?? 0);
  if (ladder) foot.z0 += rungs + 0.1;
  const ranges: Mass[] = [];
  const at = { ...foot };
  if (lower) {
    const w = clamp((foot.x1 - foot.x0) * within(s.share, u[5]!), 2.8, foot.x1 - foot.x0 - 4.2);
    if (right) at.x1 -= w;
    else at.x0 += w;
    ranges.push(make('range', right ? { ...foot, x0: at.x1 } : { ...foot, x1: at.x0 }, 1));
  }
  const main = make('main', at, h.stories);
  const all = [main, ...ranges];
  const up: Stair | null = stair && { mass: lower ? 1 : 0, ...stair };
  const blocks = { main, ranges, court: null, stair: up, foot };
  if (!ladder) return { ...blocks, domes: domesOf(rule, all, up, u) };
  const on = rectOf(all[lower ? 1 : 0]!);
  const spare = Math.max(0, on.x1 - on.x0 - 2.4);
  const yard = { mass: lower ? 1 : 0, side: 'back' as const, at: on.x0 + 1.2 + spare * u[14]! };
  return { ...blocks, ladder: yard, domes: [] };
}

/** A row of domes over each low block that no stair leads up to. */
function domesOf(rule: HouseRule, all: Mass[], stair: Stair | null, u: readonly number[]): Dome[] {
  const { domes: d } = rule;
  if (!d || u[11]! >= d.chance) return [];
  const out: Dome[] = [];
  all.forEach((m, i) => {
    if (m.levels.length > 1 || stair?.mass === i) return;
    const r = rectOf(m);
    const [w, l] = [r.x1 - r.x0, r.z1 - r.z0];
    const size = Math.min(within(d.size, u[12]!), Math.min(w, l) - 1.2);
    if (size < 2.2) return;
    const long = Math.max(w, l);
    const n = Math.max(1, Math.floor((long - 0.9) / (size + 0.45)));
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.5) / n - 0.5) * (long - 0.7);
      out.push({
        mass: i,
        x: (r.x0 + r.x1) / 2 + (w >= l ? a : 0),
        z: (r.z0 + r.z1) / 2 + (w >= l ? 0 : a),
        radius: size / 2,
      });
    }
  });
  return out;
}

/** A dome's height over the terrace, as the kit's is made: 1.75 m on a width of 4. */
export const domeHeight = (d: Dome): number => 0.875 * d.radius;

/**
 * The stretches of a block's side (along x or z) that no other block covers above height `y`.
 * Blocks touch along whole faces or not at all.
 */
export function bareStretches(
  all: readonly Mass[],
  m: Mass,
  side: Side,
  y: number,
): [number, number][] {
  const r = rectOf(m);
  const alongX = side === 'front' || side === 'back';
  let out: [number, number][] = [alongX ? [r.x0, r.x1] : [r.z0, r.z1]];
  for (const o of all) {
    if (o === m || o.eaves <= y + 0.05) continue;
    const q = rectOf(o);
    const gap =
      side === 'front'
        ? q.z0 - r.z1
        : side === 'back'
          ? r.z0 - q.z1
          : side === 'right'
            ? q.x0 - r.x1
            : r.x0 - q.x1;
    if (Math.abs(gap) > 0.02) continue;
    const [a, b] = alongX ? [q.x0, q.x1] : [q.z0, q.z1];
    out = out.flatMap(([c, d]): [number, number][] =>
      b <= c + 0.02 || a >= d - 0.02
        ? [[c, d]]
        : [
            [c, Math.min(d, a)],
            [Math.max(c, b), d],
          ],
    );
  }
  return out.filter(([c, d]) => d - c > 0.05);
}

/** Whether a block's corner toward (sx, sz) stands free of every other block above height `y`. */
export function bareCorner(
  all: readonly Mass[],
  m: Mass,
  sx: number,
  sz: number,
  y: number,
): boolean {
  const r = rectOf(m);
  const x = sx > 0 ? r.x1 : r.x0;
  const z = sz > 0 ? r.z1 : r.z0;
  const e = 0.05;
  return [
    [x + sx * e, z - sz * e],
    [x - sx * e, z + sz * e],
    [x + sx * e, z + sz * e],
  ].every(([a, b]) =>
    all.every((o) => {
      const q = rectOf(o);
      return o === m || o.eaves <= y + 0.05 || a! < q.x0 || a! > q.x1 || b! < q.z0 || b! > q.z1;
    }),
  );
}
