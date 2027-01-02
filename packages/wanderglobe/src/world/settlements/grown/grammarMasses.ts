/**
 * The masses of a house (P-065, stage 4): from a `House` record and its type's rule to the main
 * mass, its wing, a round bay and a lean-to, with their stories, roofs and free sides. Everything
 * is cut out of the record's own footprint, so that a house never leaves its plot but by its
 * eaves, its porch and its steps. The build frame is `composeTypes.ts`'s: z = −v, front at +z.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { raisedShape, type Raised } from './grammarRaised';
import { terraced, type Court, type Dome, type Stair, type YardLadder } from './grammarCourts';
import type { HouseRule, RoofMaterial, RoofRule, StylePack, WallKind } from './stylePack';
import type { House } from './types';

export type Side = 'front' | 'right' | 'back' | 'left';
export const SIDES: readonly Side[] = ['front', 'right', 'back', 'left'];
export type { WallKind };

/** A rectangle of the build frame (m). */
export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** One story: its walls' outer faces, its floor over the ground floor and its height (m). */
export interface Level extends Rect {
  y0: number;
  h: number;
  kind: WallKind;
}

/** What stands against a side: nothing, a neighbor's wall, or another mass of the same house. */
export type SideUse = 'free' | 'party' | 'joined';

export interface Mass {
  role: 'main' | 'wing' | 'range';
  levels: Level[];
  /** The ridge's direction; `a0`..`a1` are the gable walls' faces along it. */
  ridge: 'x' | 'z';
  sides: Record<Side, SideUse>;
  /** The wall heads and the ridge line over the floor (m). */
  eaves: number;
  top: number;
  /** Roof slope (rad). */
  pitch: number;
  /** Heights where the hips at the low and the high end start, or null for a plain gable. */
  hips: [number | null, number | null];
}

/** The half-round end of a mass. */
export interface RoundBay {
  side: Side;
  /** Its middle on the wall face, its radius, and its wall's height. */
  x: number;
  z: number;
  radius: number;
  height: number;
  /** How far it reaches out where that is less than its radius. */
  depth?: number;
}

/** A roofed lean-to against one side: along it from `from` to `to` (m, left to right). */
export interface LeanTo {
  side: Side;
  from: number;
  to: number;
  depth: number;
  height: number;
}

export interface Shape {
  main: Mass;
  wing: Mass | null;
  /** Further blocks of a flat-roofed house, each one story high (`grammarCourts.ts`). */
  ranges: Mass[];
  court: Court | null;
  /** The rectangle all blocks of a flat-roofed house stand in. */
  foot?: Rect;
  stair: Stair | null;
  /** The ladder on the strip left for it behind a house without a stair. */
  ladder?: YardLadder;
  domes: Dome[];
  /** On posts: its floor, its room and its roofs (`grammarRaised.ts`). */
  raised?: Raised;
  bay: RoundBay | null;
  /** The half-round ends of an oval house: its gables, closed by the roof itself (WP-2.267). */
  ends?: RoundBay[];
  leanTo: LeanTo | null;
  roof: { material: RoofMaterial; rule: RoofRule };
  /** From the floor down to the lowest ground, and to the ground at the front (m). */
  drop: number;
  front: number;
}

/** Every block of a house, the main one first. */
export const massesOf = (s: Shape): Mass[] => [s.main, ...(s.wing ? [s.wing] : []), ...s.ranges];

export const rectOf = (m: Mass): Rect => m.levels[m.levels.length - 1]!;

/** A weighted draw. */
export function weighted<T>(items: readonly T[], weight: (t: T) => number, r: Rng): T {
  const sum = items.reduce((s, t) => s + Math.max(0, weight(t)), 0);
  let at = r.nextFloat() * sum;
  for (const t of items) {
    at -= Math.max(0, weight(t));
    if (at < 0) return t;
  }
  return items[items.length - 1]!;
}

/** The roof's material by wealth: the first row whose limit the house does not pass. */
function roofOf(
  house: House,
  rule: HouseRule,
  pack: StylePack,
  r: Rng,
): { material: RoofMaterial; rule: RoofRule } {
  const w = Math.max(0, Math.min(1, house.wealth + r.range(-0.12, 0.12)));
  const row = rule.roof.find(([, to]) => w <= to) ?? rule.roof[rule.roof.length - 1]!;
  const material = house.stuff?.roof ?? row[0];
  return { material, rule: pack.roofs[material]! };
}

const OPPOSITE: Record<Side, Side> = {
  front: 'back',
  back: 'front',
  left: 'right',
  right: 'left',
};

/** The narrowest mass that may be left when a bay or a lean-to is cut from it (m). */
const LEAST = 4.4;

/** Cuts `by` meters off one side of a rectangle. */
function cut(r: Rect, side: Side, by: number): void {
  if (side === 'front') r.z1 -= by;
  else if (side === 'back') r.z0 += by;
  else if (side === 'right') r.x1 -= by;
  else r.x0 += by;
}

const sizeAlong = (r: Rect, side: Side): number =>
  side === 'front' || side === 'back' ? r.z1 - r.z0 : r.x1 - r.x0;
const sizeAcross = (r: Rect, side: Side): number =>
  side === 'front' || side === 'back' ? r.x1 - r.x0 : r.z1 - r.z0;

/** The house's masses. Pure in its record, the pack and the stream. */
export function shapeOf(house: House, rule: HouseRule, pack: StylePack, r: Rng): Shape {
  const roof = roofOf(house, rule, pack, r.fork('roof'));
  if (rule.raised) return raisedShape(house, rule, roof, r);
  const ridge = house.gableFront ? 'z' : 'x';
  const foot: Rect = {
    x0: -house.halfLength,
    x1: house.halfLength,
    z0: -house.halfWidth,
    z1: house.halfWidth,
  };
  const sides: Record<Side, SideUse> = {
    front: 'free',
    back: 'free',
    left: house.partyLeft ? 'party' : 'free',
    right: house.partyRight ? 'party' : 'free',
  };
  const wingAt = wingRect(house, ridge);
  if (wingAt) sides[wingAt.side] = 'joined';
  const ends: Side[] = ridge === 'x' ? ['left', 'right'] : ['back', 'front'];

  const rounds = rule.oval ? ovalEnds(house, foot, rule, ends, sides, r.fork('oval')) : [];
  const bay = rounds.length ? null : cutBay(foot, rule, ends, sides, wingAt, r.fork('bay'));
  const flat = roof.rule.terrace ? terraced(house, rule, foot, r.fork('court')) : null;
  const leanTo =
    bay || rounds.length || flat?.court
      ? null
      : cutLeanTo(house, foot, rule, ridge, ends, sides, wingAt, r.fork('lean-to'));

  const stories = Math.max(1, Math.round(house.stories));
  const kinds = r.fork('walls');
  const ground = house.stuff?.wall ?? weighted(rule.walls, (w) => w.weight, kinds).part;
  const upper = rule.upperWalls ? weighted(rule.upperWalls, (w) => w.weight, kinds).part : ground;
  if (flat) {
    const drop = Math.max(0.12, house.floorZ - house.lowZ);
    const front = frontOf(house, rule, drop);
    const height = { drop, front, stories, ground, upper, leanTo };
    return { ...flat.blocks(foot, height), leanTo, roof, drop, front, wing: null, bay: null };
  }
  const main = mass('main', foot, stories, rule, ridge, sides, roof.rule.pitch, ground, upper);
  jetty(main, rule, house);
  const wing = wingAt ? wingMass(main, wingAt, rule, ridge, roof.rule.pitch, ground, upper) : null;
  hips(main, wing, bay, leanTo, rule, ends, r.fork('hips'));

  const drop = Math.max(0.12, house.floorZ - house.lowZ);
  const front = frontOf(house, rule, drop);
  const none = { ranges: [], court: null, stair: null, domes: [] };
  const oval = rounds.length ? { ends: rounds } : {};
  return { main, wing, bay, leanTo, roof, drop, front, ...none, ...oval };
}

/** From the floor down to the ground before the door (m). */
export function frontOf(house: House, rule: HouseRule, drop: number): number {
  return Math.max(0, Math.min(drop, house.floorZ - (house.frontZ ?? house.floorZ - rule.plinth)));
}

/** The wing's rectangle and the side of the main mass it leaves from. */
function wingRect(house: House, ridge: 'x' | 'z'): (Rect & { side: Side }) | null {
  const w = house.wing;
  if (!w) return null;
  const cx = w.u;
  const cz = -w.v;
  if (ridge === 'x')
    return {
      x0: Math.max(-house.halfLength, cx - w.halfWidth),
      x1: Math.min(house.halfLength, cx + w.halfWidth),
      z0: cz - w.halfLength,
      z1: cz + w.halfLength,
      side: cz >= 0 ? 'front' : 'back',
    };
  return {
    x0: cx - w.halfLength,
    x1: cx + w.halfLength,
    z0: Math.max(-house.halfWidth, cz - w.halfWidth),
    z1: Math.min(house.halfWidth, cz + w.halfWidth),
    side: cx >= 0 ? 'right' : 'left',
  };
}

/** Whether the wing stands at the given end of the main mass, so that nothing may be cut there. */
function wingAtEnd(wing: Rect & { side: Side }, foot: Rect, end: Side): boolean {
  const c = [(wing.x0 + wing.x1) / 2, (wing.z0 + wing.z1) / 2] as const;
  if (end === 'left') return c[0] < (foot.x0 + foot.x1) / 2;
  if (end === 'right') return c[0] >= (foot.x0 + foot.x1) / 2;
  if (end === 'back') return c[1] < (foot.z0 + foot.z1) / 2;
  return c[1] >= (foot.z0 + foot.z1) / 2;
}

/** How deep a round end is as a share of half the house's width, on a short house at the least,
 * and what stays between them (m). */
const OVAL = { depth: 0.78, shallow: 0.55, least: 4.2 };

/**
 * Rounds off the free gables of a house. Its middle keeps its walls, its door and its rooms; each
 * gable stays as the wall behind its round end, blank and without a verge.
 */
function ovalEnds(
  house: House,
  foot: Rect,
  rule: HouseRule,
  ends: Side[],
  sides: Record<Side, SideUse>,
  r: Rng,
): RoundBay[] {
  if (!r.chance(rule.oval!) || house.wing || house.stories > 1.5) return [];
  // A door is in the front: a house that shows its gable to the street keeps that one.
  const free = ends.filter((s) => sides[s] === 'free' && s !== 'front');
  const radius = sizeAcross(foot, ends[0]!) / 2;
  const spare = sizeAlong(foot, ends[0]!) - OVAL.least;
  const each = (n: number) => Math.min(OVAL.depth * radius, spare / n);
  // Both ends where there is room, else one.
  while (free.length && each(free.length) < OVAL.shallow * radius)
    free.splice(r.int(free.length), 1);
  const depth = each(Math.max(1, free.length));
  return free.map((side) => {
    cut(foot, side, depth);
    sides[side] = 'party';
    const x = side === 'left' ? foot.x0 : side === 'right' ? foot.x1 : (foot.x0 + foot.x1) / 2;
    const z = side === 'back' ? foot.z0 : side === 'front' ? foot.z1 : (foot.z0 + foot.z1) / 2;
    return { side, x, z, radius, depth, height: rule.ground };
  });
}

function cutBay(
  foot: Rect,
  rule: HouseRule,
  ends: Side[],
  sides: Record<Side, SideUse>,
  wing: (Rect & { side: Side }) | null,
  r: Rng,
): RoundBay | null {
  const wanted = r.chance(rule.roundBay ?? 0);
  const first = r.int(2);
  if (!wanted) return null;
  for (const side of [ends[first]!, ends[1 - first]!]) {
    if (sides[side] !== 'free' || (wing && wingAtEnd(wing, foot, side))) continue;
    const radius = Math.min(3.6, sizeAcross(foot, side) / 2 - 0.9);
    if (radius < 2 || sizeAlong(foot, side) - radius < 1.35 * sizeAcross(foot, side)) continue;
    cut(foot, side, radius);
    const x = side === 'left' ? foot.x0 : side === 'right' ? foot.x1 : (foot.x0 + foot.x1) / 2;
    const z = side === 'back' ? foot.z0 : side === 'front' ? foot.z1 : (foot.z0 + foot.z1) / 2;
    return { side, x, z, radius, height: rule.ground };
  }
  return null;
}

/** A work bay's depth (m), the least of its length, and the front the door needs beside it. */
const BAY_DEPTH = 2.6;
const BAY_LEAST = 4.2;
const BESIDE_BAY = 2.9;

/** The bay on the street where a craftsman works in view, at one end of the front. */
function workBay(
  house: House,
  foot: Rect,
  rule: HouseRule,
  ridge: 'x' | 'z',
  sides: Record<Side, SideUse>,
  wing: (Rect & { side: Side }) | null,
  end: number,
): LeanTo | null {
  if (!rule.workBay || ridge !== 'x' || sides.front !== 'free' || wing) return null;
  // One steps from the street to the anvil, and from there to the floor.
  if (house.floorZ - (house.frontZ ?? house.floorZ - rule.plinth) > 0.9) return null;
  const wide = sizeAcross(foot, 'front');
  const long = Math.min(rule.workBay, wide - BESIDE_BAY);
  if (long < BAY_LEAST || sizeAlong(foot, 'front') - BAY_DEPTH < LEAST) return null;
  cut(foot, 'front', BAY_DEPTH);
  const from = end ? wide - long - 0.1 : 0.1;
  return { side: 'front', from, to: from + long, depth: BAY_DEPTH, height: rule.ground - 0.28 };
}

function cutLeanTo(
  house: House,
  foot: Rect,
  rule: HouseRule,
  ridge: 'x' | 'z',
  ends: Side[],
  sides: Record<Side, SideUse>,
  wing: (Rect & { side: Side }) | null,
  r: Rng,
): LeanTo | null {
  const wanted = r.chance(rule.leanTo);
  const depth = r.range(1.9, 2.4);
  const first = r.int(2);
  const back = r.chance(0.35);
  const open = workBay(house, foot, rule, ridge, sides, wing, first);
  if (open) return open;
  // On falling ground it would stand on stilts.
  if (!wanted || house.floorZ - house.lowZ > 1) return null;
  // Against a gable, or behind the house where it is deep enough; only a work bay is on the street.
  const behind: Side[] = ridge === 'x' ? ['back'] : [];
  const gables = [ends[first]!, ends[1 - first]!].filter((s) => s !== 'front');
  const flanks: Side[] = ridge === 'z' ? ['left', 'right'] : [];
  const order = back ? [...behind, ...gables, ...flanks] : [...gables, ...behind, ...flanks];
  for (const side of order) {
    if (sides[side] !== 'free' || (wing && wingAtEnd(wing, foot, side))) continue;
    if (wing && wing.side === side) continue;
    const alongRidge = ends.includes(side);
    const least = alongRidge ? Math.max(LEAST, sizeAcross(foot, side) * 0.95) : LEAST;
    if (sizeAlong(foot, side) - depth < least) continue;
    cut(foot, side, depth);
    const width = sizeAcross(foot, side);
    const margin = Math.min(0.35, width * 0.05);
    return {
      side,
      from: margin,
      to: width - margin,
      depth,
      height: Math.min(2.2, rule.ground - 0.28),
    };
  }
  return null;
}

export function mass(
  role: Mass['role'],
  foot: Rect,
  stories: number,
  rule: HouseRule,
  ridge: 'x' | 'z',
  sides: Record<Side, SideUse>,
  pitch: number,
  ground: WallKind,
  upper: WallKind,
): Mass {
  const levels: Level[] = [];
  let y = 0;
  for (let i = 0; i < stories; i++) {
    const h = i === 0 ? rule.ground : rule.upper;
    levels.push({ ...foot, y0: y, h, kind: i === 0 ? ground : upper });
    y += h;
  }
  const m: Mass = {
    role,
    levels,
    ridge,
    sides: { ...sides },
    eaves: y,
    top: y,
    pitch,
    hips: [null, null],
  };
  crown(m);
  return m;
}

/** Sets the ridge's height from the span and the pitch. */
function crown(m: Mass): void {
  const r = rectOf(m);
  const half = (m.ridge === 'x' ? r.z1 - r.z0 : r.x1 - r.x0) / 2;
  m.top = m.eaves + half * exact.tan(m.pitch);
}

/** Lets the upper stories lean out over the street. */
function jetty(m: Mass, rule: HouseRule, house: House): void {
  if (rule.jetty <= 0 || m.levels.length < 2 || m.sides.front !== 'free') return;
  if (house.state === 'burnt') return;
  for (const l of m.levels.slice(1)) l.z1 += rule.jetty;
  crown(m);
}

function wingMass(
  main: Mass,
  at: Rect & { side: Side },
  rule: HouseRule,
  ridge: 'x' | 'z',
  pitch: number,
  ground: WallKind,
  upper: WallKind,
): Mass | null {
  const r = main.levels[0]!;
  const foot: Rect = { x0: at.x0, x1: at.x1, z0: at.z0, z1: at.z1 };
  if (at.side === 'front') foot.z0 = r.z1;
  else if (at.side === 'back') foot.z1 = r.z0;
  else if (at.side === 'right') foot.x0 = r.x1;
  else foot.x1 = r.x0;
  if (ridge === 'x') {
    foot.x0 = Math.max(foot.x0, r.x0);
    foot.x1 = Math.min(foot.x1, r.x1);
  } else {
    foot.z0 = Math.max(foot.z0, r.z0);
    foot.z1 = Math.min(foot.z1, r.z1);
  }
  // A stub too short to roof is left out.
  if (foot.x1 - foot.x0 < 1.6 || foot.z1 - foot.z0 < 1.2) return null;
  const sides: Record<Side, SideUse> = { front: 'free', back: 'free', left: 'free', right: 'free' };
  sides[OPPOSITE[at.side]] = 'joined';
  const w = mass(
    'wing',
    foot,
    main.levels.length,
    rule,
    ridge === 'x' ? 'z' : 'x',
    sides,
    pitch,
    ground,
    upper,
  );
  // Its ridge stays under the main one, so that it dies into the main slope.
  if (w.top > main.top - 0.25) {
    const half = (w.ridge === 'x' ? foot.z1 - foot.z0 : foot.x1 - foot.x0) / 2;
    w.top = main.top - 0.25;
    w.pitch = exact.atan((w.top - w.eaves) / half);
  }
  return w;
}

/** Clips the tips of free gables. */
function hips(
  main: Mass,
  wing: Mass | null,
  bay: RoundBay | null,
  leanTo: LeanTo | null,
  rule: HouseRule,
  ends: Side[],
  r: Rng,
): void {
  const wanted = r.chance(rule.hip ?? 0);
  const share = r.range(0.45, 0.62);
  if (!wanted || main.pitch <= 0.05) return;
  const y = (m: Mass) => m.eaves + share * (m.top - m.eaves);
  const run = (m: Mass) => (m.top - y(m)) / exact.tan(HIP_PITCH);
  const box = rectOf(main);
  const length = main.ridge === 'x' ? box.x1 - box.x0 : box.z1 - box.z0;
  ends.forEach((side, i) => {
    if (main.sides[side] !== 'free' || bay?.side === side) return;
    if (run(main) * 2 > length * 0.7) return;
    main.hips[i as 0 | 1] = y(main);
  });
  void leanTo;
  if (wing) {
    const [lo, hi]: Side[] = wing.ridge === 'x' ? ['left', 'right'] : ['back', 'front'];
    if (wing.sides[lo!] === 'free') wing.hips[0] = y(wing);
    if (wing.sides[hi!] === 'free') wing.hips[1] = y(wing);
  }
}

/** The slope of a hipped gable's tip (rad). */
export const HIP_PITCH = 0.96;
