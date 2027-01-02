/**
 * Houses on their lots (P-065): what stands there, how large, which way its ridge runs, where its
 * walls touch the neighbors'. The front (−v) always looks at the street the lot lies on. Every
 * house keeps clear of the streets, the water, the wall and the other houses' eaves.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { LineSet, pointInPoly, SpatialHash } from '../geom';
import { packOn } from './guests';
import { footprint, footprintCorners, footprintsMeet } from './lines';
import { deepenLot, mergeLots } from './lots';
import type { Footprint } from './lines';
import { Land } from './net';
import { roomFor } from './services';
import { roomBefore } from './stylePack';
import type { HouseRule, StylePack } from './stylePack';
import { farmsteads, isSolid, mixRule, plotRule } from './town';
import type { Lot, Town } from './town';
import type { House, HouseType, RetainingRun, SettlementPast } from './types';

/** Sizes for a building type a pack leaves out. */
const PLAIN: Pick<
  HouseRule,
  'length' | 'width' | 'stories' | 'ridge' | 'wing' | 'plinth' | 'porch'
> = {
  porch: 'none',
  length: [7.2, 9.6],
  width: [5, 6],
  stories: [1, 1],
  ridge: 'along',
  wing: 0,
  plinth: 0.45,
};

export const ruleOf = (pack: StylePack, type: HouseType): typeof PLAIN =>
  pack.houses[type] ?? PLAIN;

/** A house while the plan is made: its record, its lot and its ground plan. */
export interface Draft {
  house: House;
  lot: Lot;
  /** The main mass, then the wing. */
  feet: Footprint[];
  /** Whether it is a barn or shed behind another house. */
  yard: boolean;
  /** The slope stands well over its floor (levels.ts). */
  buried?: boolean;
}

/** A uint32 drawn from a stream. */
const hash32 = (r: Rng): number => Math.floor(r.nextFloat() * 4294967296) >>> 0;

/** Clear ground between two houses' walls that do not touch (m): their eaves and a gutter. */
const EAVES = 1.15;
/** How far party walls may cross (m). */
const PARTY = 0.06;
/** Between a house and a street's edge, or a laid road's paving (m). */
const PAVING = 0.12;

/** Houses built wall to wall (WP-2.210), m and shares. */
const SOLID = {
  /** Between walls that do not touch; how far those in a row may run into each other. */
  gap: 0.05,
  over: 0.3,
  /** The narrowest court house; how much deeper than its rule one may be to fill its lot. */
  court: 10,
  deep: 1.25,
};

export class Built {
  readonly drafts: Draft[] = [];
  private readonly hash = new SpatialHash<{ f: Footprint; k: number; eaves: boolean }>(14);
  private readonly lines = new SpatialHash<[number, number, number, number]>(14);

  /** Between walls that do not touch, and how far party walls may cross (m). */
  private readonly gap: number;
  private readonly over: number;
  /** Houses of two packs stand here. */
  private readonly guests: boolean;
  /** The laid roads, each with the distance (m) from its middle that a house keeps. */
  private readonly laid: { line: LineSet; off: number }[];

  constructor(private readonly t: Town) {
    const solid = isSolid(t);
    this.gap = solid ? SOLID.gap : EAVES;
    this.over = solid ? SOLID.over : PARTY;
    this.guests = t.guests !== null;
    this.laid = (t.input.laid ?? []).map((q) => ({
      line: new LineSet([q], 40),
      off: q.half + PAVING,
    }));
  }

  /** Whether a footprint stands free: dry, off streets and the wall, clear of every other house. */
  clear(f: Footprint, party: ReadonlySet<number>, pack = this.t.pack, wet = false): boolean {
    // A roof with eaves wants its room whatever stands beside it.
    const eaves = !pack.massive;
    const over = eaves ? Math.min(this.over, PARTY) : this.over;
    // The other houses first: they are in the way most often, and are the quickest to ask.
    const r = exact.hypot(f.hu, f.hv) + 1 + Math.max(0, this.guests ? EAVES : this.gap);
    if (
      this.hash.near(f.x, f.y, r + 14, (o) =>
        footprintsMeet(
          f,
          o.f,
          party.has(o.k) ? -over : this.guests && (eaves || o.eaves) ? EAVES : this.gap,
        ),
      )
    )
      return false;
    const g = this.t.ground;
    const net = this.t.net;
    const nu = Math.max(1, Math.ceil(f.hu / 1.7));
    const nv = Math.max(1, Math.ceil(f.hv / 1.7));
    for (let i = -nu; i <= nu; i++)
      for (let j = -nv; j <= nv; j++) {
        const u = (i / nu) * f.hu;
        const v = (j / nv) * f.hv;
        const x = f.x + u * f.ux - v * f.uy;
        const y = f.y + u * f.uy + v * f.ux;
        const l = net.at(x, y);
        if (l === Land.Band || l === Land.Open) return false;
        // A mill stands at its bank, which the lattice is too coarse for (`berth`).
        if (!wet && (l === Land.Brook || g.water(x, y) || g.brook(x, y) < 0.8)) return false;
        // The raster is coarse, and tying the streets together moved some a little off their cells.
        const edge = Math.abs(i) === nu || Math.abs(j) === nv;
        if ((edge || l === Land.Street) && net.onStreet(x, y, PAVING)) return false;
        if (edge && this.laid.some((q) => q.line.nearest(x, y, q.off).d < q.off)) return false;
      }
    return !this.onLine(f);
  }

  /** Keeps later buildings off a line. */
  fence(line: readonly number[]): void {
    for (let i = 0; i + 3 < line.length; i += 2)
      this.lines.addBox(
        Math.min(line[i]!, line[i + 2]!) - 1,
        Math.min(line[i + 1]!, line[i + 3]!) - 1,
        Math.max(line[i]!, line[i + 2]!) + 1,
        Math.max(line[i + 1]!, line[i + 3]!) + 1,
        [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!],
      );
  }

  /** Whether a footprint grown by a meter lies on a fenced line. */
  private onLine(f: Footprint): boolean {
    const r = exact.hypot(f.hu, f.hv) + 1;
    return this.lines.near(f.x, f.y, r, ([ax, ay, bx, by]) => {
      const n = Math.max(1, Math.ceil(exact.hypot(bx - ax, by - ay) / 0.8));
      for (let k = 0; k <= n; k++) {
        const dx = ax + ((bx - ax) * k) / n - f.x;
        const dy = ay + ((by - ay) * k) / n - f.y;
        if (
          Math.abs(dx * f.ux + dy * f.uy) < f.hu + 1 &&
          Math.abs(-dx * f.uy + dy * f.ux) < f.hv + 1
        )
          return true;
      }
      return false;
    });
  }

  add(d: Draft): void {
    const k = this.drafts.length;
    this.drafts.push(d);
    const eaves = !packOn(this.t, d.lot).massive;
    for (const f of d.feet) this.hash.add(f.x, f.y, { f, k, eaves });
  }
}

/** What stands on a lot by its quarter's mix, the outbuildings left out. */
function typeFor(t: Town, lot: Lot, r: Rng): HouseType {
  if (lot.claim) return lot.claim.type;
  const mix = mixRule(t, lot.kind, packOn(t, lot));
  const list = (Object.entries(mix) as [HouseType, number][]).filter(
    ([k]) => k !== 'barn' && k !== 'shed',
  );
  let sum = 0;
  for (const [, w] of list) sum += w;
  let u = r.nextFloat() * sum;
  for (const [k, w] of list) if ((u -= w) <= 0) return k;
  return list[0]?.[0] ?? 'cottage';
}

/** Builds on every lot: the claimed ones first, then row by row. */
export function buildHouses(t: Town, past: SettlementPast): Built {
  const b = new Built(t);
  buildGuildHall(t, b, past);
  buildTemple(t, b, past);
  const built = new Set(b.drafts.map((d) => d.lot));
  const lots = t.lots.filter((l) => !l.gone && l.use === 'house' && !built.has(l));
  const lost: NonNullable<Lot['claim']>[] = [];
  const build = (lot: Lot): void => {
    const r = t.rng.houses.fork(`lot-${lot.index}`);
    let d = buildOn(t, b, lot, typeFor(t, lot, r), past, r);
    if (!d && lot.claim && lot.claim.type !== 'mill') {
      // No room for it after all: a family lives there.
      lost.push(lot.claim);
      lot.claim = null;
      d = buildOn(t, b, lot, 'cottage', past, r);
    }
    if (d) b.add(d);
    else lot.use = 'garden';
  };
  lots.filter((l) => l.claim).forEach(build);
  for (const claim of lost) {
    // The only inn of a village is not given up for one tight lot (D-1554).
    if (b.drafts.some((d) => d.lot.claim?.type === claim.type)) continue;
    buildElsewhere(t, b, claim, lots, past);
  }
  lots
    .filter((l) => !l.claim && l.use === 'house' && !b.drafts.some((d) => d.lot === l))
    .sort((p, q) => p.way - q.way || p.side - q.side || p.a0 - q.a0 || p.index - q.index)
    .forEach(build);
  return b;
}

/** Builds a service on the free lot nearest the middle that has the room for it. */
function buildElsewhere(
  t: Town,
  b: Built,
  claim: NonNullable<Lot['claim']>,
  lots: readonly Lot[],
  past: SettlementPast,
): void {
  const room = roomFor(t.pack, claim.type, isSolid(t) ? 0.6 : 3);
  const free = lots
    .filter(
      (l) =>
        !l.claim &&
        l.use === 'house' &&
        l.kind !== 'harbor' &&
        l.depth >= room.depth &&
        l.a1 - l.a0 >= room.front &&
        !b.drafts.some((d) => d.lot === l),
    )
    .sort((p, q) => p.net - q.net || p.index - q.index);
  for (const lot of free) {
    lot.claim = claim;
    const d = buildOn(t, b, lot, claim.type, past, t.rng.houses.fork(`lot-${lot.index}`));
    if (d) return b.add(d);
    lot.claim = null;
  }
}

/**
 * The guild hall before all else, since every town has one: where its lot turns out too tight, on
 * the next lots toward the edge that have the room.
 */
function buildGuildHall(t: Town, b: Built, past: SettlementPast): void {
  const first = t.lots.find((l) => !l.gone && l.claim?.type === 'guildhall');
  if (!first) return;
  // A pack whose halls are narrower takes a lot on the market for it.
  const least = Math.min(HALL.length, t.pack.houses.guildhall!.length[0]);
  const on = (lot: Lot): boolean => {
    const d = buildOn(t, b, lot, 'guildhall', past, t.rng.houses.fork(`lot-${lot.index}`));
    if (!d || 2 * d.house.halfLength < least) return false;
    const from = packOn(t, lot).houses.guildhall?.tower;
    if (from !== undefined && t.input.population >= from) d.house.tower = true;
    b.add(d);
    return true;
  };
  if (!on(first)) buildFartherOut(t, first, HALL, on);
}

/** The temple next, which has one size: on its own lot, or on one farther out. */
function buildTemple(t: Town, b: Built, past: SettlementPast): void {
  const first = t.lots.find((l) => !l.gone && l.claim?.type === 'temple');
  if (!first) return;
  const on = (lot: Lot): boolean => {
    const d = buildOn(t, b, lot, 'temple', past, t.rng.houses.fork(`lot-${lot.index}`));
    if (d) b.add(d);
    return d !== null;
  };
  const need = roomFor(t.pack, 'temple', WHOLE.behind);
  if (on(first) || buildFartherOut(t, first, need, on)) return;
  // No row is deep enough anywhere: on ground that it takes from the lots behind (`deepenLot`).
  const others = t.lots
    .filter((l) => !l.gone && !l.claim && l.use === 'house' && l.net < 2 * first.net + 60)
    .sort((p, q) => p.net - q.net || p.index - q.index);
  for (const l of others) {
    const lot = l.gone ? null : deepenLot(t, l, need.front, need.depth, 3);
    if (!lot) continue;
    lot.claim = first.claim;
    if (on(lot)) {
      first.claim = null;
      return;
    }
    lot.claim = null;
  }
}

/** Tries a claimed building on the next lots toward the edge that have the room, joined as need be. */
function buildFartherOut(
  t: Town,
  first: Lot,
  room: { front: number; depth: number },
  on: (lot: Lot) => boolean,
): boolean {
  const others = t.lots
    .filter((l) => !l.gone && !l.claim && l.use === 'house' && l.depth >= room.depth)
    .sort((p, q) => p.net - q.net || p.index - q.index);
  for (const l of others) {
    if (l.gone) continue;
    const lot = mergeLots(t, l, room.front, room.depth, 6);
    if (!lot) continue;
    lot.claim = first.claim;
    if (on(lot)) {
      first.claim = null;
      return true;
    }
    lot.claim = null;
  }
  return false;
}

/** A house of one size (`HouseRule.whole`): the ground beside it and behind it on its lot (m). */
const WHOLE = { gap: 0.55, behind: 0.4 };

/** The least hall with a room to walk into, and the lot it is sought on (m). */
const HALL = { length: 20, front: 23.5, depth: 17 };

/** Barns and sheds behind the houses, clear of the walls between levels. */
export function buildYards(
  t: Town,
  b: Built,
  walls: readonly RetainingRun[],
  past: SettlementPast,
): void {
  for (const w of walls) b.fence(w.points);
  const homes = b.drafts.slice();
  for (const d of homes) outbuildings(t, b, d, past);
}

/** The rows' own rule: walls touch where the gap may be nothing. */
const inRow = (t: Town, lot: Lot): boolean =>
  plotRule(t, lot.kind).gap[1] < 0.3 && !(lot.claim && isGreat(lot.claim.type));

const isGreat = (type: HouseType): boolean =>
  type === 'inn' ||
  type === 'hall' ||
  type === 'guildhall' ||
  type === 'temple' ||
  type === 'shrine' ||
  type === 'mill';

function buildOn(
  t: Town,
  b: Built,
  lot: Lot,
  wanted: HouseType,
  past: SettlementPast,
  r: Rng,
): Draft | null {
  const plot = plotRule(t, lot.kind);
  const [ax, ay, bx, by] = lot.frontage;
  const front = exact.hypot(bx - ax, by - ay);
  const ux = (bx - ax) / front;
  const uy = (by - ay) / front;
  // +v lies to the left of +u: into the lot, away from the street.
  const vx = -uy;
  const vy = ux;
  const row = inRow(t, lot);
  let type = wanted;
  const pack = packOn(t, lot);
  const solid = isSolid(t) && !!pack.massive;
  if (!lot.claim && type === 'farmhouse' && front < (solid ? SOLID.court : 14)) type = 'cottage';
  // A front too wide for any single block has rooms round a court.
  else if (solid && !lot.claim && front > 1.3 * ruleOf(pack, type).length[1]) type = 'farmhouse';
  const rule = ruleOf(pack, type);
  // What stands here instead where it would come out short.
  const short = lot.claim ? undefined : pack.houses[type]?.short;
  const instead = (): Draft | null =>
    short ? buildOn(t, b, lot, short, past, r.fork('short')) : null;
  const loose = pack === t.pack ? farmsteads(t) : null;
  const regular = lot.regular;
  const pick = (range: readonly [number, number], bias = 0.5): number =>
    range[0] + (range[1] - range[0]) * (regular ? bias : 0.5 * bias + 0.5 * r.nextFloat());
  const { whole = null } = pack.houses[type] ?? {};
  const gap = row ? 0 : whole ? WHOLE.gap : Math.max(0.4, pick(plot.gap, 0.4));
  // A guest in a row leaves the gap to a house of the other pack beside it.
  const [left, right] = row ? strangers(t, lot) : [0, 0];
  const room = widthAt(lot, 6) - (row ? 0.02 + left + right : 2 * gap);
  let gable = rule.ridge === 'across';
  if (rule.ridge === 'either')
    gable = room < rule.length[0] * 1.02 || (room < rule.width[1] * 1.2 && r.chance(0.55));
  const long = pick(rule.length);
  const wide = pick(rule.width);
  const slack = solid ? 1.3 : 1.14;
  let across: number;
  let deep: number;
  if (gable) {
    across = row ? Math.min(room, rule.width[1] * slack) : Math.min(wide, room);
    deep = Math.min(long, 0.8 * lot.depth);
  } else {
    across = row ? Math.min(room, rule.length[1] * slack) : Math.min(long, room);
    deep = Math.min(wide, 0.75 * lot.depth);
  }
  // What the kit holds whole has one size: it stands there so, or not at all.
  if (whole) {
    if (across < wide - 0.01) return null;
    deep = long;
  }
  // Rooms round a court take the lot to its back, where the next house's wall stands.
  const fills = solid && row && !!pack.houses[type]?.court && !lot.claim;
  if (fills) deep = Math.min(SOLID.deep * rule.width[1], lot.depth - plot.setback[0] - 0.05);
  if (short && (gable ? deep : across) < rule.length[0]) return instead();
  if (across < 3.6 || deep < 3.4) return null;
  // Rows whose front is wider than any house leave a passage to the yard at one end.
  const free = Math.max(0, front - 0.02 - left - right - across);
  const lean = regular ? 0 : row ? (r.chance(0.5) ? 1 : -1) : r.range(-0.75, 0.75);
  const spare = row ? free / 2 : Math.max(0, free / 2 - gap * 0.6);
  const shift = lean * spare + 0.5 * (left - right);
  let setback = pick(plot.setback, 0.4);
  if (fills) setback = Math.min(setback, Math.max(0, lot.depth - deep - 0.02));
  // A farmstead's house stands back on its ground, and still within it.
  if (loose) setback = Math.min(setback, Math.max(0.6, 0.5 * (lot.depth - deep)));
  if (lot.claim?.type === 'shrine') setback = Math.max(setback, 2.2);
  if (lot.claim?.type === 'mill') setback = 3;
  // A porch stands on the plot, never in the street: a small one where there is nearly room for it.
  const porch = roomBefore({ porch: rule.porch, whole: whole ?? undefined });
  if (whole) setback = porch;
  else if (rule.porch === 'wide' || setback > 0.45 * porch)
    setback = Math.max(setback, Math.min(porch, lot.depth - deep));
  const turn = (loose && !isGreat(type) && lot.kind !== 'harbor' && loose.turn) || 0.055;
  const jitter = regular ? 0 : row ? r.range(-0.012, 0.012) : r.range(-turn, turn);
  const angle = exact.atan2(uy, ux) + jitter;
  const wingWanted = r.chance(rule.wing);
  const seed = hash32(r);
  const party = new Set<number>();
  if (row)
    b.drafts.forEach((d, k) => {
      if (
        d.lot.way === lot.way &&
        d.lot.side === lot.side &&
        !d.yard &&
        inRow(t, d.lot) &&
        packOn(t, d.lot) === pack
      )
        if (Math.abs(d.lot.a1 - lot.a0) < 0.3 || Math.abs(d.lot.a0 - lot.a1) < 0.3) party.add(k);
    });
  for (let tries = 0; tries < 9; tries++) {
    const hu = across / 2;
    const hv = deep / 2;
    const mx = 0.5 * (ax + bx) + ux * shift;
    const my = 0.5 * (ay + by) + uy * shift;
    const x = mx + vx * (setback + hv);
    const y = my + vy * (setback + hv);
    const f = footprint(x, y, angle, hu, hv);
    if (setback + deep > lot.depth + 1) return instead();
    if (b.clear(f, party, pack, lot.claim?.water !== undefined)) {
      const wing = wingWanted ? wingOf(b, lot, f, gable, party, r, pack) : null;
      const house = record(t, lot, type, f, angle, gable, seed, past, r);
      house.wing = wing?.wing ?? null;
      house.forecourt = setback;
      if (lot.claim?.water !== undefined) house.water = lot.claim.water;
      if (lot.claim?.flow) {
        const [fx, fy] = lot.claim.flow;
        house.flow = fx * exact.cos(angle) + fy * exact.sin(angle);
      }
      touch(b, house, f, party);
      return { house, lot, feet: wing ? [f, wing.foot] : [f], yard: false };
    }
    // Back from the street first, then smaller.
    if (whole) setback += 0.3;
    else if (tries % 3 === 0) setback += 0.45;
    else {
      across *= 0.94;
      if (tries > 4) deep *= 0.93;
    }
    if (short && (gable ? deep : across) < rule.length[0]) return instead();
    if (across < 3.6 || deep < 3.4) return null;
  }
  return instead();
}

/** The gap (m) a guest keeps at its −u and +u ends, where the next lot's house is not a guest. */
function strangers(t: Town, lot: Lot): [number, number] {
  const { guests } = t;
  if (!guests?.lots.has(lot)) return [0, 0];
  const beside = (a: 'a0' | 'a1', b: 'a0' | 'a1') =>
    t.lots.some(
      (l) =>
        !l.gone &&
        l.way === lot.way &&
        l.side === lot.side &&
        l.use === 'house' &&
        Math.abs(l[b] - lot[a]) < 0.3 &&
        !guests.lots.has(l),
    );
  const low = beside('a0', 'a1') ? EAVES + 0.02 : 0;
  const high = beside('a1', 'a0') ? EAVES + 0.02 : 0;
  return t.net.ways[lot.way]!.sides[lot.side].way === 1 ? [low, high] : [high, low];
}

/** The lot's width (m) `d` meters behind its front. */
function widthAt(lot: Lot, d: number): number {
  const p = lot.polygon;
  const n = p.length;
  const back = exact.hypot(p[n - 4]! - p[n - 2]!, p[n - 3]! - p[n - 1]!);
  const front = exact.hypot(lot.frontage[2] - lot.frontage[0], lot.frontage[3] - lot.frontage[1]);
  const k = Math.min(1, d / Math.max(1, lot.depth));
  return Math.min(front, front + (back - front) * k);
}

/** Marks the ends where a house touches its neighbors in the row, on both houses. */
function touch(b: Built, house: House, f: Footprint, party: ReadonlySet<number>): void {
  const ends = (g: Footprint, s: number): [number, number] => [
    g.x + s * g.hu * g.ux,
    g.y + s * g.hu * g.uy,
  ];
  for (const k of party) {
    const d = b.drafts[k]!;
    const o = d.feet[0]!;
    if (f.ux * o.ux + f.uy * o.uy < 0.985) continue;
    for (const s of [-1, 1]) {
      const [x, y] = ends(f, s);
      const [p, q] = ends(o, -s);
      const along = (p - x) * f.ux + (q - y) * f.uy;
      const off = Math.abs(-(p - x) * f.uy + (q - y) * f.ux);
      if (Math.abs(along) > 0.35 || off > 3) continue;
      if (s < 0) {
        house.partyLeft = true;
        d.house.partyRight = true;
      } else {
        house.partyRight = true;
        d.house.partyLeft = true;
      }
    }
  }
}

/** A wing behind the house at one of its ends, if the lot has room for one. */
function wingOf(
  b: Built,
  lot: Lot,
  f: Footprint,
  gable: boolean,
  party: ReadonlySet<number>,
  r: Rng,
  pack: StylePack,
): { wing: NonNullable<House['wing']>; foot: Footprint } | null {
  if (gable) return null;
  const big = f.hu > 8.5;
  const hw = Math.min(f.hv * 0.86, big ? 3.6 : 2.7);
  const first = r.chance(0.5) ? 1 : -1;
  for (const hl of big ? [4.8, 3.6] : [2.7, 2.1])
    for (const s of [first, -first]) {
      const u = s * (f.hu - hw - 0.02);
      const v = f.hv + hl;
      const foot: Footprint = {
        x: f.x + u * f.ux - v * f.uy,
        y: f.y + u * f.uy + v * f.ux,
        ux: f.ux,
        uy: f.uy,
        hu: hw,
        hv: hl,
      };
      if (!b.clear(foot, party, pack) || !insideLot(lot, foot)) continue;
      return { wing: { u, v, halfLength: hl, halfWidth: hw }, foot };
    }
  return null;
}

function insideLot(lot: Lot, f: Footprint): boolean {
  const c = footprintCorners(f, 0.2);
  for (let i = 0; i < c.length; i += 2)
    if (!pointInPoly(c[i]!, c[i + 1]!, lot.polygon)) return false;
  return true;
}

function record(
  t: Town,
  lot: Lot,
  type: HouseType,
  f: Footprint,
  angle: number,
  gable: boolean,
  seed: number,
  past: SettlementPast,
  r: Rng,
): House {
  const pack = packOn(t, lot);
  const rule = ruleOf(pack, type);
  const rich =
    past.wealth +
    (lot.kind === 'high' || lot.kind === 'market' ? 0.22 : 0) +
    (lot.kind === 'heart' ? 0.08 : 0) -
    (lot.kind === 'suburb' ? 0.16 : 0) +
    (lot.claim ? 0.12 : 0) +
    r.range(-0.2, 0.2);
  const wealth = Math.max(0, Math.min(1, rich));
  const [lo, hi] = rule.stories;
  const tall = lo + Math.round((hi - lo) * Math.min(1, Math.max(0, wealth + r.range(-0.35, 0.35))));
  // Timber stands a few centuries at most: an old lot's house has been built over again.
  const now = past.presentYear;
  const oldest = Math.max(
    lot.year,
    now - Math.round(40 + 330 * r.nextFloat() * r.nextFloat() - 30),
  );
  const built = Math.min(now, isGreat(type) ? Math.max(lot.year, now - 60 - r.int(420)) : oldest);
  return {
    id: '',
    ...(pack === t.pack ? {} : { pack: pack.id }),
    type,
    x: f.x,
    y: f.y,
    angle,
    halfLength: f.hu,
    halfWidth: f.hv,
    ...(gable ? { gableFront: true } : {}),
    floorZ: 0,
    lowZ: 0,
    stories: tall,
    wing: null,
    seed,
    era: lot.era,
    built,
    state: stateOf(lot, now - built, r),
    wealth,
    trade: lot.claim?.trade ?? null,
    name: null,
    reason: null,
    quarter: -1,
    plot: lot.index,
    partyLeft: false,
    partyRight: false,
  };
}

/** What the past and the weather left on a house. */
function stateOf(lot: Lot, age: number, r: Rng): House['state'] {
  const worn = r.chance(0.16);
  if (lot.scar !== 'none' && lot.scar !== 'rebuilt') return lot.scar;
  return age < 14 ? 'new' : worn && age > 40 ? 'patched' : 'sound';
}

/** Whether the long walls are too low for a door (as `validatePack` has it), so that it is in a gable. */
const isLow = (pack: StylePack, type: HouseType): boolean =>
  pack.houses[type]?.ridge === 'across' && pack.houses[type].ground < 1.9;

/** Barns and sheds in the yard behind a house, by the quarter's chances. */
function outbuildings(t: Town, b: Built, d: Draft, past: SettlementPast): void {
  const { lot, house } = d;
  const pack = packOn(t, lot);
  if (pack === t.pack && farmsteads(t) && SMALL.has(house.type)) {
    smallHouses(t, b, d, past);
    return;
  }
  const mix = mixRule(t, lot.kind, pack);
  const r = t.rng.houses.fork(`yard-${lot.index}`);
  const wants: HouseType[] = [];
  const farm = house.type === 'farmhouse' ? 1.5 : house.type === 'cottage' ? 0.6 : 0.3;
  if (house.type === 'inn') wants.push('barn');
  else if (!lot.claim && r.chance(Math.min(0.95, (mix.barn ?? 0) * farm))) wants.push('barn');
  const sacred = house.type === 'shrine' || house.type === 'temple';
  if (!sacred && r.chance(mix.shed ?? 0)) wants.push('shed');
  const [ax, ay, bx, by] = lot.frontage;
  const front = exact.hypot(bx - ax, by - ay);
  const ux = (bx - ax) / front;
  const uy = (by - ay) / front;
  const main = d.feet[0]!;
  const behind = (main.x - ax) * -uy + (main.y - ay) * ux + main.hv;
  for (const type of wants) {
    const rule = ruleOf(pack, type);
    let done = false;
    for (let k = 0; k < 7 && !done; k++) {
      const shrink = k < 4 ? 1 : 0.85;
      const long = 0.5 * shrink * r.range(rule.length[0], 0.5 * (rule.length[0] + rule.length[1]));
      const wide = 0.5 * shrink * rule.width[0];
      const [hu, hv] = isLow(pack, type) ? [wide, long] : [long, wide];
      // Along one side of the yard, or across its end; the doors look into the yard.
      const turned = r.chance(type === 'barn' ? 0.6 : 0.5);
      const side = r.chance(0.5) ? 1 : -1;
      const [su, sv] = turned ? [hv, hu] : [hu, hv];
      const half = 0.5 * widthAt(lot, behind + 3 + sv);
      const u = side * Math.max(0, half - su - 0.7);
      const v =
        behind + 1.6 + sv + r.nextFloat() * Math.max(0, lot.depth - behind - 2 * sv - 3) * 0.7;
      const x = 0.5 * (ax + bx) + ux * u - uy * v;
      const y = 0.5 * (ay + by) + uy * u + ux * v;
      const base = exact.atan2(uy, ux);
      // −v is the front: to the street, or from the side toward the yard's middle.
      const angle =
        base + (turned ? (side > 0 ? -Math.PI / 2 : Math.PI / 2) : 0) + r.range(-0.05, 0.05);
      const f = footprint(x, y, angle, hu, hv);
      if (!insideLot(lot, f) || !b.clear(f, new Set(), pack)) continue;
      const h = record(t, lot, type, f, angle, isLow(pack, type), hash32(r), past, r);
      h.stories = rule.stories[0];
      h.trade = null;
      h.wealth *= 0.7;
      b.add({ house: h, lot, feet: [f], yard: true });
      done = true;
    }
  }
}

/** The houses of a farmstead that have small ones round them. */
const SMALL: ReadonlySet<HouseType> = new Set(['farmhouse', 'cottage', 'hall']);

/**
 * The small houses of a farmstead: a barn, and sheds beside its house's ends and behind it. The
 * ground before the house is left open, and so is a cart's way past its ends, where the cattle
 * go in.
 */
function smallHouses(t: Town, b: Built, d: Draft, past: SettlementPast): void {
  const { lot, house } = d;
  const pack = packOn(t, lot);
  const r = t.rng.houses.fork(`yard-${lot.index}`);
  const [lo, hi] = farmsteads(t)!.sheds;
  const cottage = house.type === 'cottage';
  const most = lo + r.int(hi - lo + 1);
  const wants: HouseType[] = Array.from({ length: cottage ? most >> 1 : most }, () => 'shed');
  const mix = mixRule(t, lot.kind, pack);
  if (r.chance((mix.barn ?? 0) * (cottage ? 0.4 : 1))) wants.unshift('barn');
  const main = d.feet[0]!;
  const doors: Footprint[] = [];
  for (const type of wants) {
    const rule = ruleOf(pack, type);
    for (let k = 0; k < 14; k++) {
      const long = 0.5 * r.range(...rule.length);
      const wide = 0.5 * r.range(...rule.width);
      const [hu, hv] = isLow(pack, type) ? [wide, long] : [long, wide];
      const turned = r.chance(0.5);
      const [su, sv] = turned ? [hv, hu] : [hu, hv];
      const side = r.chance(0.5) ? 1 : -1;
      const end = r.chance(0.45);
      const u = side * (end ? main.hu + su + r.range(3.4, 6) : r.range(0, main.hu + 3));
      const v = end
        ? r.range(-0.5 * main.hv, main.hv + 4)
        : main.hv + sv + r.range(2.2, 3 + 0.4 * lot.depth);
      const x = main.x + u * main.ux - v * main.uy;
      const y = main.y + u * main.uy + v * main.ux;
      // Its door looks to the house, or along the yard toward its middle.
      const angle =
        exact.atan2(main.uy, main.ux) + (turned ? (-side * Math.PI) / 2 : 0) + r.range(-0.22, 0.22);
      const f = footprint(x, y, angle, hu, hv);
      if (!insideLot(lot, f) || !b.clear(f, new Set(), pack)) continue;
      // Nobody builds before another's door.
      const before = footprint(x + (hv + 1) * f.uy, y - (hv + 1) * f.ux, angle, 0.8, 0.9);
      if (!b.clear(before, new Set(), pack) || doors.some((o) => footprintsMeet(f, o, 0.4)))
        continue;
      doors.push(before);
      const h = record(t, lot, type, f, angle, isLow(pack, type), hash32(r), past, r);
      h.stories = rule.stories[0];
      h.trade = null;
      h.wealth *= 0.7;
      b.add({ house: h, lot, feet: [f], yard: true });
      break;
    }
  }
}
