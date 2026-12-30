/**
 * Peoples: where they begin, how they grow to what the land carries, move on, mingle, divide and
 * fade, and the settlements they found, leave and come back to.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import type { PaletteId, Takeover } from '../../naming/types';
import { closeRoads } from './deepRoads';
import { barred, digsOn, freedBy, hallAgain, hasDark, isDeep, light, walledUp } from './halls';
import { PALETTES_OF_RING } from '../../naming/types';
import { clamp01, lerp, ramp } from '../maths';
import { BASES, kindsOf, PALETTE_OF, PEOPLES, wayOf } from '../record/kinds';
import type { Base, Cause, PeopleKind, Settlement, Way } from '../record/types';
import { findCradles } from './cradles';
import type { Cradles } from './cradles';
import { sizeOf } from '../record/timeline';
import { counted, thousands } from '../chronicle/prose';
import {
  buildingOf,
  burialOf,
  makeTraits,
  motifsOf,
  peopleConcepts,
  stoneOf,
  stoneWords,
  valuesOf,
} from './culture';
import type { PlaceKind } from '../snapshot/format';
import type { Licensed } from './land';
import { DWELLINGS } from './land';
import type { Dwelling } from './land';
import { leaveHome, makeHome, openCave } from './caves';
import { atMouth, atMouths, fedBy, tolls } from './greatWorks';
import { inForce } from './realms';
import { draw, TICK } from './state';
import type { Blow, LiveCulture, LiveSettlement, Sim } from './state';
import { customsOf } from './customs';
import { againWords, crowdedWords, foundingWords, goneWords, leftWords, phrase } from './wording';
import { beginEnd, newLife } from './towns';
import type { Doom } from './towns';
import { DWELLS, outside, roomsOf, UNDER_TUNING } from './under';

export const PEOPLE_TUNING = {
  /** Homelands a realm has at least, and peoples of neutral lands. */
  least: 5,
  /** How gladly people settle in another realm's cradle, against their own, and learn a stranger's speech in theirs. */
  foreign: 0.28,
  keeps: 0.2,
  /** Years after which a clan in another realm's country has its speech, and the fewest who are a clan. */
  roots: 240,
  clan: 150,
  neutral: [2, 3],
  /** The share of its cradle that the land round a first home feeds, at least. */
  room: 0.12,
  /** Least travel cost between two homelands (km). */
  apart: 230,
  /** On a small land they come nearer than that, down to this. */
  close: 45,
  /** Growth a tick on empty land, and dying a tick where the land is overfull. */
  growth: 0.065,
  dying: 0.3,
  /** Share of the people who move on in a tick, at the steepest difference. */
  moves: 0.08,
  /** Fewest who set out for empty land. */
  band: 40,
  /** People to a settlement worth a name; the rest of the region lives in hamlets round them. */
  village: 400,
  /** The farmers one village holds, and the share of those past that number who still live in it. */
  near: 420,
  crowd: 0.22,
  /** People to a hall worth another, and to a dwelling; those one dwelling holds, and the rest's share. */
  hall: 1000,
  bank: 420,
  warren: 260,
  /** How large a settlement is, against those numbers, when some of its people found another. */
  full: 0.55,
  burrows: 0.1,
  /**
   * How long a settlement of ordinary ground lasts (years, to 1/e): sooner by `struck` when
   * something has lately befallen it, and hardly ever a seat or a large town.
   */
  lasts: 6500,
  struck: 22,
  /** Bands that leave a full hall for another mountain: how often a tick, how far (km), and how many go. */
  treks: 0.1,
  trek: 320,
  trekkers: 160,
  /** The share of the years after which ships carry a band to a realm that has few of its race, how often a tick, how far (km), and in how many districts there they are few no more. */
  ships: 0.35,
  voyages: 0.06,
  voyage: 3500,
  landings: 5,
  /** Years after which empty houses are roofed again, if what emptied them was not the ground. */
  haunted: 350,
  /** What a court draws of its realm's people, a port of the trade that lands there, and the most. */
  court: 0.19,
  landing: 0.035,
  greatest: 26_000,
  /** How far a town's pull stays above its place's once court, port and road are gone. */
  faded: 2.4,
  /** Years without another loss after which a smaller town has stopped declining. */
  holds: 90,
  /** Years after which a blow no longer tells why a town is small. */
  told: 100,
} as const;

/** Why a town that burned was left, in the record's words: its ruin is black with soot. */
export const BURNED = 'it had burned down one dry night, and nobody built it up again';

/** The rings of strangeness (D-981): shares of the land's people, by travel from the home seat. */
const RING_SHARES = [0.3, 0.6, 0.85, 1];

export interface Homes {
  seat: number;
  cradles: Cradles;
  ring: Uint8Array;
}

/** The home seat: the coldest temperate, well-peopled region of the largest landmass (D-981); and the cradles. */
export function findHome(sim: Sim): Homes {
  const { land, ground } = sim;
  const s = land.s.regions;
  const onLand = new Map<number, number>();
  for (let i = 0; i < land.count; i++)
    onLand.set(s.landmass[i], (onLand.get(s.landmass[i]) ?? 0) + s.area[i]);
  // Islets share the number −1 and are no landmass.
  if (onLand.size > 1) onLand.delete(-1);
  const main = [...onLand].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  const sorted = Array.from(ground.capacity).sort((a, b) => a - b);
  const well = sorted[Math.floor(sorted.length * 0.6)];
  let seat = -1;
  let best = Infinity;
  for (const least of [2, -6, -40]) {
    for (let i = 0; i < land.count; i++) {
      if (s.landmass[i] !== main || ground.capacity[i] < well || s.temperature[i] < least) continue;
      if (s.temperature[i] < best) [seat, best] = [i, s.temperature[i]];
    }
    if (seat >= 0) break;
  }
  if (seat < 0) seat = ground.capacity.indexOf(Math.max(...ground.capacity));
  const cradles = findCradles(sim, seat);
  // Strangeness grows with the way from the nearest of the three.
  const cost = ground.reach([seat, ...cradles.of.map((c) => c.heart)]);
  const order = Array.from({ length: land.count }, (_, i) => i).sort(
    (a, b) => cost[a] - cost[b] || a - b,
  );
  let total = 0;
  for (const c of ground.capacity) total += c;
  const ring = new Uint8Array(land.count);
  let sum = 0;
  for (const i of order) {
    ring[i] = RING_SHARES.findIndex((x) => sum <= x * total);
    sum += ground.capacity[i];
  }
  return { seat, cradles, ring };
}

/** Travel cost between two homelands, against the common one, where one of them is under the ground. */
const BENEATH = 0.4;

/**
 * The founding peoples (P-073). Each realm's country gets a few homelands: one of its farmers in its
 * heart, then one for each other kind it has where there is land for it, in one family of languages
 * of the realm's own sound. Neutral lands get peoples of their own, each with a language like no other.
 */
export function foundPeoples(sim: Sim, homes: Homes): void {
  const { land, ground, under } = sim;
  const T = PEOPLE_TUNING;
  const r = sim.rng('peoples');
  const { cradles } = homes;
  sim.cradle = Array.from(cradles.at, (k) => (k < 0 ? null : cradles.of[k].base));
  const homelands: number[] = [];
  let near: Float64Array = new Float64Array(land.count).fill(Infinity);
  const fits = Array.from({ length: land.count }, (_, i) => suits(sim, i));
  /** What a region is worth to a people that looks for a home. */
  const worth = (i: number, kind: PeopleKind): number => {
    const feeds = under.feeds(i, ground.capacity[i], wayOf(kind));
    if (feeds < 400 || !under.suits(i, kind)) return 0;
    // Where their children can go: districts beside it, and beside those, that such a people can live in.
    const beside = new Set(ground.ways[i].filter((w) => !w.bySea).map((w) => w.to));
    for (const j of [...beside]) for (const w of ground.ways[j]) if (!w.bySea) beside.add(w.to);
    let room = 0;
    for (const j of beside) if (j !== i && cradles.at[j] === cradles.at[i] && under.suits(j, kind)) room++; // prettier-ignore
    // Frostalver look for the cold woods, where the others are fewer.
    const frost =
      kind === 'frostalver' ? 0.4 + 1.1 * ramp(land.s.regions.temperature[i], 8, -4) : 1;
    const fit = frost * fits[i][wayOf(kind)];
    // On an islet of one district somebody lives all the same.
    return feeds * fit * fit * (0.02 + 0.98 * ramp(room, 1, 9));
  };
  const settleIn = (
    o: { home: number; people: PeopleKind; base: Base | null },
    root: number,
  ): void => {
    const language = sim.names.split(root, { key: `culture/${sim.cultures.length}`, year: 0 });
    addCulture(sim, { ...o, language, parent: -1, ring: homes.ring[o.home] });
    homelands.push(o.home);
    near = ground.reach(homelands);
  };
  const roomy = mainlands(sim, T.room);
  /** A home for a kind among some regions, nearer to the others where there is no better; −1 for none. */
  const homeFor = (kind: PeopleKind, inside: (i: number) => boolean): number => {
    for (let apart: number = T.apart; apart > T.close * 0.7; apart *= 0.7) {
      const gap = apart * (DWELLS[kind] === 'above' ? 1 : BENEATH);
      const at = draw(
        r,
        fits.map((_, i) => (!inside(i) || near[i] < gap || !roomy[i] ? 0 : worth(i, kind))),
      );
      if (at >= 0) return at;
    }
    return -1;
  };

  cradles.of.forEach(({ base, heart }, k) => {
    const root = sim.names.found({ key: `family/${base}`, palette: PALETTE_OF[base], ring: 0, year: 0 }); // prettier-ignore
    const kinds = kindsOf(base);
    const inside = (i: number): boolean => cradles.at[i] === k;
    settleIn({ home: heart, people: kinds[0], base }, root);
    // The kinds with the fewest lands choose first.
    const room = (kind: PeopleKind): number =>
      fits.filter((_, i) => inside(i) && worth(i, kind) > 0).length;
    const rest = kinds.slice(1).map((kind) => ({ kind, room: room(kind) }));
    rest.sort((a, b) => a.room - b.room);
    let own = 1;
    for (const { kind } of rest) {
      const at = homeFor(kind, inside);
      if (at >= 0) settleIn({ home: at, people: kind, base }, root);
      own += at >= 0 ? 1 : 0;
    }
    // A realm with few kinds has a second people of its farmers.
    for (; own < T.least; own++) {
      const at = homeFor(kinds[0], inside);
      if (at < 0) break;
      settleIn({ home: at, people: kinds[0], base }, root);
    }
  });

  const [few, many] = T.neutral;
  const wanted = few + r.int(many - few + 1);
  const taken = new Set<PaletteId>();
  for (let k = 0; k < wanted; k++) {
    const [kind] = kindsOf(null);
    let at = homeFor(kind, (i) => cradles.at[i] < 0);
    // On a land too small for any of this, somebody lives at its seat.
    if (at < 0 && sim.cultures.length === 0) at = homes.seat;
    if (at < 0) break;
    const ring = Math.max(1, homes.ring[at]);
    let pool = PALETTES_OF_RING[ring].filter((p) => !taken.has(p));
    if (pool.length === 0) pool = PALETTES_OF_RING.slice(1).flat().filter((p) => !taken.has(p)); // prettier-ignore
    const palette = r.pick(pool);
    taken.add(palette);
    settleIn({ home: at, people: kind, base: null }, sim.names.found({ key: `family/neutral-${k}`, palette, ring, year: 0 })); // prettier-ignore
  }
}

/**
 * The regions with room round them: those whose land, as far as one can walk within their own cradle,
 * feeds at least some share of the cradle. A people that begins on a small island never becomes one.
 */
function mainlands(sim: Sim, share: number): boolean[] {
  const { land, ground, cradle } = sim;
  const feeds = new Map<Base | null, number>();
  cradle.forEach((b, i) => feeds.set(b, (feeds.get(b) ?? 0) + ground.capacity[i]));
  const out = new Array<boolean>(land.count).fill(false);
  const seen = new Uint8Array(land.count);
  for (let i = 0; i < land.count; i++) {
    if (seen[i]) continue;
    seen[i] = 1;
    const piece = [i];
    let sum = 0;
    for (const x of piece) {
      sum += ground.capacity[x];
      for (const w of ground.ways[x])
        if (!w.bySea && !seen[w.to] && cradle[w.to] === cradle[i]) {
          seen[w.to] = 1;
          piece.push(w.to);
        }
    }
    if (sum >= share * feeds.get(cradle[i])!) for (const x of piece) out[x] = true;
  }
  return out;
}

/** How well a land suits each way of life. */
function suits(sim: Sim, home: number): Record<Way, number> {
  const { land } = sim;
  const s = land.s.regions;
  const rugged = land.ruggedness(home);
  return {
    field: 2.5,
    hall: 0.3 + 2.5 * rugged + 2 * s.ore[home],
    wood: 0.3 + 2 * ramp(s.forest[home], 0.35, 0.8),
    // Farmland with banks to dig under, and no mountain.
    bank: 0.3 + 1.6 * ramp(s.habitability[home], 0.1, 0.4) * (1 - rugged),
    stone: 0.3 + 1.2 * ramp(s.temperature[home], 4, -6) + 0.8 * rugged,
  };
}

function addCulture(
  sim: Sim,
  o: {
    home: number;
    people: PeopleKind;
    base: Base | null;
    language: number;
    parent: number;
    ring: number;
  },
): LiveCulture {
  const id = sim.cultures.length;
  const r = sim.rng('cultures').fork(String(id));
  const parent = o.parent >= 0 ? sim.cultures[o.parent].rec : null;
  const traits = makeTraits(sim, r, o.people, o.home);
  if (parent)
    for (const k of Object.keys(traits) as (keyof typeof traits)[])
      traits[k] = parent.traits[k] * 0.65 + traits[k] * 0.35;
  const near = sim.ground.ways[o.home].filter((w) => !w.bySea).map((w) => w.to);
  const [stone, stoneBecause] = stoneOf(sim.land, o.home, near);
  const live: LiveCulture = {
    rec: {
      id,
      name: 0,
      people: o.people,
      base: o.base,
      language: o.language,
      parent: o.parent,
      born: sim.year,
      died: -1,
      homeland: o.home,
      ring: o.ring,
      traits,
      traitsAtBirth: { ...traits },
      values: valuesOf(traits),
      stone,
      stoneBecause,
      motifs: motifsOf(sim, r, o.home, parent?.motifs ?? [], o.people),
      burial: burialOf(sim, r, o.home, o.people),
      building: buildingOf(sim, r, o.home, o.people, o.base),
      customs: customsOf(sim, r.fork('customs'), o.home, o.people, parent?.customs),
      school: null,
      crafts: [...(parent?.crafts ?? [])],
      bornEvent: 0,
    },
    regions: 0,
    people: 0,
    lastSplit: sim.year,
    schooled: -1,
    heart: o.home,
  };
  sim.cultures.push(live);
  return live;
}

/** Names a culture once its event is known. */
function nameCulture(sim: Sim, c: LiveCulture, event: number): void {
  c.rec.bornEvent = event;
  c.rec.name = sim.names.coin({
    entity: `culture/${c.rec.id}`,
    type: 'people',
    language: c.rec.language,
    year: sim.year,
    reason: { event },
    licensed: peopleConcepts(sim, c.rec.homeland, c.rec.traits),
  }).id;
}

/** How a people came through the first dark, where the land allows it. */
const ARRIVALS: [(sim: Sim, i: number, kind: PeopleKind) => boolean, string][] = [
  [
    (_, __, kind) => wayOf(kind) === 'hall',
    'had shut themselves in the mountain before the dark, and opened their gate again in',
  ],
  [
    (_, __, kind) => wayOf(kind) === 'bank',
    'had sat out the dark under the hills with their seed corn, and opened their doors again in',
  ],
  [
    (sim, i) => sim.land.cavesIn[i].length > 0,
    'had sat out the dark in caves, and lit their first fires under the sky in',
  ],
  [
    (sim, i) => sim.land.s.regions.coast[i] > 0.3,
    'had sat out the dark in boats drawn up on the shore, and lit their fires in',
  ],
  [
    (sim, i) => sim.land.ruggedness(i) > 0.5,
    'came down from the heights when the sky was quiet, and lit their fires in',
  ],
  [
    (sim, i) => sim.land.s.regions.forest[i] > 0.4,
    'had hidden under the trees until the sky was quiet, and lit their fires in',
  ],
  [
    (sim, i) => sim.land.s.regions.river[i] > 5,
    'followed the river through the dark, and lit their fires in',
  ],
  [() => true, 'walked through the dark with what they could carry, and lit their fires in'],
  [() => true, 'gathered in the dark after the sundering and lit their fires in'],
];

/** How many of them are one kind's own. */
const OWN_ARRIVALS = 2;

/** The founding peoples step out of the dark after the sundering. */
export function settleHomelands(sim: Sim, sundering: number): void {
  const told = ARRIVALS.map(() => 0);
  for (const c of [...sim.cultures]) {
    const home = c.rec.homeland;
    sim.people[home] = Math.min(1500, Math.max(300, sim.carries(home, wayOf(c.rec.people)) * 0.9));
    // The way least told so far, the first of them that is true of the land; those of one kind alone first.
    let way = -1;
    ARRIVALS.forEach(([fits], k) => {
      if (way >= 0 && (way < OWN_ARRIVALS || told[k] >= told[way])) return;
      if (fits(sim, home, c.rec.people)) way = k;
    });
    told[way]++;
    const e = sim.emit(
      'people-arises',
      home,
      `The {culture/${c.rec.id}}, a people of ${sim.raceOf(c.rec.id)}, ${ARRIVALS[way][1]} {region/${home}}`,
      {
        who: [['founder', `culture/${c.rec.id}`]],
        because: [
          { event: sundering, how: 'the old world had ended' },
          { fact: homeWords(sim, home) },
        ],
        effects: [{ what: 'founded', ref: `culture/${c.rec.id}` }],
        weight: 0.6,
      },
    );
    nameCulture(sim, c, e.id);
    sim.setCulture(home, c.rec.id, e.id);
    // Those who sat out the dark in a cave remember which.
    if (ARRIVALS[way][1].includes('in caves')) openCave(sim, sim.land.cavesIn[home][0], e.id);
    settle(sim, home, [{ event: e.id, how: 'the people had come through the dark there' }]);
    nameFeatures(sim, home, e.id);
  }
}

/** Why a region is good to live in, from what the snapshot says of it. */
function homeWords(sim: Sim, i: number): string {
  const s = sim.land.s.regions;
  const parts: string[] = [];
  if (s.river[i] > 5) parts.push('a river that does not fail');
  if (sim.ground.harbor[i] > 0.4) parts.push('a good harbor');
  if (s.ore[i] > 0.4) parts.push('ore in the hills');
  if (s.salt[i] > 0.3) parts.push('salt');
  if (s.forest[i] > 0.4) parts.push('timber');
  const biome = sim.land.biome[i];
  if (parts.length === 0) return `the land there is ${biome}`;
  return `the land there has ${parts.slice(0, 2).join(' and ')}`;
}

// ---- Growth and movement ----

interface Flip {
  to: number;
  from: number;
  realm: number;
  regions: number[];
  /** Those of them whose minority stays: it lives under or over the people that changed. */
  kept: Set<number>;
}

export function growPeoples(sim: Sim): void {
  const { land, ground, people } = sim;
  const r = sim.rng('growth');
  const T = PEOPLE_TUNING;
  const n = land.count;
  const full = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = people[i];
    const k = sim.carries(i);
    sim.waste[i] *= 0.93;
    if (p <= 0) continue;
    const x = k > 0 ? p / k : 10;
    full[i] = x;
    people[i] = x <= 1 ? p + T.growth * p * (1 - x) : p - T.dying * p * (1 - 1 / x);
    if (people[i] < 15) {
      people[i] = 0;
      empty(sim, i);
    }
  }

  // Those the land no longer feeds, or who flee it, go where there is room.
  const seaReach = 40 + sim.year * 0.14;
  const arrivals: { from: number; to: number; count: number }[] = [];
  /** How many a region would feed if some of a kind came to it; none where they cannot live. */
  const roomFor = (to: number, kind: PeopleKind): number => {
    if (!sim.under.suits(to, kind) || (wayOf(kind) === 'hall' && barred(sim, to))) return 0;
    const there = sim.kindIn(to);
    if (there === undefined || wayOf(there) === wayOf(kind)) return sim.carries(to, wayOf(kind));
    // Those who are there already eat too; who digs has room beneath them.
    const now = sim.carries(to);
    return wayOf(kind) === 'hall' ? Math.max(now, sim.carries(to, 'hall')) : now;
  };
  for (let i = 0; i < n; i++) {
    const p = people[i];
    if (p < 100 || full[i] < 0.25) continue;
    let to = -1;
    let score = 0;
    let cost = 1;
    const kind = sim.kindIn(i)!;
    for (const w of ground.ways[i]) {
      if (w.bySea && w.cost > seaReach) continue;
      const k = roomFor(w.to, kind);
      if (k < 30) continue;
      const room = full[i] - people[w.to] / k;
      if (room < 0.15) continue;
      const c = sim.culture[w.to];
      const abroad = sim.astray(w.to, sim.culture[i]) ? PEOPLE_TUNING.foreign : 1;
      const kin = (c < 0 ? 1.3 : c === sim.culture[i] ? 1 : 0.35) * abroad;
      const v = (room * kin * Math.sqrt(k)) / (w.bySea ? w.cost * 2.5 : w.cost);
      if (v > score) [to, score, cost] = [w.to, v, w.cost];
    }
    if (to < 0) continue;
    const room = Math.min(1, full[i] - people[to] / Math.max(1, roomFor(to, kind)));
    // Few leave their own cradle for another's, where every hearth has other tales (P-073).
    const few = sim.astray(to, sim.culture[i]) ? PEOPLE_TUNING.foreign : 1;
    let count = p * T.moves * room * Math.min(1, land.step / cost) * few;
    if (people[to] <= 0) {
      // Empty land is settled by a band that sets out together, or not at all.
      if (p < 130 || !r.chance(0.8 * room * few)) continue;
      count = Math.max(T.band, Math.min(count * 2, 200));
    }
    if (count >= 1) arrivals.push({ from: i, to, count });
  }
  for (const a of arrivals) {
    const count = Math.min(a.count, people[a.from] * 0.4);
    people[a.from] -= count;
    arrive(sim, a.from, a.to, count);
  }
  trek(sim, full, seaReach);
  voyage(sim);
  mingle(sim);
}

/**
 * A full mountain sends a band to another one, days away over land that has none: halls lie
 * scattered, and their people spread from height to height where farmers spread from field to field.
 */
function trek(sim: Sim, full: Float64Array, seaReach: number): void {
  const T = PEOPLE_TUNING;
  const r = sim.rng('treks');
  const { people, under, ground } = sim;
  for (let i = 0; i < sim.land.count; i++) {
    if (people[i] < 4 * T.trekkers || full[i] < 0.8 || sim.shareOf(i, 'hall') < 0.5) continue;
    if (sim.wayIn(i) !== 'hall' || !r.chance(T.treks)) continue;
    const far = ground.reach([i], Math.min(T.trek, 120 + seaReach));
    const at = draw(
      r,
      Array.from(far, (d, j) => {
        if (j === i || d === Infinity || !under.can.hall[j] || barred(sim, j)) return 0;
        const there = sim.kindIn(j);
        // A mountain that has its people already, or whose folk just moved in, is not empty rock.
        if (sim.shareOf(j, 'hall') > 0.02) return 0;
        const room = sim.carries(j, 'hall') - (there === undefined ? people[j] : 0.5 * people[j]);
        return room < 2 * T.trekkers ? 0 : room / (60 + d);
      }),
    );
    if (at < 0 || (sim.astray(at, sim.culture[i]) && !r.chance(T.foreign))) continue;
    people[i] -= T.trekkers;
    if (sim.culture[at] >= 0) {
      const culture = sim.culture[i];
      arrive(sim, i, at, T.trekkers);
      if (sim.minority[at] === culture && sim.standingOf(at, 'hall').length === 0)
        settle(sim, at, [{ fact: `the halls of ${sim.place(i)} were full, and there was rock here nobody had cut` }], culture, i); // prettier-ignore
    } else arrive(sim, i, at, T.trekkers);
  }
}

/**
 * Those who dig go by ship, once ships are fit for it, to another realm's country where few or none
 * of their race live: the farmers there have the fields, and the rock and the banks are free (P-075).
 */
function voyage(sim: Sim): void {
  const T = PEOPLE_TUNING;
  if (sim.year < T.ships * sim.end) return;
  const r = sim.rng('voyages');
  const { land, people, ground } = sim;
  const n = land.count;
  /** How many of a race live in a district. */
  const of = (i: number, kind: PeopleKind): number => {
    const less = sim.minority[i] >= 0 ? sim.minorityShare[i] : 0;
    return (
      people[i] *
      ((sim.kindIn(i) === kind ? 1 - less : 0) +
        (less > 0 && sim.cultures[sim.minority[i]].rec.people === kind ? less : 0))
    );
  };
  for (const kind of PEOPLES) {
    const dwelling = DWELLS[kind];
    if (dwelling === 'above') continue;
    for (const base of BASES) {
      if (kindsOf(base).includes(kind) || !r.chance(T.voyages)) continue;
      let from = -1;
      let there = 0;
      for (let i = 0; i < n && there < T.landings; i++) {
        const x = of(i, kind);
        if (x < 1) continue;
        if (sim.cradle[i] === base) there++;
        else if (x > 4 * T.trekkers && (from < 0 || x > of(from, kind))) from = i;
      }
      if (there >= T.landings || from < 0) continue;
      const far = ground.reach([from], T.voyage);
      const at = draw(
        r,
        Array.from(far, (d, j) => {
          if (sim.cradle[j] !== base || d === Infinity || !sim.under.suits(j, kind)) return 0;
          if (sim.shareOf(j, dwelling) > 0.02 || (dwelling === 'hall' && barred(sim, j))) return 0;
          const room = sim.carries(j, wayOf(kind)) - (dwelling === 'hall' ? 0.5 : 0.8) * people[j];
          return room < 2 * T.trekkers ? 0 : room / (200 + d);
        }),
      );
      if (at < 0) continue;
      const own = sim.kindIn(from) === kind;
      const left = of(from, kind) - T.trekkers;
      const culture = own ? sim.culture[from] : sim.minority[from];
      people[from] -= T.trekkers;
      if (sim.minority[from] >= 0) sim.minorityShare[from] = own ? 1 - left / people[from] : left / people[from]; // prettier-ignore
      const rock = dwelling === 'hall' ? 'rock there nobody had cut' : 'banks there nobody had dug';
      arrive(sim, from, at, T.trekkers, culture, [
        { fact: `the ships of the day went as far as that, and a skipper had told of ${rock}` },
      ]);
    }
  }
}

/** People of one region come to live in another. */
export function arrive(
  sim: Sim,
  from: number,
  to: number,
  count: number,
  culture = sim.culture[from],
  /** Why they dig beneath the people of `to`, for a band that comes to live there under the ground. */
  beneath?: Cause[],
): void {
  const was = sim.people[to];
  sim.people[to] = was + count;
  if (sim.culture[to] < 0) {
    const why = sim.causesOf(sim.blowsOn(from, DWELLS[sim.cultures[culture].rec.people]), 2, 0.15);
    const because: Cause[] =
      why.length > 0 ? why : [{ fact: `${sim.place(from)} fed no more than it had` }];
    const s = settle(sim, to, because, culture, from);
    if (s) nameFeatures(sim, to, sim.settlements[s - 1].rec.states[0].event);
    else {
      // No place there is fit for a village: they live in tents and on single farms.
      const e = sim.emit(
        'migration',
        to,
        `Some of the {culture/${culture}} went from ${sim.place(from)} into empty land and lived there in scattered farms`,
        {
          who: [['settler', `culture/${culture}`]],
          because,
          effects: [{ what: 'gained', ref: `culture/${culture}`, amount: 1, text: 'district' }],
          weight: 0.04,
        },
      );
      sim.setCulture(to, culture, e.id);
    }
    return;
  }
  if (sim.culture[to] === culture) {
    sim.minorityShare[to] *= was / (was + count);
    return;
  }
  if (beneath && !lodges(sim, to) && sim.minority[to] !== culture)
    [sim.minority[to], sim.minorityShare[to]] = [culture, count / (was + count)];
  else addMinority(sim, to, culture, count / (was + count));
  if (beneath) settle(sim, to, beneath, culture, from);
}

/** Whether the minority of a region has a home of its own there, under the ground beside the others. */
export function lodges(sim: Sim, region: number): boolean {
  const m = sim.minority[region];
  if (m < 0 || sim.culture[region] < 0) return false;
  const own = DWELLS[sim.cultures[m].rec.people];
  return own !== DWELLS[sim.kindIn(region)!] && sim.standingOf(region, own).length > 0;
}

function addMinority(sim: Sim, region: number, culture: number, share: number): void {
  if (sim.minority[region] === culture)
    sim.minorityShare[region] = sim.minorityShare[region] * (1 - share) + share;
  else if (
    sim.minority[region] < 0 ||
    (sim.minorityShare[region] < share && !lodges(sim, region))
  ) {
    sim.minority[region] = culture;
    sim.minorityShare[region] = Math.max(share, 0.01);
  }
  // Who has halls or fields of their own beside a people of the other sort does not melt into it.
  else if (!lodges(sim, region)) sim.minorityShare[region] -= share * 0.5;
}

/** Two peoples share a district, one over the ground and one under it: each comes to what it can live on. */
function abide(sim: Sim, i: number): void {
  const { fields } = UNDER_TUNING;
  const kind = sim.kindIn(i)!;
  const less = sim.cultures[sim.minority[i]].rec.people;
  // The bread of a court or a port draws those whose town it comes to.
  const town = townOf(sim, i);
  let to: number = UNDER_TUNING.lodgers;
  if (wayOf(kind) === 'hall' || wayOf(less) === 'hall') {
    // The mountain feeds the one, the fields the other.
    const above = sim.ground.capacity[i] * sim.skill;
    const under = sim.under.table[i] * sim.skill + sim.under.bread[i];
    const court = town === 'hall' ? sim.fed[i] : 0;
    const halls = (under + court + 0.1 * fields * above) / Math.max(1, under + above + sim.fed[i]);
    to = Math.min(0.9, wayOf(less) === 'hall' ? halls : 1 - halls);
  } else if (town === DWELLS[less]) {
    to = Math.min(0.9, to + ((1 - to) * sim.fed[i]) / Math.max(1, sim.people[i], sim.fed[i]));
  }
  sim.minorityShare[i] += (to - sim.minorityShare[i]) * UNDER_TUNING.shift;
}

/** Subjects take the speech of those who rule them, and settlers in number bring their own. */
function mingle(sim: Sim): void {
  const flips = new Map<string, Flip>();
  for (let i = 0; i < sim.land.count; i++) {
    const c = sim.culture[i];
    if (c < 0) continue;
    const realm = sim.owner[i];
    const ruling = realm >= 0 ? sim.realms[realm].rec.culture : -1;
    // A rule teaches its speech to those of its own race who belong to the same realm, or to none. It
    // makes nobody another race, and only a country makes another realm's clans its own (`takeRoot`).
    const [own, over] = [sim.cultures[c].rec, ruling >= 0 ? sim.cultures[ruling].rec : null];
    const teaches =
      over !== null &&
      ruling !== c &&
      over.people === own.people &&
      (over.base === own.base || own.base === null);
    if (teaches) {
      // Faster in an open culture and near the capital, slower among the insular.
      const near = 1 - 0.6 * clamp01(sim.realms[realm].far[i] / 400);
      const yields = 1 - 0.5 * Math.max(0, sim.cultures[c].rec.traits.insularity);
      // A people in the cradle of its own kind holds to its speech under a stranger's rule.
      const holds = sim.astray(i, ruling) && !sim.astray(i, c) ? PEOPLE_TUNING.keeps : 1;
      const step = 0.018 * near * yields * holds;
      // Where others live beneath them or over them, those are the minority still.
      if (sim.minority[i] !== ruling && lodges(sim, i)) {
        if (sim.teacher[i] !== ruling) [sim.teacher[i], sim.taught[i]] = [ruling, 0];
        sim.taught[i] += step * (1 - sim.taught[i]);
      } else addMinority(sim, i, ruling, step);
    } else sim.taught[i] *= 0.985;
    if (sim.minority[i] >= 0 && lodges(sim, i)) abide(sim, i);
    else if (sim.minority[i] >= 0 && !teaches) {
      sim.minorityShare[i] *= 0.985;
      if (sim.minorityShare[i] < 0.005) sim.minority[i] = -1;
    }
    const more = sim.minorityShare[i] > 0.5;
    if (!more && sim.taught[i] <= 0.5) continue;
    const to = more ? sim.minority[i] : sim.teacher[i];
    if (!more) sim.taught[i] = 0;
    if (!more && (to !== ruling || sim.cultures[to].rec.died >= 0)) continue;
    if (sim.cultures[to].rec.died >= 0 || !sim.under.suits(i, sim.cultures[to].rec.people)) {
      sim.minority[i] = -1;
      sim.minorityShare[i] = 0;
      continue;
    }
    const key = `${c}>${to}@${ruling === to ? realm : -1}`;
    let f = flips.get(key);
    if (!f)
      flips.set(
        key,
        (f = { to, from: c, realm: ruling === to ? realm : -1, regions: [], kept: new Set() }),
      );
    f.regions.push(i);
    if (!more) f.kept.add(i);
  }
  for (const f of flips.values()) {
    const at = f.regions.reduce((a, b) => (sim.people[b] > sim.people[a] ? b : a));
    const more = f.regions.length - 1;
    const many = more > 0 ? ` and ${counted(more, 'other district')}` : '';
    const taken = sim.lastOwnerEvent[at];
    const long = taken < 0 || sim.year - sim.events[taken].year >= 40;
    const e = sim.emit(
      'migration',
      at,
      f.realm >= 0
        ? `${long ? 'After generations' : 'Within a lifetime'} under {realm/${f.realm}}, the people of ${sim.place(at)}${many} spoke as the {culture/${f.to}} do`
        : `The {culture/${f.to}} had come to outnumber the {culture/${f.from}} in ${sim.place(at)}${many}`,
      {
        who: [
          ['settler', `culture/${f.to}`],
          ['settled', `culture/${f.from}`],
          ...(f.realm >= 0 ? ([['ruler', `realm/${f.realm}`]] as const) : []),
        ],
        because:
          f.realm >= 0 && taken >= 0
            ? [{ event: taken, how: `{realm/${f.realm}} had come to rule there` }]
            : [{ fact: 'there was land to be had there, and they came for it year after year' }],
        effects: [
          { what: 'gained', ref: `culture/${f.to}`, amount: f.regions.length, text: 'districts' },
          { what: 'lost', ref: `culture/${f.from}`, amount: f.regions.length, text: 'districts' },
        ],
        weight: 0.08 + Math.min(0.3, f.regions.length * 0.02),
      },
    );
    for (const i of f.regions) turnRegion(sim, i, f.to, e.id, f.kept.has(i));
  }
}

/**
 * A region changes its people and the places are named anew. The old become the minority, or, where
 * another lives beneath or over them (`kept`), they speak as the new do.
 */
function turnRegion(sim: Sim, i: number, to: number, event: number, kept: boolean): void {
  const old = sim.culture[i];
  sim.setCulture(i, to, event);
  if (!kept) {
    sim.minority[i] = old;
    sim.minorityShare[i] = Math.min(0.45, Math.max(0, 1 - sim.minorityShare[i]));
  }
  const r = sim.rng('takeover');
  const dwelling = DWELLS[sim.cultures[to].rec.people];
  for (const id of sim.standing[i]) {
    const s = sim.settlements[id];
    // Whoever still lives under the others, or over them, keeps the name they gave it.
    if (s.site.dwelling !== dwelling) continue;
    // A great town keeps its name more often than a village does.
    const keep = 1 + ramp(s.people, 500, 8000) * 2;
    const how: Takeover[] = ['adopted', 'reinterpreted', 'translated', 'replaced'];
    const pick = how[draw(r, [0.5 * keep, 0.18, 0.17, 0.15])];
    rename(sim, id, pick, to, event);
  }
}

function rename(sim: Sim, id: number, how: Takeover, culture: number, event: number): void {
  const s = sim.settlements[id];
  const name = sim.names.takeover({
    entity: `settlement/${id}`,
    type: 'settlement',
    language: sim.tongue(culture),
    year: sim.year,
    reason: { event },
    licensed: sim.ground.concepts(s.rec.region, s.site),
    from: sim.settlementName(id),
    how,
  });
  if (s.rec.names[s.rec.names.length - 1].name !== name.id)
    s.rec.names.push({ year: sim.year, name: name.id });
}

// ---- Settlements ----

/** What the time makes of a kind of place: heights are for the early years, harbors for the late. */
const FASHION: Partial<Record<PlaceKind, readonly [early: number, late: number]>> = {
  hilltop: [2.2, 0.5],
  harbor: [0.8, 2],
  ford: [1, 1.5],
};

/** A place on its last day, and the larger one nearby its people go to, −1 for none. */
interface Leaving {
  sim: Sim;
  region: number;
  s: LiveSettlement;
  to: number;
}
/** Why people gave a place up for good, where it is true, and at which kinds of place. */
interface Ending {
  key: string;
  kind?: readonly PlaceKind[];
  /** True only of places above the ground. */
  sky?: true;
  when?: (x: Leaving) => boolean;
  why: (x: Leaving) => Cause;
}
const fact = (text: string) => (): Cause => ({ fact: text });
const site = (x: Leaving): LiveSettlement['site'] | undefined => x.sim.settlements[x.to]?.site;
const ENDINGS: readonly Ending[] = [
  {
    key: 'cart',
    kind: ['hilltop'],
    when: ({ sim, region }) => sim.owner[region] >= 0,
    why: fact(
      'the hilltop was hard to reach with a cart, and there was less to fear below by then',
    ),
  },
  { key: 'hill well', kind: ['hilltop'], why: fact('the well on the hilltop had gone dry') },
  {
    key: 'wind',
    kind: ['hilltop'],
    why: fact('the wind took the roofs off the hilltop once too often'),
  },
  {
    key: 'slide',
    kind: ['hilltop'],
    when: ({ sim, region }) => sim.land.s.regions.relief[region] > 25,
    why: fact('the slope had slid and taken the lower houses with it'),
  },
  {
    key: 'bed',
    kind: ['river bank', 'ford'],
    why: fact('the river had moved its bed and the landing silted up'),
  },
  {
    key: 'flood',
    kind: ['river bank', 'ford'],
    why: fact('the river had come into the houses three springs in a row'),
  },
  {
    key: 'bank',
    kind: ['river bank', 'ford'],
    why: fact('the river had eaten its bank away up to the doorsteps'),
  },
  {
    key: 'fever',
    kind: ['river bank', 'ford'],
    when: ({ sim, region }) => sim.land.s.regions.temperature[region] > 14,
    why: fact('a fever came up off the water meadows there every summer'),
  },
  {
    key: 'harbor',
    kind: ['harbor'],
    why: fact('the harbor had silted up, and the ships went elsewhere'),
  },
  { key: 'silt', kind: ['cove'], why: fact('the cove had silted up and boats no longer came') },
  {
    key: 'surge',
    kind: ['cove'],
    why: fact('the sea had taken the lowest houses in an autumn storm'),
  },
  { key: 'fish', kind: ['cove'], why: fact('the fish no longer came into the cove') },
  {
    key: 'keels',
    kind: ['cove'],
    when: ({ sim }) => sim.year > 0.4 * sim.end,
    why: fact('the ships of the day drew too much water for the cove'),
  },
  { key: 'wells', kind: ['open ground'], why: fact('the wells there gave out') },
  {
    key: 'soil',
    kind: ['open ground'],
    why: fact('its fields were worn out and gave less each year'),
  },
  {
    key: 'dust',
    kind: ['open ground'],
    when: ({ sim, region }) => sim.land.s.regions.moisture[region] < 0.35,
    why: fact('the dust blew over its fields faster than they could be dug out'),
  },
  {
    key: 'wet',
    kind: ['open ground'],
    when: ({ sim, region }) => sim.land.s.regions.moisture[region] > 0.6,
    why: fact('it lay low, and the water stood between the houses every spring'),
  },
  {
    key: 'vein',
    kind: ['mountain hall'],
    when: ({ sim, region }) => sim.land.s.regions.ore[region] > 0.1,
    why: fact('the vein they had followed into the mountain ran out'),
  },
  {
    key: 'water',
    kind: ['mountain hall', 'cave'],
    when: ({ sim, region }) => sim.land.s.regions.moisture[region] > 0.35,
    why: fact('water rose in the lower halls faster than it could be carried out'),
  },
  {
    key: 'roof',
    kind: ['mountain hall'],
    why: fact('a roof came down in the oldest hall, and nobody trusted the others after'),
  },
  {
    key: 'smoke',
    kind: ['mountain hall', 'cave'],
    why: fact('the shafts had closed, and the smoke of the fires no longer found its way out'),
  },
  {
    key: 'carts',
    kind: ['mountain hall', 'cave'],
    when: ({ sim, region }) => sim.under.bread[region] < 60,
    why: fact('few carts of grain came so far up, and the herds did not feed them all'),
  },
  {
    key: 'slip',
    kind: ['low hill'],
    why: fact('the bank slid one wet spring and closed half the doors'),
  },
  {
    key: 'seep',
    kind: ['low hill'],
    when: ({ sim, region }) => sim.land.s.regions.moisture[region] > 0.45,
    why: fact('water seeped through the roofs every spring'),
  },
  {
    key: 'plow',
    kind: ['low hill'],
    when: ({ sim, region }) => sim.year > 0.3 * sim.end && sim.people[region] > 600,
    why: fact('the fields above were plowed deeper every year, until roots and light came in'),
  },
  {
    key: 'roots',
    kind: ['low hill'],
    when: ({ sim, region }) => sim.land.s.regions.forest[region] > 0.3,
    why: fact('the roots of the wood had broken the roofs'),
  },
  // Nobody knows: what became of them is a riddle (`riddles.ts`).
  {
    key: 'gone',
    when: ({ s, sim }) => s.people < 260 && sim.rng('endings').chance(0.3),
    why: fact('nobody who went to look could say where they had gone'),
  },
  // What the land and the time do to any place.
  {
    key: 'fire',
    sky: true,
    when: ({ sim, region }) => sim.land.s.regions.moisture[region] < 0.7,
    why: fact(BURNED),
  },
  {
    key: 'wood',
    when: ({ sim, region }) => sim.land.s.regions.forest[region] < 0.12,
    why: fact('there was no wood left to burn within half a day of it'),
  },
  {
    key: 'young',
    when: ({ sim, s, to }) => to >= 0 && sim.settlements[to].people > 1.5 * s.people,
    why: ({ to }) => ({
      fact: `its young people had gone to {settlement/${to}} one after another, and only the old were left`,
    }),
  },
  {
    key: 'road',
    when: ({ sim, to }) => to >= 0 && sim.roads.some((x) => x.ends.includes(to)),
    why: ({ sim, to }) => ({
      event: sim.roads.findLast((x) => x.ends.includes(to))!.event,
      how: `the new road went by {settlement/${to}}, and nobody came past the old place any more`,
    }),
  },
  {
    key: 'port',
    sky: true,
    when: (x) => !x.sim.ground.isPort(x.s.site) && x.sim.ground.isPort(site(x)),
    why: ({ to }) => ({ fact: `the ships put in at {settlement/${to}}, and the trade was there` }),
  },
  {
    key: 'mill',
    sky: true,
    when: (x) => !x.s.site.river && site(x)?.river === true,
    why: ({ to }) => ({ fact: `{settlement/${to}} had the river to turn its mills` }),
  },
  {
    key: 'dues',
    when: ({ sim, region }) => sim.owner[region] >= 0 && sim.realms[sim.owner[region]].stress > 0.4,
    why: ({ sim, region }) => ({
      fact: `{realm/${sim.owner[region]}} asked more of it in bad years than its fields gave`,
    }),
  },
  {
    key: 'shard',
    when: ({ sim, region }) => sim.corruption[region] > 0.15,
    why: ({ sim, region }) => {
      const k = sim.corrupter[region];
      const { events } = sim.shards[k].rec;
      return { event: events[events.length - 1], how: `{shard/${k}} had turned the ground there` };
    },
  },
];

/**
 * How an old place ends that nothing has struck of late: by one of the endings that are true of it, and
 * not one that a place near it had. They give the ground up for good.
 */
function endingOf(x: Leaving): { key: string; why: Cause } {
  const { sim, region, s } = x;
  const near = new Set(
    [region, ...sim.ground.ways[region].map((w) => w.to)].flatMap((i) =>
      sim.ruined[i].map((id) => sim.settlements[id].spent),
    ),
  );
  const fits = ENDINGS.filter(
    (e) =>
      (e.kind === undefined || e.kind.includes(s.site.kind)) &&
      !(e.sky && s.rec.under) &&
      (!e.when || e.when(x)),
  );
  const fresh = fits.filter((e) => !near.has(e.key));
  const pool = fresh.length > 0 ? fresh : fits;
  const weights = pool.map((e) => (e.kind === undefined ? 0.55 : 1));
  const end = pool[draw(sim.rng('endings'), weights)];
  return { key: end.key, why: end.why(x) };
}

/**
 * Founds a settlement in a region, or people an old one again. Returns its number + 1, or 0 where
 * no site is left.
 */
export function settle(
  sim: Sim,
  region: number,
  because: Cause[],
  settlers = sim.culture[region],
  from = -1,
  only?: LiveSettlement['site'],
): number {
  const r = sim.rng('settling');
  const dwelling = DWELLS[sim.cultures[settlers].rec.people];
  if (dwelling === 'hall' && barred(sim, region)) return 0;
  const sites = sim.land.sitesOf(region, dwelling);
  const stands = new Set(sim.standing[region].map((id) => sim.settlements[id].site));
  const late = sim.year / sim.end;
  const empty = new Map(
    sim.ruined[region].map((id) => [sim.settlements[id].site, sim.settlements[id]]),
  );
  const at = draw(
    r,
    sites.map((s) => {
      const old = empty.get(s);
      if (stands.has(s) || old?.spent || (only && s !== only)) return 0;
      if (old && sim.year - lastState(old).year < PEOPLE_TUNING.haunted) return 0;
      const [first, last] = FASHION[s.kind] ?? [1, 1];
      return s.weight * lerp(first, last, late) * (old ? 0.35 : 1);
    }),
  );
  if (at < 0) return 0;
  const site = sites[at];
  const ruin = sim.ruined[region].find((id) => sim.settlements[id].site === site);
  if (ruin !== undefined) return refound(sim, ruin, settlers, because) + 1;
  const id = sim.settlements.length;
  const first = sim.standing[region].length === 0 && sim.culture[region] < 0;
  const beside = !first && sim.culture[region] >= 0 && settlers !== sim.culture[region];
  const e = sim.emit(
    'settlement-founded',
    region,
    foundingWords(sim, {
      folk: `{culture/${settlers}}`,
      at: `{settlement/${id}}`,
      kind: site.kind,
      dwelling,
      ...(from >= 0
        ? {
            from: sim.place(from),
            into: beside ? `among the {culture/${sim.culture[region]}}` : 'into empty land',
          }
        : {}),
    }),
    {
      who: [
        ['founder', `culture/${settlers}`],
        ...(sim.owner[region] >= 0 ? ([['realm', `realm/${sim.owner[region]}`]] as const) : []),
      ],
      because,
      effects: [{ what: 'founded', ref: `settlement/${id}` }],
      weight: first ? 0.12 : 0.05,
      settlement: id,
    },
  );
  const name = sim.names.coin({
    entity: `settlement/${id}`,
    type: 'settlement',
    language: sim.tongue(settlers),
    year: sim.year,
    reason: { event: e.id },
    licensed: sim.ground.concepts(region, site),
  });
  sim.spots.push(...site.dir);
  sim.settlements.push({
    rec: {
      id,
      names: [{ year: sim.year, name: name.id }],
      place: site.place,
      kind: site.kind,
      region,
      dir: [...site.dir],
      founded: sim.year,
      culture: settlers,
      states: [{ year: sim.year, state: 'thriving', event: e.id }],
      people: [],
      peak: 0,
      events: [e.id],
      under: dwelling !== 'above',
      cave: site.cave,
      levels: 0,
      depth: 0,
      digs: [],
      above: 0,
    },
    site,
    // Some places have luck, and the first in a region has a start on the rest.
    pull: site.weight * r.range(0.45, 1.55) * (first ? 1.5 : 1),
    people: 0,
    state: 'thriving',
    noted: -1,
    best: { people: 0, year: sim.year, events: sim.events.length },
    least: { people: 0, year: sim.year },
    leftBy: -1,
    dug: 0,
    spent: '',
    life: newLife(sim, id, r),
  });
  dig(sim, sim.settlements[id], 0);
  makeHome(sim, sim.settlements[id], settlers, e);
  joinIn(sim, region, id);
  if (sim.culture[region] < 0) sim.setCulture(region, settlers, e.id);
  share(sim, region);
  return id + 1;
}

export function refound(sim: Sim, id: number, settlers: number, because: Cause[]): number {
  const s = sim.settlements[id];
  const { region } = s.rec;
  const left = lastState(s);
  const long = sim.year - left.year > 90;
  const words = walledUp(sim, id)
    ? 'took down the wall in the gate'
    : againWords(sim, s.site.dwelling, long);
  // Where something was driven out of it in living memory, that is why.
  const free = freedBy(sim, id);
  const e = sim.emit(
    'settlement-refounded',
    region,
    `The {culture/${settlers}} ${words} of {settlement/${id}} and lived there again`,
    {
      who: [['founder', `culture/${settlers}`]],
      because: [
        ...(free ? [free] : because),
        {
          event: left.event,
          how: `${free ? 'nobody had lived there' : 'the place had stood empty'} since ${left.year}`,
        },
      ],
      effects: [{ what: 'founded', ref: `settlement/${id}`, text: 'again' }],
      weight: 0.12,
      settlement: id,
    },
  );
  setState(sim, s, 'thriving', e.id);
  s.life = newLife(sim, id, sim.rng('towns'));
  hallAgain(sim, id, e.id);
  makeHome(sim, s, settlers, e);
  sim.ruined[region].splice(sim.ruined[region].indexOf(id), 1);
  joinIn(sim, region, id);
  if (sim.culture[region] < 0) sim.setCulture(region, settlers, e.id);
  const old = sim.names.names[sim.settlementName(id)];
  const was = sim.names.formAt(old.id, sim.year);
  const same = old.language === sim.tongue(settlers);
  rename(
    sim,
    id,
    same ? 'adopted' : sim.rng('takeover').pick(['adopted', 'reinterpreted', 'replaced']),
    settlers,
    e.id,
  );
  // Under a new name, the sentence says which place it was.
  if (sim.names.formAt(sim.settlementName(id), sim.year) !== was)
    e.text = `The {culture/${settlers}} ${words} of ${was}, and called the place {settlement/${id}}`;
  share(sim, region);
  return id;
}

function setState(sim: Sim, s: LiveSettlement, state: LiveSettlement['state'], e: number): void {
  s.state = state;
  s.rec.states.push({ year: sim.year, state, event: e });
  s.rec.events.push(e);
  // A decline is over when the place is as large again as before it.
  if (state !== 'declining') measure(sim, s);
  s.least = { people: s.people, year: sim.year };
}

const lastState = (s: LiveSettlement): Settlement['states'][number] =>
  s.rec.states[s.rec.states.length - 1];

/** Takes a settlement as large as it is now for its good size, to measure its losses by. */
function measure(sim: Sim, s: LiveSettlement): void {
  s.best = { people: s.people, year: sim.year, events: sim.events.length };
}

/** Leaves a settlement to the weather. */
export function ruin(sim: Sim, id: number, event: number): void {
  const s = sim.settlements[id];
  const { region } = s.rec;
  setState(sim, s, 'ruined', event);
  s.people = 0;
  leaveHome(sim, s, event);
  // Whoever comes back to it knows nothing of what it was.
  s.life = newLife(sim, id, sim.rng('towns'));
  sim.wakes[id] = Infinity;
  s.leftBy = sim.owner[region];
  s.rec.above = 0;
  note(sim, s);
  sim.standing[region].splice(sim.standing[region].indexOf(id), 1);
  sim.ruined[region].push(id);
  sim.names.freeze(sim.settlementName(id), sim.year);
  closeRoads(sim, id, event);
}

/** The last people of a region are gone. */
export function empty(sim: Sim, region: number, event = -1): void {
  const because = sim.causesOf(sim.blows[region], 3);
  if (because.length === 0) because.push({ fact: 'the land no longer fed those who were left' });
  let last = event;
  for (const id of [...sim.standing[region]]) last = abandon(sim, id, because, 0.15);
  if (last < 0) {
    const culture = `culture/${sim.culture[region]}` as const;
    last = sim.emit(
      'migration',
      region,
      `The last farms of the {${culture}} in {region/${region}} were left empty`,
      {
        who: [['settler', culture]],
        because,
        effects: [{ what: 'lost', ref: culture, amount: 1, text: 'district' }],
        weight: 0.04,
      },
    ).id;
  }
  sim.setCulture(region, -1, last);
  sim.minority[region] = -1;
  sim.minorityShare[region] = 0;
  if (sim.faith[region] >= 0) sim.setFaith(region, -1, last);
  if (sim.owner[region] >= 0) {
    const realm = sim.realms[sim.owner[region]];
    if (realm.capitalRegion !== region) sim.setOwner(region, -1, last);
  }
}

export function abandon(sim: Sim, id: number, because: readonly Cause[], weight = 0.06): number {
  const s = sim.settlements[id];
  const great = s.rec.peak >= 1000;
  const e = sim.emit(
    'settlement-abandoned',
    s.rec.region,
    s.spent === 'gone'
      ? goneWords(sim, `{settlement/${id}}`)
      : leftWords(sim, s.site.dwelling, `{settlement/${id}}`, great ? sizeWords(s.rec.peak) : ''),
    {
      who: [['place', `settlement/${id}`]],
      because,
      effects: [{ what: 'ruined', ref: `settlement/${id}` }],
      weight: weight + (great ? 0.15 : 0),
      settlement: id,
    },
  );
  ruin(sim, id, e.id);
  return e.id;
}

const sizeWords = (n: number): string => {
  const x = n >= 10_000 ? Math.round(n / 1000) * 1000 : Math.round(n / 100) * 100;
  return `${thousands(x)} people`;
};

/**
 * A settlement takes its share of a region's people. That makes the others smaller and is no loss,
 * so what they are measured by shrinks with them.
 */
function joinIn(sim: Sim, region: number, id: number): void {
  const { dwelling } = sim.settlements[id].site;
  const list = [...sim.standingOf(region, dwelling)];
  const sum = list.reduce((n, x) => n + sim.settlements[x].pull, 0);
  const after = sum + sim.settlements[id].pull;
  for (const x of list) {
    const { best, least, pull } = sim.settlements[x];
    const before = housed(sim, region, dwelling, pull / sum);
    const left = before > 0 ? housed(sim, region, dwelling, pull / after) / before : 1;
    best.people *= left;
    least.people *= left;
  }
  sim.standing[region].push(id);
}

/** How the people live to whom the bread of other regions comes: those of the capital, or the most. */
function townOf(sim: Sim, region: number): Dwelling {
  const realm = sim.owner[region];
  const seat = realm >= 0 && sim.realms[realm].capitalRegion === region ? sim.realms[realm].capital : -1; // prettier-ignore
  if (seat >= 0 && sim.settlements[seat].state !== 'ruined') return sim.settlements[seat].site.dwelling; // prettier-ignore
  const kind = sim.kindIn(region);
  return kind ? DWELLS[kind] : 'above';
}

/**
 * How many live in a settlement that has this share of those of its region who live as it does.
 * Farmers live within a walk of their fields: past so many the rest have hamlets of their own; so do
 * folk of the banks under a bank. A hall holds nearly all the dvärgar there are. Whoever eats the bread of other
 * regions lives in the town it comes to, but no town holds more than there are of its own kind.
 */
const housed = (sim: Sim, region: number, dwelling: Dwelling, share: number): number =>
  lodged(household(sim, region, dwelling), share);

/** Those of a region who live in one way: the townsfolk, who eat the bread of others, and the rest. */
interface Household {
  dwelling: Dwelling;
  townsfolk: number;
  rest: number;
}
function household(sim: Sim, region: number, dwelling: Dwelling): Household {
  const all = sim.people[region];
  const part = sim.shareOf(region, dwelling);
  const town = townOf(sim, region);
  const townsfolk = town === dwelling ? Math.min(sim.fed[region], all * 0.85 * part) : 0;
  return { dwelling, townsfolk, rest: all * part - townsfolk };
}
function lodged({ dwelling, townsfolk, rest: others }: Household, share: number): number {
  const { near, crowd, warren, burrows } = PEOPLE_TUNING;
  const rest = others * share;
  if (dwelling === 'hall') return townsfolk * share + rest * 0.97;
  // Nobody packs a town under a farm: the court's people have rooms in every hill round it.
  if (dwelling === 'bank') {
    const all = townsfolk * share + rest * 0.92;
    return all > warren ? warren + (all - warren) * burrows : all;
  }
  const farm = rest * 0.92;
  return townsfolk * share + (farm > near ? near + (farm - near) * crowd : farm);
}

/** Shares a region's people out over its settlements; the rest live in hamlets and farms. */
function share(sim: Sim, region: number): void {
  const all = sim.standing[region];
  if (all.length === 0) return;
  for (const dwelling of DWELLINGS) {
    let sum = 0;
    for (const id of all) {
      const s = sim.settlements[id];
      if (s.site.dwelling === dwelling) sum += s.pull;
    }
    if (sum === 0) continue;
    const of = household(sim, region, dwelling);
    for (const id of all) {
      const s = sim.settlements[id];
      if (s.site.dwelling !== dwelling) continue;
      s.people = lodged(of, s.pull / sum);
      if (s.people > s.rec.peak) s.rec.peak = Math.round(s.people);
      if (s.people > s.best.people) measure(sim, s);
      if (s.noted < 0 || s.people > s.noted * 1.4 || s.people < s.noted * 0.68) note(sim, s);
    }
  }
}

/** Those who live in a place dig on for so many years. */
function dig(sim: Sim, s: LiveSettlement, years: number): void {
  const { rec, site } = s;
  if (!rec.under) return;
  s.dug += s.people * years;
  const cave = site.cave >= 0 ? sim.land.caves[site.cave] : undefined;
  const { levels, depth } = roomsOf({
    dwelling: site.dwelling,
    dug: s.dug,
    rock: sim.land.rockOf(site),
    cave: cave?.kind === 'karst cave' ? cave.levels : 0,
    deep: sim.land.deepOf(site),
  });
  if (levels <= rec.levels || (years > 0 && !digsOn(sim, s))) return;
  if (years > 0 && (hasDark(sim, s) || DEEPER.some((x) => rec.levels < x && levels >= x)))
    deepen(sim, s, levels);
  [rec.levels, rec.depth] = [levels, depth];
  rec.digs.push({ year: sim.year, levels });
}

/** The levels of a hall that are told of when they are reached. */
const DEEPER = [4, 7, 10, 13];

/** A hall reaches a level worth telling of. */
function deepen(sim: Sim, s: LiveSettlement, levels: number): void {
  if (s.site.dwelling !== 'hall') return;
  const { id, region } = s.rec;
  const { ore, salt } = sim.land.s.regions;
  const at = `{settlement/${id}}`;
  const [text, fact] =
    ore[region] > 0.3
      ? [`Miners at ${at} followed the vein down and cut a ${ordinal(levels)} level under the mountain`, 'the ore above had been dug out']
      : salt[region] > 0.3
        ? [`The people of ${at} cut a ${ordinal(levels)} level, down to white salt`, 'every hall in the mountain and many outside it asked for salt']
        : [`The people of ${at} cut a ${ordinal(levels)} level under the oldest halls`, sim.rng('deeper').pick([
            s.people >= 800
              ? `${thousands(Math.round(s.people / 100) * 100)} souls lived there by then`
              : 'the young had no halls of their own, and wanted some',
            'there was no room left for another forge on the levels above',
            'the storerooms were full, and the children slept in the galleries',
            'the rock was sound there and dry, and the masons wanted work',
          ])]; // prettier-ignore
  const e = sim.emit('hall-deepened', region, text, {
    who: [['place', `settlement/${id}`]],
    because: [{ fact }],
    effects: [{ what: 'gained', ref: `settlement/${id}`, amount: levels, text: 'levels' }],
    weight: 0.03 + 0.01 * levels,
    settlement: id,
  });
  s.rec.events.push(e.id);
  light(sim, s, e.id);
}
export const ordinal = (n: number): string =>
  ({ 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', 6: 'sixth', 7: 'seventh', 8: 'eighth', 9: 'ninth', 10: 'tenth', 11: 'eleventh', 12: 'twelfth', 13: 'thirteenth', 14: 'fourteenth' })[n] ?? `${n}th`; // prettier-ignore

/** People of a region who live under the ground today. */
export function peopleUnder(sim: Sim, region: number): number {
  const late = sim.year / sim.end;
  let sum = 0;
  for (const dwelling of ['hall', 'bank'] as const) {
    let rest = sim.people[region] * sim.shareOf(region, dwelling);
    if (rest <= 0) continue;
    for (const id of sim.standingOf(region, dwelling)) {
      const s = sim.settlements[id];
      sum += s.people * (1 - outside(dwelling, sim.land.quality(s.site), late));
      rest -= s.people;
    }
    // Folk of the banks who live alone have a room under some farm; dvärgar outside a hall are herders.
    if (dwelling === 'bank') sum += Math.max(0, rest) * 0.85;
  }
  return Math.min(sum, sim.people[region]);
}

/** Writes down how many live in each settlement at the end, and over each that lies under the ground. */
export function countAbove(sim: Sim): void {
  for (let i = 0; i < sim.land.count; i++) if (sim.people[i] > 0) share(sim, i);
  for (const s of sim.settlements) if (s.state !== 'ruined') note(sim, s);
  for (const s of sim.settlements)
    if (s.rec.under && s.state !== 'ruined')
      s.rec.above = Math.round(
        s.rec.people[s.rec.people.length - 1].people *
          outside(s.site.dwelling, sim.land.quality(s.site), sim.year / sim.end),
      );
}

function note(sim: Sim, s: LiveSettlement): void {
  s.noted = s.people;
  // A dip between two looks at its size counts as its worst, since it is written down.
  if (s.state === 'declining' && s.people < s.least.people)
    s.least = { people: s.people, year: sim.year };
  const list = s.rec.people;
  const entry = { year: sim.year, people: Math.round(s.people) };
  if (list.length > 0 && list[list.length - 1].year === sim.year) list[list.length - 1] = entry;
  else list.push(entry);
}

/**
 * The bread that comes from elsewhere, and so where cities can be: a realm feeds its court, and
 * trade the port it lands in. A town grows into its share slowly and loses it faster.
 */
function feedTowns(sim: Sim): void {
  const T = PEOPLE_TUNING;
  const due = new Float64Array(sim.land.count);
  for (const live of sim.living) {
    const rest = Math.max(0, live.people - sim.people[live.capitalRegion]);
    due[live.capitalRegion] += T.court * rest * (0.6 + 0.8 * live.cohesion);
    let partners = 0;
    for (const id of live.neighbors.keys()) {
      const rel = sim.known(live.id, id);
      if (rel && inForce(sim, rel.trade)) partners++;
    }
    if (partners === 0) continue;
    let port = -1;
    const { harbor } = sim.ground;
    for (const i of live.regions)
      if (
        harbor[i] > 0.4 &&
        (port < 0 || harbor[i] * sim.people[i] > harbor[port] * sim.people[port])
      )
        port = i;
    if (port >= 0) due[port] += T.landing * live.people * Math.min(3, partners);
  }
  tolls(sim, due);
  for (let i = 0; i < due.length; i++) {
    const to = Math.min(T.greatest, due[i]);
    sim.fed[i] += (to - sim.fed[i]) * (to > sim.fed[i] ? 0.08 : 0.2);
  }
  // Within a region, the seat and the port draw the people, and a road brings them.
  const onRoad = new Set(sim.roads.flatMap((x) => x.ends));
  const mouths = atMouths(sim);
  const turn = (sim.year / TICK) % 2;
  for (let i = turn; i < due.length; i += 2)
    for (const id of sim.standing[i]) {
      const s = sim.settlements[id];
      const want =
        s.site.weight *
        (isCapital(sim, id) ? 16 : 1) *
        (sim.ground.isPort(s.site) ? 1.5 : 1) *
        (onRoad.has(id) ? 1.4 : 1) *
        (mouths.has(id) ? 3 : 1);
      if (want > s.pull) s.pull += (want - s.pull) * 0.116;
      // A town outlives its court by some generations, and then it is a town like others.
      else if (s.pull > T.faded * want) s.pull += (T.faded * want - s.pull) * 0.098;
    }
}

/** The settlements of those in a region who live in one way: one more, or one fewer. */
function spread(sim: Sim, i: number, dwelling: Dwelling, r: Rng): void {
  const T = PEOPLE_TUNING;
  const part = sim.shareOf(i, dwelling);
  if (part <= 0 && sim.standing[i].length === 0) return;
  const list = sim.standingOf(i, dwelling);
  if (part <= 0 && list.length === 0) return;
  const p = sim.people[i];
  if (part <= 0) {
    // Their kind is gone from the district, and the last of them leave.
    for (const id of [...list])
      if (!isCapital(sim, id) && r.chance(0.5)) {
        const why = sim.causesOf(sim.blowsOn(i, dwelling), 1, 0.3);
        const how = `nobody was left there but the {culture/${sim.culture[i]}}, who live otherwise`;
        const came = sim.lastCultureEvent[i];
        abandon(sim, id, [...why, came >= 0 ? { event: came, how } : { fact: how }]);
      }
    return;
  }
  const mine = DWELLS[sim.kindIn(i)!] === dwelling;
  const settlers = mine ? sim.culture[i] : sim.minority[i];
  // A city's people live in the city, and ask for no more villages.
  const heads = Math.max(0, p - sim.fed[i]) * part;
  const each = dwelling === 'hall' ? T.hall : dwelling === 'bank' ? T.bank : T.village;
  const wanted = Math.max(
    1,
    Math.min(sim.land.sitesOf(i, dwelling).length, Math.round(heads / each)),
  );
  if (list.length === 0) {
    if (p * part >= (mine ? 25 : 90)) settle(sim, i, [{ fact: FIRST[dwelling] }], settlers);
  } else if (
    list.length < wanted &&
    p * part > (dwelling === 'hall' ? 500 : 90) * (list.length + 1) &&
    r.chance(0.5)
  ) {
    const from = list.reduce((a, b) =>
      sim.settlements[b].people > sim.settlements[a].people ? b : a,
    );
    const full = sim.settlements[from];
    if (full.people < T.full * each) return;
    // Within living memory of its founding, that is the reason; later its size is a fact like others.
    const how = crowdedWords(sim, dwelling, `{settlement/${from}}`);
    const { year, event, state } = lastState(full);
    const why = state === 'thriving' && sim.year - year <= T.told ? { event, how } : { fact: how };
    settle(sim, i, [...fedBy(sim, i), why], settlers);
  } else if (list.length > wanted + 1 && r.chance(0.08)) {
    const least = list
      .filter((id) => !isCapital(sim, id))
      .reduce((a, b) => (sim.settlements[b].people < sim.settlements[a].people ? b : a));
    if (isDeep(sim.settlements[least]) || sim.settlements[least].life.doom) return;
    const most = list.reduce((a, b) =>
      sim.settlements[b].people > sim.settlements[a].people ? b : a,
    );
    const why = sim.causesOf(sim.blowsOn(i, dwelling), 2);
    if (why.length > 0) abandon(sim, least, why);
    else beginEnd(sim, least, 'young', { fact: `its young people had gone to {settlement/${most}}` }); // prettier-ignore
  }
}
const FIRST: Readonly<Record<Dwelling, string>> = {
  above: 'the farms had grown together',
  hall: 'the herders had cut rooms into the slope, one beside the other',
  bank: 'one family had dug beside another under the same hill',
};

/** Settlements founded where the people have room to spread, and left where they have not. */
/** What there is to ask of the only settlement of a district: it stays. */
const ALONE: readonly number[] = [];

export function growSettlements(sim: Sim): void {
  const { land } = sim;
  const T = PEOPLE_TUNING;
  const r = sim.rng('settlements');
  const late = sim.year / sim.end;
  feedTowns(sim);
  // A district is looked at every other time, one half of them now and the other in the next.
  const turn = (sim.year / TICK) % 2;
  for (let i = 0; i < land.count; i++) {
    if (i % 2 !== turn && sim.year < sim.end) continue;
    const p = sim.people[i];
    if (p <= 0 || sim.culture[i] < 0) continue;
    for (const dwelling of DWELLINGS) spread(sim, i, dwelling, r);
    for (const id of sim.standing[i].length > 1 ? [...sim.standing[i]] : ALONE) {
      const s = sim.settlements[id];
      // Nobody gives up a place they have just built, a seat, or the only one there is.
      if (s.life.doom || sim.year - lastState(s).year < 40 || isCapital(sim, id) || isDeep(s)) continue; // prettier-ignore
      const beside = sim.standingOf(i, s.site.dwelling);
      if (beside.length < 2) continue;
      const firm =
        (s.people > 1000 ? 4 : s.people > 400 ? 2 : 1) *
        (0.5 + 2 * land.quality(s.site)) *
        (s.site.dwelling === 'hall' ? 2 : 1);
      const [first, last] = FASHION[s.site.kind] ?? [1, 1];
      const rate = (2 * TICK) / (T.lasts * firm * lerp(first, last, late));
      // What has struck it is looked up only where it could decide.
      const roll = r.nextFloat();
      if (roll >= rate * T.struck) continue;
      const hit = sim.causesOf(sim.blowsOn(i, s.site.dwelling), 1, 0.3);
      if (roll >= rate * (hit.length > 0 ? T.struck : 1)) continue;
      const to = beside.reduce(
        (a, b) =>
          b !== id && (a < 0 || sim.settlements[b].people > sim.settlements[a].people) ? b : a,
        -1,
      );
      if (hit.length > 0) {
        abandon(sim, id, [...hit, roomIn(to)]);
        continue;
      }
      const { key, why } = endingOf({ sim, region: i, s, to });
      beginEnd(sim, id, key, why);
    }
    share(sim, i);
    for (const id of sim.standing[i]) {
      dig(sim, sim.settlements[id], 2 * TICK);
      markSize(sim, id);
    }
  }
}

const roomIn = (to: number): Cause => ({ fact: `there was room for them in {settlement/${to}}` });

/**
 * The last of a place that has been failing leave it, if there is still somewhere to go; false where
 * it is worth staying after all: it is the only one left, a court has come to it, or it has grown.
 */
export function leave(sim: Sim, id: number, doom: Doom): boolean {
  const s = sim.settlements[id];
  const beside = sim.standingOf(s.rec.region, s.site.dwelling).filter((x) => x !== id);
  if (beside.length === 0 || isCapital(sim, id) || isDeep(s) || s.people > 1.8 * doom.people)
    return false;
  const to = beside.reduce((a, b) => (sim.settlements[b].people > sim.settlements[a].people ? b : a)); // prettier-ignore
  s.spent = doom.key;
  abandon(sim, id, [{ event: doom.event, how: doom.how }, roomIn(to)]);
  return true;
}

function isCapital(sim: Sim, id: number): boolean {
  const realm = sim.owner[sim.settlements[id].rec.region];
  return realm >= 0 && sim.realms[realm].capital === id;
}

/** Marks when a settlement becomes a city, declines, and recovers. */
function markSize(sim: Sim, id: number): void {
  const s = sim.settlements[id];
  const region = s.rec.region;
  // Only what has struck it since it was as large as that can have made it smaller. Where nothing
  // has in a lifetime, its people have moved about as people do, and its size is what it is now.
  const thriving = s.state === 'thriving';
  const { length } = sim.blows[region];
  const struck = length > 0 && sim.year - sim.blows[region][length - 1].year <= PEOPLE_TUNING.told;
  const hits: Blow[] =
    thriving && struck
      ? sim
          .blowsOn(region, s.site.dwelling)
          .filter(
            (b) =>
              (b.year > s.best.year || b.event >= s.best.events) &&
              sim.year - b.year <= PEOPLE_TUNING.told,
          )
      : [];
  if (thriving && hits.length === 0) {
    s.best.people = s.people;
    s.best.year = sim.year;
    s.best.events = sim.events.length;
  }
  if (s.state === 'declining' && s.people < 0.97 * s.least.people)
    s.least = { people: s.people, year: sim.year };
  const over = s.state === 'declining' ? recovery(sim, s) : null;
  if (thriving && s.best.people >= 800 && s.people < 0.6 * s.best.people) {
    const why = hits
      .sort((a, b) => b.force - a.force || b.event - a.event)
      .slice(0, 2)
      .map((b): Cause => ({ event: b.event, how: b.how }));
    const e = sim.emit(
      'settlement-declines',
      region,
      `${phrase(sim, 'declines', ['{at} had lost more than two in five of its people', 'Not three in five of its people were left at {at}', '{at} had [grown quiet|shrunk inside its own walls|become too large for itself]']).replace('{at}', `{settlement/${id}}`)}, and ${phrase(sim, `empty ${s.site.dwelling}`, EMPTY[s.site.dwelling])}`, // prettier-ignore
      {
        who: [['place', `settlement/${id}`]],
        because: why,
        effects: [
          {
            what: 'lost',
            ref: `settlement/${id}`,
            amount: Math.round(s.best.people - s.people),
            text: 'people since its last good years',
          },
        ],
        weight: 0.04,
        settlement: id,
      },
    );
    setState(sim, s, 'declining', e.id);
    note(sim, s);
  } else if (over) {
    const e = sim.emit('settlement-grows', region, over, {
      who: [['place', `settlement/${id}`]],
      because: [{ event: lastState(s).event, how: 'its bad years were over' }],
      effects: [{ what: 'changed', ref: `settlement/${id}`, amount: Math.round(s.people) }],
      weight: 0.07,
      settlement: id,
    });
    setState(sim, s, 'thriving', e.id);
    note(sim, s);
  } else if (sizeOf(s.people) === 'city' && !s.rec.events.some((e) => isCityEvent(sim, e))) {
    const e = sim.emit('settlement-grows', region, `{settlement/${id}} grew into a city`, {
      who: [['place', `settlement/${id}`]],
      because: [
        { event: s.rec.states[0].event, how: 'it had been founded in a good place' },
        ...atMouth(sim, id),
        { fact: homeWords(sim, region) },
      ],
      effects: [
        { what: 'changed', ref: `settlement/${id}`, amount: Math.round(s.people), text: 'city' },
      ],
      weight: 0.35,
      settlement: id,
    });
    s.rec.events.push(e.id);
  }
}

const EMPTY: Readonly<Record<Dwelling, readonly string[]>> = {
  above: ['whole streets stood empty', 'goats were kept in the good houses', 'one could hear the bell from both ends at once', 'every third door was nailed up'],
  hall: ['whole halls lay dark', 'the lamps burned on two levels only'],
  bank: ['every other door under the hill was shut', 'foxes had moved in at the far end'],
}; // prettier-ignore
const FILLED: Readonly<Record<Dwelling, string>> = {
  above: 'The empty streets of {at} had filled again',
  hall: 'There was light again in the dark halls of {at}',
  bank: 'Smoke came again from every door of {at}',
};

/** How a decline is over, in words: it is as large again, or grows, or has held on; null while it lasts. */
function recovery(sim: Sim, s: LiveSettlement): string | null {
  const place = `{settlement/${s.rec.id}}`;
  if (s.people > 0.85 * s.best.people) return FILLED[s.site.dwelling].replace('{at}', place);
  if (s.people > 1.4 * s.least.people)
    return `${place} was smaller than it had been, but growing again`;
  return sim.year - s.least.year >= PEOPLE_TUNING.holds
    ? `${place} was smaller than it had been, but nobody was leaving it any more`
    : null;
}

const isCityEvent = (sim: Sim, e: number): boolean =>
  sim.events[e].effects.some((x) => x.text === 'city');

// ---- Peoples that divide and fade ----

export function divideCultures(sim: Sim, homes: Homes): void {
  const r = sim.rng('dividing');
  takeRoot(sim, homes);
  for (const c of sim.cultures) {
    c.people = 0;
  }
  const regions: number[][] = sim.cultures.map(() => []);
  for (let i = 0; i < sim.land.count; i++)
    if (sim.culture[i] >= 0) {
      regions[sim.culture[i]].push(i);
      sim.cultures[sim.culture[i]].people += sim.people[i];
    }
  // Who has a home of their own beneath others, or over them, is a people still.
  const beside = new Set<number>();
  for (let i = 0; i < sim.land.count; i++) if (lodges(sim, i)) beside.add(sim.minority[i]);
  for (const c of sim.cultures)
    if (c.rec.died < 0 && regions[c.rec.id].length === 0 && !beside.has(c.rec.id) && sim.year > 0)
      fade(sim, c);

  let living = sim.cultures.filter((c) => c.rec.died < 0).length;
  for (const c of [...sim.cultures]) {
    if (c.rec.died >= 0 || living >= sim.temper.peoples) continue;
    const mine = regions[c.rec.id];
    const since = sim.year - c.lastSplit;
    // Rarer when there are many peoples already.
    const room = 1 - living / (sim.temper.peoples + 1);
    if (mine.length < 45 || since < 350 || !r.chance(0.3 * room * Math.min(1, mine.length / 150)))
      continue;
    const inside = (i: number): boolean => sim.culture[i] === c.rec.id;
    const heart = mine.reduce((a, b) => (sim.people[b] > sim.people[a] ? b : a));
    const near = sim.ground.reach([heart], Infinity, inside);
    let pole = -1;
    let far = 0;
    for (const i of mine) {
      const d = near[i] === Infinity ? 1200 : near[i];
      if (d > far) [pole, far] = [i, d];
    }
    if (pole < 0 || far < 330) continue;
    const away = sim.ground.reach([pole], Infinity, inside);
    const part = mine.filter((i) => away[i] * 1.1 < near[i]);
    if (part.length < 14) continue;
    divide(sim, c, part, pole, homes);
    living++;
  }
}

/**
 * A clan that has lived for generations in the country of another realm speaks as the people round it
 * do, and belongs there: it becomes a people of that realm, of its old race still (P-075). Those whom
 * their own old rulers rule there keep their speech.
 */
function takeRoot(sim: Sim, homes: Homes): void {
  const T = PEOPLE_TUNING;
  const { land } = sim;
  /** Whether the majority of a district, or those who live beneath it or over it, live abroad there. */
  const abroad = (i: number, c: number): boolean => {
    if (c < 0 || !sim.astray(i, c)) return false;
    const ruler = sim.owner[i] >= 0 ? sim.realms[sim.owner[i]].rec.culture : -1;
    return ruler < 0 || sim.cultures[ruler].rec.base !== sim.cultures[c].rec.base;
  };
  const clans = new Map<string, { culture: number; base: Base; lands: number[]; people: number }>();
  for (let i = 0; i < land.count; i++) {
    const less = lodges(sim, i) ? sim.minority[i] : -1;
    for (const c of [sim.culture[i], less]) {
      if (!abroad(i, c)) continue;
      const base = sim.cradle[i]!;
      const key = `${c}/${base}`;
      const clan = clans.get(key) ?? { culture: c, base, lands: [], people: 0 };
      clan.lands.push(i);
      clan.people += sim.people[i] * (c === less ? sim.minorityShare[i] : 1 - sim.minorityShare[i]);
      clans.set(key, clan);
    }
  }
  for (const key of sim.abroad.keys()) if (!clans.has(key)) sim.abroad.delete(key);
  // Those who dig come after those above them: what is written of a district's ground is the last
  // thing that befell the people in it (`tend`).
  const digs = (c: number): number => (DWELLS[sim.cultures[c].rec.people] === 'above' ? 0 : 1);
  const order = [...clans].sort(([, a], [, b]) => digs(a.culture) - digs(b.culture));
  for (const [key, clan] of order) {
    if (clan.people < T.clan) continue;
    if (!sim.abroad.has(key)) sim.abroad.set(key, sim.year);
    if (sim.year - sim.abroad.get(key)! < T.roots) continue;
    sim.abroad.delete(key);
    root(sim, clan, homes);
  }
}

function root(
  sim: Sim,
  clan: { culture: number; base: Base; lands: number[] },
  homes: Homes,
): void {
  const { culture, base, lands } = clan;
  const old = sim.cultures[culture];
  const home = lands.reduce((a, b) => (sim.people[b] > sim.people[a] ? b : a));
  const { people } = old.rec;
  // Those of their race who came before them, if any did; or else a people of their own.
  const near = sim.ground.reach([home]);
  const kin = sim.cultures.filter(
    (c) => c.rec.died < 0 && c.rec.people === people && c.rec.base === base,
  );
  let to = kin.length > 0 ? kin.reduce((a, b) => (near[b.rec.homeland] < near[a.rec.homeland] ? b : a)) : null; // prettier-ignore
  // The neighbors whose words they learned: the nearest of the realm's own peoples.
  let host = -1;
  for (let i = 0; i < sim.land.count; i++)
    if (sim.baseIn(i) === base && near[i] < Infinity && (host < 0 || near[i] < near[host]))
      host = i;
  if (host < 0) return;
  const teacher = sim.culture[host];
  const born = to === null;
  to ??= addCulture(sim, {
    home,
    people,
    base,
    language: sim.names.split(sim.cultures[teacher].rec.language, {
      key: `culture/${sim.cultures.length}`,
      year: sim.year,
    }),
    parent: culture,
    ring: homes.ring[home],
  });
  const id = to.rec.id;
  const [was, now] = [sim.raceOf(culture), sim.raceOf(id)];
  const e = sim.emit(
    born ? 'people-divides' : 'migration',
    home,
    born
      ? `The {culture/${culture}} of {region/${home}} had lived among the {culture/${teacher}} so long that they spoke as they did; they were the {culture/${id}} now, ${now === was ? `${was} as before` : `and were called ${now}`}`
      : `The {culture/${culture}} of {region/${home}} had become one people with the {culture/${id}}, ${now === was ? `${was} like them` : now}, who had lived there before them`,
    {
      who: [
        [born ? 'founder' : 'settler', `culture/${id}`],
        [born ? 'parent' : 'settled', `culture/${culture}`],
      ],
      because: [
        { event: Math.max(old.rec.bornEvent, sim.lastCultureEvent[home]), how: `they had come there as {culture/${culture}}` },
        { fact: `they had their markets, their feasts and their quarrels with the {culture/${teacher}}` },
      ],
      effects: [
        born
          ? { what: 'founded', ref: `culture/${id}` }
          : { what: 'gained', ref: `culture/${id}`, amount: lands.length, text: 'districts' },
        { what: 'lost', ref: `culture/${culture}`, amount: lands.length, text: 'districts' },
      ],
      weight: born ? 0.4 : 0.12,
    },
  ); // prettier-ignore
  if (born) nameCulture(sim, to, e.id);
  for (const i of lands) {
    if (sim.culture[i] === culture) {
      turnRegion(sim, i, id, e.id, true);
      if (sim.minority[i] === id) [sim.minority[i], sim.minorityShare[i]] = [-1, 0];
    } else if (sim.minority[i] === culture) {
      if (sim.culture[i] === id) [sim.minority[i], sim.minorityShare[i]] = [-1, 0];
      else sim.minority[i] = id;
      sim.lastCultureEvent[i] = e.id;
    }
  }
}

function divide(sim: Sim, parent: LiveCulture, part: number[], pole: number, homes: Homes): void {
  const home = part.reduce((a, b) => (sim.people[b] > sim.people[a] ? b : a), pole);
  const language = sim.names.split(parent.rec.language, {
    key: `culture/${sim.cultures.length}`,
    year: sim.year,
  });
  const c = addCulture(sim, {
    home,
    people: parent.rec.people,
    base: parent.rec.base,
    language,
    parent: parent.rec.id,
    ring: homes.ring[home],
  });
  parent.lastSplit = sim.year;
  const id = c.rec.id;
  const shard = sim.corrupter[home];
  const bent = shard >= 0 && sim.corruption[home] > 0.2;
  const e = sim.emit(
    'people-divides',
    home,
    `The people round {region/${home}} no longer called themselves {culture/${parent.rec.id}}; they were the {culture/${id}} now, a people of ${sim.raceOf(id)} still`,
    {
      who: [
        ['founder', `culture/${id}`],
        ['parent', `culture/${parent.rec.id}`],
      ],
      because: [
        {
          event: parent.rec.bornEvent,
          how: `the {culture/${parent.rec.id}} had spread too far to stay one people`,
        },
        ...(bent
          ? [
              {
                event: sim.shards[shard].fall,
                how: `{shard/${shard}} had worked on them for generations`,
              },
            ]
          : [{ fact: 'the way between them was long, and each learned other words' }]),
      ],
      effects: [
        { what: 'founded', ref: `culture/${id}` },
        { what: 'lost', ref: `culture/${parent.rec.id}`, amount: part.length, text: 'districts' },
      ],
      weight: 0.45,
    },
  );
  nameCulture(sim, c, e.id);
  for (const i of part) {
    sim.setCulture(i, id, e.id);
    if (sim.minority[i] === id) sim.minority[i] = -1;
  }
  const mine = new Set(part);
  for (const realm of sim.living)
    if (mine.has(realm.capitalRegion) && realm.rec.culture !== id) {
      realm.rec.culture = id;
      e.effects.push({
        what: 'changed',
        ref: `realm/${realm.id}`,
        text: 'had its heart among them now',
      });
    }
}

function fade(sim: Sim, c: LiveCulture): void {
  const last = [...sim.events]
    .reverse()
    .find((e) => e.effects.some((x) => x.ref === `culture/${c.rec.id}` && x.what === 'lost'));
  const e = sim.emit(
    'culture-fades',
    c.rec.homeland,
    `Nobody was left who called themselves {culture/${c.rec.id}}`,
    {
      who: [['people', `culture/${c.rec.id}`]],
      because: last
        ? [{ event: last.id, how: 'the last of them had become others' }]
        : [{ fact: 'their children had gone among other peoples' }],
      effects: [{ what: 'ended', ref: `culture/${c.rec.id}` }],
      weight: 0.45,
    },
  );
  c.rec.died = sim.year;
  for (let i = 0; i < sim.land.count; i++)
    if (sim.minority[i] === c.rec.id) [sim.minority[i], sim.minorityShare[i]] = [-1, 0];
  if (!sim.cultures.some((x) => x.rec.died < 0 && x.rec.language === c.rec.language))
    sim.names.die(c.rec.language, sim.year);
  return void e;
}

// ---- The names of rivers and ranges ----

const TYPE_OF: Record<string, 'river' | 'lake' | 'sea' | 'mountain' | 'land' | 'wood'> = {
  river: 'river',
  lake: 'lake',
  ocean: 'sea',
  sea: 'sea',
  bay: 'sea',
  strait: 'sea',
  range: 'mountain',
  peak: 'mountain',
  hills: 'mountain',
  forest: 'wood',
};
const WORDS_OF: Record<string, Licensed> = {
  river: [['river', 4], ['stream', 1], ['long', 1], ['salmon', 0.5]],
  lake: [['lake', 4], ['deep', 1], ['quiet', 1]],
  ocean: [['sea', 4], ['great', 2], ['far', 1]],
  sea: [['sea', 4], ['whale', 1], ['broad', 1]],
  bay: [['bay', 4], ['sea', 1], ['quiet', 1], ['seal', 1]],
  strait: [['strait', 4], ['narrow', 2]],
  range: [['mountain', 4], ['ridge', 1], ['high', 1], ['wall', 0.6]],
  peak: [['peak', 4], ['mountain', 1], ['high', 1], ['eagle', 0.5]],
  hills: [['hill', 4], ['heath', 0.3]],
  forest: [['forest', 4], ['dark', 1], ['old', 1]],
  plain: [['plain', 4], ['land', 1], ['broad', 1]],
  plateau: [['land', 2], ['high', 3], ['plain', 1]],
  desert: [['desert', 4], ['dry', 1], ['lonely', 1]],
  wetland: [['marsh', 4], ['reed', 1]],
  island: [['island', 4], ['land', 0.5]],
  archipelago: [['island', 4]],
  continent: [['land', 4], ['great', 1], ['home', 1]],
  'salt flat': [['salt', 3], ['field', 2], ['white', 1]],
  wonder: [['stone', 1], ['god', 1], ['holy', 1], ['broken', 0.5]],
}; // prettier-ignore

/** The first people to live by a river or under a range name it, and the name stays (P-053). */
function nameFeatures(sim: Sim, region: number, event: number): void {
  for (const f of sim.land.features[region]) {
    if (named(sim).has(f)) continue;
    const feature = sim.land.s.features[f];
    named(sim).add(f);
    const own = WORDS_OF[feature.kind] ?? [['land', 1]];
    // What is true of the region is only half as true of the whole river or range.
    const local = landWords(sim, region).map(([c, w]) => [c, w * 0.5] as Licensed[number]);
    const name = sim.names.coin({
      entity: `feature/${f}`,
      type: TYPE_OF[feature.kind] ?? 'land',
      language: sim.tongue(sim.culture[region]),
      year: sim.year,
      reason: { event },
      licensed: [...own, ...local],
    });
    sim.features.push({ feature: f, names: [{ year: sim.year, name: name.id }] });
  }
}
/** What is true of a region, for the name of something in it that is no settlement. */
export const landWords = (sim: Sim, region: number): Licensed =>
  sim.ground.concepts(region).filter(([c]) => !HEADS.has(c));

/** Words for places that a river or a range is not. */
const HEADS = new Set<string>([
  'river', 'stream', 'ford', 'lake', 'marsh', 'sea', 'bay', 'harbor', 'coast', 'mountain', 'hill',
  'ridge', 'valley', 'plain', 'forest', 'grove', 'field', 'meadow', 'desert', 'dune', 'oasis',
  'volcano', 'cliff', 'cave', 'heath', 'steppe', 'jungle', 'cape', 'pass', 'land', 'home', 'farm',
  'village', 'hall', 'ship', 'mine', 'people',
]); // prettier-ignore

const namedBy = new WeakMap<Sim, Set<number>>();
function named(sim: Sim): Set<number> {
  let s = namedBy.get(sim);
  if (!s) namedBy.set(sim, (s = new Set()));
  return s;
}

/** Closing words for a culture's record: its stone in full and its values as they are now. */
export function closeCultures(sim: Sim): void {
  for (const { rec } of sim.cultures) {
    rec.values = valuesOf(rec.traits);
    rec.stoneBecause = `${rec.stoneBecause}; they build in ${stoneWords(rec.stone)}`;
  }
}
