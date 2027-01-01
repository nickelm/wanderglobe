/**
 * Names (P-065): streets, quarters and inns are called after what is there: the gate a street
 * runs to, the smith who works on it, the wall that stood there. Every name bears its reason, and
 * none is used twice in one place.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import type { TownWall } from '../types';
import type { Beds } from './beds';
import type { Draft } from './houses';
import { arcs, nearestOn, onLine } from './lines';
import { Land } from './net';
import type { Way } from './net';
import { compass } from './site';
import type { Town } from './town';
import type { HouseType, Quarter, SettlementPast, StreetRole } from './types';

export interface Named {
  name: string;
  reason: string;
}

/** A word for a street, and why. */
interface Fact {
  word: string;
  reason: string;
  /** Larger is more telling. */
  weight: number;
  /** The whole name, needing no street word. */
  whole?: boolean;
}

const up = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

/** What a trade's people are called. */
const MAKERS: Record<string, string> = {
  iron: 'Smith',
  bread: 'Baker',
  meat: 'Butcher',
  cloth: 'Weaver',
  leather: 'Tanner',
  barrels: 'Cooper',
  pots: 'Potter',
  candles: 'Chandler',
  remedies: 'Healer',
  'salt and spice': 'Salt',
  grain: 'Granary',
  flour: 'Mill',
  ale: 'Brewer',
  ships: 'Shipwright',
  glass: 'Glazier',
  books: 'Bookbinder',
  furs: 'Furrier',
  bows: 'Bowyer',
  jewels: 'Goldsmith',
  'carved stone': 'Mason',
  dyes: 'Dyer',
  saddles: 'Saddler',
};

const BY_TYPE: Partial<Record<HouseType, [string, number]>> = {
  shrine: ['Shrine', 6],
  temple: ['Temple', 7],
  hall: ['Hall', 5],
  guildhall: ['Guild Hall', 5],
  mill: ['Mill', 7],
  smithy: ['Smithy', 3],
};

/** Names for the ways of the net, by way index. */
export function nameStreets(
  t: Town,
  drafts: readonly Draft[],
  beds: Beds,
  wall: TownWall | null,
  past: SettlementPast,
): Named[] {
  const { ways } = t.net;
  const used = new Set<string>();
  const out: (Named | null)[] = ways.map(() => null);
  const by: Draft[][] = ways.map(() => []);
  for (const d of drafts) by[d.lot.way]!.push(d);
  const words = t.pack.names.streets;
  const mean = middleHeight(t);
  // The widest and longest streets choose first.
  const rank: Record<StreetRole, number> = {
    main: 0,
    street: 1,
    lane: 2,
    alley: 3,
    path: 4,
    steps: 5,
  };
  /** How often a word names a street already: a town does not call every lane after its hill. */
  const said = new Map<string, number>();
  const order = ways
    .map((w) => w)
    .sort((a, b) => rank[a.role] - rank[b.role] || b.length - a.length || a.index - b.index);
  for (const w of order) {
    const r = t.rng.names.fork(`street-${w.index}`);
    const facts = factsOf(t, w, by[w.index]!, wall, past, mean, r);
    const worth = (f: Fact): number => f.weight - 1.7 * (said.get(f.word) ?? 0);
    facts.sort((a, b) => worth(b) - worth(a));
    const kind = steep(beds, w) ? 'steps' : w.role;
    const list = words[kind].length ? words[kind] : ['Street'];
    const kinds = [r.pick(list), ...list];
    let named: Named | null = null;
    for (const f of facts) {
      for (const k of f.whole ? [''] : kinds) {
        const name = k ? `${f.word} ${k}` : f.word;
        if (used.has(name)) continue;
        named = { name, reason: f.reason };
        said.set(f.word, (said.get(f.word) ?? 0) + 1);
        break;
      }
      if (named) break;
    }
    named ??= derived(t, w, out, used, kinds[0]!);
    used.add(named.name);
    out[w.index] = named;
  }
  return out as Named[];
}

const steep = (beds: Beds, w: Way): boolean => {
  let steps = 0;
  for (const b of beds.list) if (b.way === w.index && b.role === 'steps') steps += b.a1 - b.a0;
  return steps > 0.5 * w.length;
};

function middleHeight(t: Town): number {
  let h = 0;
  let n = 0;
  for (const l of t.lots)
    if (!l.gone) {
      h += t.ground.height(l.frontage[0], l.frontage[1]);
      n++;
    }
  return n ? h / n : t.ground.height(t.site.x, t.site.y);
}

/** Everything true of a street that could name it, the most telling first. */
function factsOf(
  t: Town,
  w: Way,
  houses: readonly Draft[],
  wall: TownWall | null,
  past: SettlementPast,
  mean: number,
  r: Rng,
): Fact[] {
  const out: Fact[] = [];
  const add = (word: string, reason: string, weight: number, whole = false): void => {
    out.push({ word, reason, weight: weight + 0.9 * r.nextFloat(), whole });
  };
  const g = t.ground;
  const first = onLine(w.points, w.arc, 0);
  const last = onLine(w.points, w.arc, w.length);
  const town = t.lots.length > 0 && t.peak >= 900;
  if (w.kind === 'ring') {
    if (t.square?.use === 'market') add('Market Square', 'the market is held here', 20, true);
    else if (t.square?.use === 'green') add('The Green', 'the houses stand round it', 20, true);
    else add('The Yard', 'the farms share it', 20, true);
  }
  if (w.level !== undefined)
    add(town ? 'The Quay' : 'The Landing', 'the boats lie along it', 20, true);
  else if (w.kind === 'quay')
    add(town ? 'The Quay' : 'Shore Path', 'it runs along the water', 20, true);
  const quay = t.net.ways.find((q) => q.level !== undefined);
  if (quay && t.net.joints.some((j) => j.i === quay.index && j.j === w.index))
    add('Harbor', 'it goes down to the harbor', w.kind === 'road' ? 14 : 5);
  if (w.kind === 'wall' || onOldWall(t, w))
    add('Old Wall', 'it follows the line of the old town wall', 12);
  for (const q of wall?.gates ?? [])
    if (nearestOn(w.points, w.arc, q.x, q.y).d < 4) {
      const word = q.name.replace(/ (Gate)( I+)?$/, 'gate').replace(/ /g, '');
      add(up(word), `it runs through the ${q.name}`, w.kind === 'road' ? 8 : 5);
    }
  const bridge = crossesWater(t, w);
  if (bridge) add(t.site.kind === 'ford' ? 'Ford' : 'Bridge', 'it crosses the water', 9);
  if (w.kind === 'road') {
    const b = compass(exact.atan2(last.y - t.site.y, last.x - t.site.x));
    add(up(b), `it leaves the place to the ${b}`, 4);
    if (w.role === 'main' && w.length > 120 && town) add('High', 'it is the chief street', 4.6);
  }
  if (w.kind === 'track' && g.shore(last.x, last.y) < 26)
    add('Water', 'it goes down to the water', 6.5);
  // Who works there.
  const crafts = new Map<string, number>();
  for (const d of houses) {
    const h = d.house;
    const own = BY_TYPE[h.type];
    if (own && !d.yard) add(own[0], `the ${h.type} stands on it`, own[1]);
    if (h.type === 'inn' && h.name) {
      const thing = h.name.split(' ').pop()!;
      add(thing, `${h.name} stands on it`, 3.4);
    }
    if (h.trade && MAKERS[h.trade] && !own) crafts.set(h.trade, (crafts.get(h.trade) ?? 0) + 1);
  }
  for (const [trade, n] of crafts)
    add(
      MAKERS[trade]!,
      n > 1 ? `${n} houses on it deal in ${trade}` : `a house on it deals in ${trade}`,
      3 + n,
    );
  // How it lies.
  const h = [0.15, 0.5, 0.85].map((f) => {
    const o = onLine(w.points, w.arc, f * w.length);
    return g.height(o.x, o.y);
  });
  const level = (h[0]! + h[1]! + h[2]!) / 3;
  if (level > mean + 4) add('Upper', 'it lies high above the rest', 2.4);
  if (level < mean - 4) add('Lower', 'it lies below the rest', 2.4);
  const climb = Math.abs(h[2]! - h[0]!) / Math.max(20, 0.7 * w.length);
  if (climb > 0.07) add('Hill', `it climbs ${Math.round(Math.abs(h[2]! - h[0]!))} m`, 2.8);
  const direct = exact.hypot(last.x - first.x, last.y - first.y);
  if (w.length > 1.18 * direct && w.length > 50) add('Crooked', 'it bends all the way', 2.6);
  if (w.length > 190 && w.role === 'lane') add('Long', `it is ${Math.round(w.length)} m long`, 2.5);
  if (w.length < 34) add('Short', `it is only ${Math.round(w.length)} m long`, 2);
  if (w.role === 'alley') add('Narrow', 'two people can hardly pass', 1.8);
  if (!w.meets[1] && w.kind !== 'road') add('Blind', 'it leads nowhere', 2);
  const fires = past.events.filter((e) => e.kind === 'fire');
  if (houses.filter((d) => d.lot.scar === 'rebuilt').length >= 4 && fires.length)
    add('Ember', 'it was built again after a fire', 4.2);
  if (w.regular && t.pack.layout.plan === 'organic')
    add('New', 'it was laid out in a prosperous generation', 3.8);
  const empty = houses.filter((d) => d.house.state === 'abandoned' || d.house.state === 'ruined');
  if (empty.length > 3) add('Silent', `${empty.length} of its houses stand empty`, 4);
  const doors = houses.filter((d) => !d.yard).length;
  const NUMBERS = ['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  if (doors >= 2 && doors <= 10) add(`${NUMBERS[doors]} Doors`, `${doors} houses front it`, 1.2);
  const barns = houses.filter((d) => d.house.type === 'barn').length;
  if (barns >= 2) add('Barn', `${barns} barns stand behind its houses`, 2.2);
  if (w.kind === 'back' || w.kind === 'lane') {
    const b = compass(
      exact.atan2(0.5 * (first.y + last.y) - t.site.y, 0.5 * (first.x + last.x) - t.site.x),
    );
    add(up(b), `it lies ${b} of the heart`, 1.5);
  }
  const brook = [0.2, 0.5, 0.8].some((f) => {
    const o = onLine(w.points, w.arc, f * w.length);
    return g.brook(o.x, o.y) < 14;
  });
  if (brook) add('Brook', 'a brook runs by it', 3.2);
  whereabouts(t, w, houses, wall, past, add);
  return out;
}

/** What lies beside a street, behind its houses and at its end. */
function whereabouts(
  t: Town,
  w: Way,
  houses: readonly Draft[],
  wall: TownWall | null,
  past: SettlementPast,
  add: (word: string, reason: string, weight: number) => void,
): void {
  const g = t.ground;
  const mid = onLine(w.points, w.arc, w.length / 2);
  const last = onLine(w.points, w.arc, w.length);
  const k = g.node(mid.x, mid.y);
  const [gx, gy] = [g.gx[k]!, g.gy[k]!];
  const slope = exact.hypot(gx, gy);
  if (slope > 0.06) {
    // The ground faces away from its rise.
    const south = (gy / slope) * (g.input.center[1] < 0 ? -1 : 1);
    if (south > 0.7) add('Sunny', 'it lies on the side that has the sun', 2.3);
    if (south < -0.7) add('Shade', 'the hill keeps the sun from it', 2.3);
  }
  const uses = new Map<string, number>();
  for (const l of t.lots)
    if (!l.gone && l.way === w.index) uses.set(l.use, (uses.get(l.use) ?? 0) + 1);
  if (uses.get('orchard')) add('Orchard', 'fruit trees stand where houses were', 3);
  if (uses.get('burnt')) add('Cinder', 'part of it burned and was not built again', 5);
  const homes = houses.filter((d) => !d.yard);
  if (homes.length > 3 && homes.every((d) => d.house.gableFront))
    add('Gable', 'every house turns its gable to it', 3);
  if (homes.length > 3 && homes.every((d) => d.house.partyLeft || d.house.partyRight))
    add('Close', 'its houses stand wall to wall', 2.6);
  if (t.square) {
    const on = t.net.joints.some(
      (j) =>
        (j.i === w.index && j.j === t.square!.way) || (j.j === w.index && j.i === t.square!.way),
    );
    if (on && w.kind !== 'road') add('Well', 'it goes to the well on the square', 3);
  }
  const line = t.walls.find((q) => q.standing);
  if (line && wall) {
    const ring = [...line.ring, line.ring[0]!, line.ring[1]!];
    if (nearestOn(ring, arcs(ring), mid.x, mid.y).d < 30) add('Wall', 'it runs under the wall', 3);
  }
  const edge = t.net.at(last.x + 14 * last.tx, last.y + 14 * last.ty) === Land.Free && !w.meets[1];
  const lives = (good: string): boolean => past.trades.some((q) => q.good === good);
  if (edge && w.kind !== 'road') {
    add('Field', 'the fields begin at its end', 2.7);
    if (slope > 0.05 && lives('wool')) add('Shepherd', 'the flocks go up by it', 3.1);
    if (lives('timber')) add('Timber', 'the wood is brought in by it', 2.5);
    if (lives('honey')) add('Honey', 'the hives stand at its end', 2.4);
  }
  if (lives('fish') && g.shore(last.x, last.y) < 60) add('Fisher', 'the boats lie close by', 3.3);
  if (w.era === 0 && w.kind !== 'road') add('Old', 'nobody remembers the place without it', 2.6);
  let low = Infinity;
  let high = -Infinity;
  for (const d of homes) {
    low = Math.min(low, d.house.built);
    high = Math.max(high, d.house.built);
  }
  if (homes.length > 2 && past.presentYear - high < 25 && past.presentYear - low < 90)
    add('Newbuilt', 'its houses are the youngest in the place', 2.8);
}

function onOldWall(t: Town, w: Way): boolean {
  const o = onLine(w.points, w.arc, w.length / 2);
  const q = onLine(w.points, w.arc, w.length / 4);
  return t.walls.some((wall) => {
    if (wall.standing) return false;
    const line = [...wall.ring, wall.ring[0]!, wall.ring[1]!];
    const s = arcs(line);
    return nearestOn(line, s, o.x, o.y).d < 4 && nearestOn(line, s, q.x, q.y).d < 4;
  });
}

function crossesWater(t: Town, w: Way): boolean {
  let run = 0;
  for (let a = 12; a < w.length - 6; a += 4) {
    const o = onLine(w.points, w.arc, a);
    run = t.ground.water(o.x, o.y) ? run + 1 : 0;
    if (run >= 2) return true;
  }
  return false;
}

/** A small street called after the one it leaves. */
function derived(
  t: Town,
  w: Way,
  names: readonly (Named | null)[],
  used: ReadonlySet<string>,
  kind: string,
): Named {
  const host = t.net.joints
    .map((j) => (j.j === w.index ? j.i : j.i === w.index ? j.j : -1))
    .filter((k) => k >= 0 && names[k])
    .map((k) => names[k]!.name.replace(/^The /, ''));
  for (const h of host) {
    const word = h.split(' ').slice(0, -1).join(' ') || h;
    for (const name of [`${word} ${kind}`, `Little ${h}`, `Back ${h}`, `Behind ${h}`])
      if (!used.has(name)) return { name, reason: `it leaves ${h}` };
  }
  for (const word of ['Side', 'Cross', 'Inner', 'Outer', 'Middle'])
    if (!used.has(`${word} ${kind}`))
      return { name: `${word} ${kind}`, reason: 'it lies between two others' };
  for (let n = 2; ; n++) {
    const name = `${n}${n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'} ${kind}`;
    if (!used.has(name)) return { name, reason: 'nobody has named it better' };
  }
}

/** What a sign's word has to do with a place; a word not told here is only a sign. */
function signFits(t: Town, past: SettlementPast, thing: string, d: Draft): [number, string] | null {
  const good = (g: string): boolean => past.trades.some((q) => q.good === g);
  const shore = t.ground.shore(d.house.x, d.house.y);
  const wet = ['Heron', 'Otter', 'Trout', 'Oar', 'Marten', 'Goose'];
  if (wet.includes(thing) && shore < 120)
    return [3, `the water is ${Math.max(10, Math.round(shore / 10) * 10)} m from its door`];
  if (['Wagon', 'Boot', 'Lantern'].includes(thing) && t.net.ways[d.lot.way]!.kind === 'road')
    return [2.4, 'the road passes its door'];
  if (['Anvil', 'Bellows'].includes(thing) && good('iron'))
    return [2.6, 'the place lives by its iron'];
  if (thing === 'Ram' && good('wool')) return [2.6, 'the drovers bring their wool here'];
  if (['Barrel', 'Kettle', 'Ladle'].includes(thing) && good('ale'))
    return [2.6, 'the ale is brewed in the yard'];
  if (['Acorn', 'Badger', 'Hedgehog'].includes(thing) && good('timber'))
    return [2.2, 'the woodcutters drink here'];
  if (['Beetroot', 'Hare'].includes(thing) && good('grain'))
    return [2, 'the fields begin behind the houses'];
  return null;
}

/** Signs for the inns, each with a reason. */
export function nameInns(t: Town, drafts: readonly Draft[], past: SettlementPast): void {
  const r = t.rng.names.fork('inns');
  const { adjectives, things } = t.pack.names.signs;
  if (!adjectives.length || !things.length) return;
  const gone = new Set<string>();
  for (const d of drafts) {
    if (d.house.type !== 'inn') continue;
    let best = { thing: things[0]!, v: -1, why: '' };
    for (const thing of things) {
      if (gone.has(thing)) continue;
      const fit = signFits(t, past, thing, d);
      const v = (fit ? fit[0] : 0.6) * r.range(0.4, 1);
      if (v > best.v)
        best = { thing, v, why: fit ? fit[1] : `a ${thing.toLowerCase()} is painted on its sign` };
    }
    const free = adjectives.filter((a) => !gone.has(a));
    const adjective = r.pick(free.length ? free : adjectives);
    gone.add(best.thing);
    gone.add(adjective);
    d.house.name = `the ${adjective} ${best.thing}`;
    d.house.reason = best.why;
  }
}

/** A quarter's name from its kind and where it lies. */
export function nameQuarter(
  t: Town,
  q: Omit<Quarter, 'name'>,
  at: readonly [number, number],
  trade: string | null,
  wall: TownWall | null,
  used: Set<string>,
): string {
  const b = up(compass(exact.atan2(at[1] - t.site.y, at[0] - t.site.x)));
  const higher = t.ground.height(at[0], at[1]) > t.ground.height(t.site.x, t.site.y) + 3;
  const gate = wall?.gates.length
    ? wall.gates.reduce((p, g) =>
        exact.hypot(g.x - at[0], g.y - at[1]) < exact.hypot(p.x - at[0], p.y - at[1]) ? g : p,
      )
    : null;
  const maker = trade ? MAKERS[trade] : null;
  const options: Record<Quarter['kind'], string[]> = {
    heart: ['Old Town', `Old ${b}`],
    market: ['the Market'],
    craft: [maker ? `${maker}s' Side` : "Makers' Side", `${b} Works`],
    harbor: ['the Quays', `${b} Quays`],
    mill: ['Millside', `${b} Mills`],
    homes: [t.peak >= 900 ? `${b} Side` : `${b} End`, `Upper ${b}`, `Far ${b}`],
    farms: ['the Crofts', `${b} Crofts`, `Far ${b} Crofts`],
    high: [higher ? 'the Hill' : 'the Gardens', `${b} Gardens`],
    suburb: [
      gate ? `${gate.name.replace(/ Gate.*/, 'gate').replace(/ /g, '')} Without` : `Outer ${b}`,
      `Outer ${b}`,
    ],
  };
  for (const name of [...options[q.kind], `New ${b}`, `Lower ${b}`, `Outer ${b}`])
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  for (let n = 2; ; n++) {
    const name = `${options[q.kind][0]!} ${'I'.repeat(Math.min(3, n))}${n > 3 ? n : ''}`;
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
}
