/**
 * What the past left on the ground (P-065): rows a fire took and that were built again at once,
 * all alike; a stretch of wall breached or patched after a siege, with scorched houses behind it;
 * houses standing empty at the edge of a place that shrank. Read from the past's events by how
 * long ago each was.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { arcs, onLine } from './lines';
import { housesFor } from './growth';
import type { Lot, Town } from './town';
import type { SettlementPast, WallMark } from './types';

const YEARS = {
  /** A burnt plot lies bare this long, and burnt timbers stand. */
  bare: 9,
  /** Soot stays on a wall. */
  soot: 70,
  /** A breach is closed by then, and its patch seen until then. */
  breach: 25,
  patch: 600,
  /** An empty house stands, and its walls are seen after it falls. */
  empty: 70,
  ruin: 260,
};

const middleOf = (l: Lot): [number, number] => [
  0.5 * (l.frontage[0] + l.frontage[2]),
  0.5 * (l.frontage[1] + l.frontage[3]),
];

/** Marks lots by the past's events, oldest first; returns what a siege did to the wall. */
export function leaveTraces(t: Town, past: SettlementPast): WallMark[] {
  const marks: WallMark[] = [];
  past.events.forEach((e, k) => {
    const r = t.rng.marks.fork(`event-${k}`);
    const ago = past.presentYear - e.year;
    if (e.kind === 'fire') burn(t, e.year, ago, 0.05 + 0.13 * e.weight, r);
    else if (e.kind === 'sack') burn(t, e.year, ago, 0.12 + 0.2 * e.weight, r);
    if (e.kind === 'siege' || e.kind === 'sack') siege(t, e.year, ago, r, marks);
  });
  shrink(t, past);
  return marks;
}

/** Fire runs from one house before the wind; what it took is rebuilt in even rows. */
function burn(t: Town, year: number, ago: number, share: number, r: Rng): void {
  const stood = t.lots.filter((l) => !l.gone && l.use === 'house' && l.year <= year);
  if (stood.length < 8) return;
  const n = Math.max(3, Math.min(90, Math.round(stood.length * share)));
  stood.sort((a, b) => a.net - b.net || a.index - b.index);
  const from = middleOf(stood[Math.floor(stood.length * 0.7 * r.nextFloat())]!);
  const wind = r.range(0, 2 * Math.PI);
  const [c, s] = [exact.cos(wind), exact.sin(wind)];
  const reached = stood
    .map((l) => {
      const [x, y] = middleOf(l);
      const u = (x - from[0]) * c + (y - from[1]) * s;
      const v = -(x - from[0]) * s + (y - from[1]) * c;
      // Far downwind, little to the sides, hardly at all against the wind.
      return { l, d: exact.hypot(u > 0 ? 0.42 * u : 2 * u, v) };
    })
    .sort((a, b) => a.d - b.d || a.l.index - b.l.index)
    .slice(0, n);
  for (const { l } of reached) {
    const stone = ['shrine', 'hall', 'guildhall', 'temple'].includes(l.claim?.type ?? '');
    if (ago < YEARS.bare && !stone) {
      if (r.chance(0.4) && !l.claim) l.use = 'burnt';
      else l.scar = r.chance(0.55) ? 'burnt' : 'rebuilt';
    } else if (ago < YEARS.soot && (stone || r.chance(0.15))) l.scar = 'scorched';
    else {
      l.scar = 'rebuilt';
      l.regular = true;
    }
    if (l.scar === 'rebuilt') l.year = Math.min(year + 1 + r.int(5), year + ago);
  }
}

/** A breach in the wall away from the water, and soot on the houses nearest to it. */
function siege(t: Town, year: number, ago: number, r: Rng, marks: WallMark[]): void {
  const wall = t.walls.find((w) => w.standing);
  if (!wall || wall.year > year || ago > YEARS.patch) return;
  const line = [...wall.ring, wall.ring[0]!, wall.ring[1]!];
  const s = arcs(line);
  const L = s[s.length - 1]!;
  let at = onLine(line, s, r.nextFloat() * L);
  for (let k = 0; k < 12; k++) {
    const nearWater = t.ground.shore(at.x, at.y) < 25;
    const nearRoad = t.net.nearest(at.x, at.y, 16);
    if (!nearWater && !nearRoad) break;
    at = onLine(line, s, r.nextFloat() * L);
  }
  marks.push({
    kind: ago < YEARS.breach ? 'breached' : 'patched',
    x: at.x,
    y: at.y,
    length: r.range(8, 16),
    year,
  });
  if (ago > YEARS.soot) return;
  const near = t.lots
    .filter((l) => !l.gone && l.use === 'house' && l.scar === 'none')
    .map((l) => {
      const [x, y] = middleOf(l);
      return { l, d: exact.hypot(x - at.x, y - at.y) };
    })
    .sort((a, b) => a.d - b.d || a.l.index - b.l.index);
  for (const { l, d } of near.slice(0, 12)) if (d < 90 && r.chance(0.7)) l.scar = 'scorched';
}

/** Fewer people than the houses were built for: those at the edge stand empty or are gone. */
function shrink(t: Town, past: SettlementPast): void {
  const r = t.rng.marks.fork('shrink');
  const homes = t.lots.filter((l) => !l.gone && l.use === 'house' && !l.claim);
  if (past.state === 'ruined') {
    for (const l of homes) l.scar = r.chance(0.7) ? 'ruined' : 'abandoned';
    return;
  }
  const now = past.population[past.population.length - 1]?.people ?? t.input.population;
  const share = housesFor(t, now) / Math.max(1, housesFor(t, t.peak));
  const spare = Math.round(homes.length * Math.max(0, Math.min(0.5, 1 - share)));
  const declining = past.state === 'declining';
  if (spare < 1) return;
  const fall = lastFall(past);
  homes
    .map((l) => ({ l, v: l.net * (1 + 0.5 * r.nextFloat()) }))
    .sort((a, b) => b.v - a.v || a.l.index - b.l.index)
    .slice(0, spare)
    .forEach(({ l }) => {
      // Long gone houses have left a garden or a paddock.
      const u = r.nextFloat();
      const stands = fall < YEARS.empty ? 0.6 : fall < YEARS.ruin ? 0.22 : 0.04;
      const falls = fall < YEARS.empty ? 0.85 : fall < YEARS.ruin ? 0.5 : 0.1;
      if (u < stands * (declining ? 1.2 : 0.8)) l.scar = 'abandoned';
      else if (u < falls) l.scar = 'ruined';
      else l.use = u > 0.75 ? 'orchard' : 'garden';
    });
}

/** Years since the last event that cost the place its people. */
function lastFall(past: SettlementPast): number {
  let ago = Infinity;
  for (const e of past.events)
    if (['decline', 'plague', 'sack', 'abandoned', 'flood', 'siege'].includes(e.kind))
      ago = Math.min(ago, past.presentYear - e.year);
  return ago;
}
