/**
 * Houses in the country (WP-3.13): the great of an empire build them within a day's ride of its
 * capital, with a court, a hall and a bath, and leave them when it falls, or before that when an army
 * comes by. Their ruins lie among the fields of whoever lives there now.
 */
import type { Dir } from './spots';
import { apartKm, between } from './spots';
import { makePerson } from './persons';
import type { Sim } from './state';
import { phrase } from './wording';

export const ESTATE_TUNING = {
  /** How many an empire builds in its time, and the chance a year of one. */
  each: [3, 6],
  chance: 0.045,
  /** How near its capital, and how far from any town (km). */
  ride: [5, 42],
  clear: 3,
} as const;

/** Why one was left that an army had burned. */
export const ARMY = 'an army had come through the country round it';

export interface Estate {
  region: number;
  dir: Dir;
  culture: number;
  realm: number;
  person: number;
  /** Who that was: "a treasurer". */
  owner: string;
  /** What it had, for its trace. */
  with: string;
  /** Meters of its yard. */
  size: [number, number];
  year: number;
  event: number;
  left?: { year: number; event: number };
}
interface Empire {
  most: number;
  built: Estate[];
}
const store = new WeakMap<Sim, { empires: Map<number, Empire>; all: Estate[]; seen: number }>();
function of(sim: Sim): { empires: Map<number, Empire>; all: Estate[]; seen: number } {
  let x = store.get(sim);
  if (!x) store.set(sim, (x = { empires: new Map(), all: [], seen: 0 }));
  return x;
}
export const estatesOf = (sim: Sim): readonly Estate[] => of(sim).all;

const OWNERS = [
  'a treasurer', 'a general', 'a cousin of the throne', 'a judge', 'a keeper of the seal', 'a grain merchant to the court', 'an admiral who disliked water',
  'a retired tax collector', 'a court poet', 'a horse master', 'a physician to the throne', 'a favorite',
]; // prettier-ignore
const HAD = [
  'a warm bath and a cold one', 'a floor of small stones that showed [fishes|a hunt|the four winds]', 'an orchard of [twelve|forty] kinds of pear', 'a room for each season',
  'a pond with a boat on it', 'a tower to watch the birds from', 'glass in [two|six] of its windows', 'a kitchen as large as the hall', 'hot air under the floors',
]; // prettier-ignore
const BUILT = [
  '{who}, {owner} of {realm}, built a house in the country, with {had}', '{who}, {owner} of {realm}, moved out of {cap} into a house with {had}, and wrote letters about it',
  'A house with {had} was built within a day’s ride of {cap} for {who}, {owner} of {realm}',
]; // prettier-ignore
const REASONS = [
  '{cap} stank in summer', 'the court was easier to serve from a distance', 'the grain of the whole empire was sold through {cap}, and some of it stuck', 'the physicians had ordered air',
  'there had been a wedding to win by it', 'the roads out of {cap} were safe by then',
]; // prettier-ignore
const LEFT = [
  'The house of {who} was shut up, and the [floors were sold|bath was used for pigs|roof went to mend barns]', 'Nobody came back that spring to the house of {who}, and the farmers round it helped themselves to the tiles',
  'The servants of the house of {who} waited [a year|two years] for orders, and then divided the spoons and left',
]; // prettier-ignore
const BURNED = [
  'Soldiers stabled their horses in the hall of the house of {who} and burned it when they left', 'The house of {who} burned for two days, and was not built again',
]; // prettier-ignore

const put = (line: string, x: Readonly<Record<string, string>>): string => {
  const said = line.replace(/\{([a-z]+)\}/g, (_, key: string) => x[key]);
  return said.charAt(0).toUpperCase() + said.slice(1);
};

export function keepEstates(sim: Sim): void {
  const T = ESTATE_TUNING;
  const r = sim.rng('estates');
  const x = of(sim);
  for (const e of sim.events.slice(x.seen)) {
    if (e.kind === 'battle' || e.kind === 'siege' || e.kind === 'conquest')
      for (const v of x.all)
        if (!v.left && v.region === e.region && r.chance(0.5)) leave(sim, v, e.id, ARMY, BURNED); // prettier-ignore
  }
  for (const v of x.all) {
    const { died, endEvent } = sim.realms[v.realm].rec;
    if (!v.left && died >= 0) leave(sim, v, endEvent, `{realm/${v.realm}} was no more`, LEFT);
  }
  x.seen = sim.events.length;
  for (const live of sim.living) {
    if (live.rec.government !== 'empire' || live.wars.size > 0) continue;
    let mine = x.empires.get(live.id);
    if (!mine) x.empires.set(live.id, (mine = { most: T.each[0] + r.int(T.each[1] - T.each[0] + 1), built: [] })); // prettier-ignore
    if (mine.built.length >= mine.most || !r.chance(T.chance)) continue;
    const at = spot(sim, live.capital, live.id);
    if (!at) continue;
    const culture = live.rec.culture;
    const person = makePerson(sim, { culture, age: 38 + r.int(25) }).rec.id;
    const owner = phrase(sim, 'owner', OWNERS);
    const words = {
      who: `{person/${person}}`, owner, realm: `{realm/${live.id}}`, cap: `{settlement/${live.capital}}`, had: phrase(sim, 'had', HAD),
    }; // prettier-ignore
    const made = sim.events.findLast((e) => e.kind === 'empire-proclaimed' && e.who.some((w) => w.ref === `realm/${live.id}`)); // prettier-ignore
    const e = sim.emit('estate-built', at.region, put(phrase(sim, 'estate built', BUILT), words), {
      who: [
        ['owner', `person/${person}`],
        ['realm', `realm/${live.id}`],
      ],
      because: [
        ...(made ? [{ event: made.id, how: `{realm/${live.id}} was at its height` }] : []),
        { fact: put(phrase(sim, 'estate why', REASONS), words).replace(/^[A-Z]/, (c) => c.toLowerCase()) }, // prettier-ignore
      ],
      weight: 0.05,
    });
    const v: Estate = { ...at, culture, realm: live.id, person, owner, with: words.had, size: [38 + r.int(26), 30 + r.int(20)], year: sim.year, event: e.id }; // prettier-ignore
    mine.built.push(v);
    x.all.push(v);
  }
}

function leave(sim: Sim, v: Estate, event: number, how: string, lines: readonly string[]): void {
  const e = sim.emit(
    'estate-left',
    v.region,
    put(phrase(sim, lines[0], lines), { who: `{person/${v.person}}` }),
    {
      // prettier-ignore
      because: [
      { event, how },
      { event: v.event, how: 'it had been built for days when the roads were safe' },
    ],
      weight: 0.04,
    },
  );
  v.left = { year: sim.year, event: e.id };
}

/** A place in the fields within a day's ride of the capital, clear of every town. */
function spot(sim: Sim, capital: number, realm: number): { region: number; dir: Dir } | null {
  const T = ESTATE_TUNING;
  const r = sim.rng('estates');
  const { radius } = sim.land.s.source;
  const seat = sim.settlements[capital].rec;
  const ways = sim.ground.ways[seat.region].filter((w) => !w.bySea && sim.owner[w.to] === realm);
  for (let k = 0; k < 8 && ways.length > 0; k++) {
    const { to } = r.pick(ways);
    const far = apartKm(seat.dir, sim.land.dir(to), radius);
    const km = r.range(T.ride[0], Math.min(T.ride[1], 0.85 * far));
    if (!(far > T.ride[0] / 0.85)) continue;
    const region = km > far / 2 ? to : seat.region;
    const dir = between(seat.dir, sim.land.dir(to), km / far);
    const near = [...sim.standing[region], ...sim.ruined[region], ...sim.standing[to]];
    if (near.some((id) => apartKm(sim.settlements[id].rec.dir, dir, radius) < T.clear)) continue;
    if (of(sim).all.some((v) => v.region === region && apartKm(v.dir, dir, radius) < T.clear)) continue; // prettier-ignore
    return { region, dir };
  }
  return null;
}
