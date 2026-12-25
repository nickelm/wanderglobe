/**
 * Peoples: where they begin, how they grow to what the land carries, move on, mingle, divide and
 * fade, and the settlements they found, leave and come back to.
 */
import type { PaletteId, Takeover } from '../../naming/types';
import { PALETTES_OF_RING } from '../../naming/types';
import { clamp01, ramp } from '../maths';
import type { Cause, PeopleKind, Settlement } from '../record/types';
import { sizeOf } from '../record/timeline';
import { counted } from '../chronicle/prose';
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
import type { Licensed } from './land';
import { draw, TICK } from './state';
import type { LiveCulture, LiveSettlement, Sim } from './state';

export const PEOPLE_TUNING = {
  cultures: [8, 12],
  families: [3, 5],
  /** Least travel cost between two homelands (km). */
  apart: 230,
  /** On a small land they come nearer than that, down to this, until there is one for so many regions. */
  close: 45,
  peopleOf: 20,
  /** Growth a tick on empty land, and dying a tick where the land is overfull. */
  growth: 0.065,
  dying: 0.3,
  /** Share of the people who move on in a tick, at the steepest difference. */
  moves: 0.08,
  /** Fewest who set out for empty land. */
  band: 40,
  /**
   * The old places are given up one by one between these shares of the history: evenly, but
   * sooner by so much when something has struck.
   */
  leaving: [0.36, 0.995],
  struck: 6,
  /** Years without another loss after which a smaller town has stopped declining. */
  holds: 90,
  /** Years after which a blow no longer tells why a town is small. */
  told: 100,
} as const;

/** The rings of strangeness (D-981): shares of the land's people, by travel from the home seat. */
const RING_SHARES = [0.3, 0.6, 0.85, 1];

export interface Homes {
  seat: number;
  ring: Uint8Array;
}

/** The home seat: the coldest temperate, well-peopled region of the largest landmass (D-981). */
export function findHome(sim: Sim): Homes {
  const { land } = sim;
  const s = land.s.regions;
  const onNode = new Map<number, number>();
  for (let i = 0; i < land.count; i++)
    onNode.set(s.node[i], (onNode.get(s.node[i]) ?? 0) + s.area[i]);
  // Islets share the number −1 and are no landmass.
  if (onNode.size > 1) onNode.delete(-1);
  const main = [...onNode].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  const sorted = Array.from(land.capacity).sort((a, b) => a - b);
  const well = sorted[Math.floor(sorted.length * 0.6)];
  let seat = -1;
  let best = Infinity;
  for (const least of [2, -6, -40]) {
    for (let i = 0; i < land.count; i++) {
      if (s.node[i] !== main || land.capacity[i] < well || s.temperature[i] < least) continue;
      if (s.temperature[i] < best) [seat, best] = [i, s.temperature[i]];
    }
    if (seat >= 0) break;
  }
  if (seat < 0) seat = land.capacity.indexOf(Math.max(...land.capacity));
  const cost = land.reach([seat]);
  const order = Array.from({ length: land.count }, (_, i) => i).sort(
    (a, b) => cost[a] - cost[b] || a - b,
  );
  let total = 0;
  for (const c of land.capacity) total += c;
  const ring = new Uint8Array(land.count);
  let sum = 0;
  for (const i of order) {
    ring[i] = RING_SHARES.findIndex((x) => sum <= x * total);
    sum += land.capacity[i];
  }
  return { seat, ring };
}

/** The founding peoples: homelands apart, in families of neighbors, each with a daughter tongue. */
export function foundPeoples(sim: Sim, homes: Homes): void {
  const { land } = sim;
  const r = sim.rng('peoples');
  const [least, most] = PEOPLE_TUNING.cultures;
  const wanted = least + r.int(most - least + 1);
  const homelands = [homes.seat];
  let near = land.reach([homes.seat]);
  let apart: number = PEOPLE_TUNING.apart;
  const enough = Math.min(least, 1 + Math.floor(land.count / PEOPLE_TUNING.peopleOf));
  while (homelands.length < wanted) {
    const at = draw(
      r,
      Array.from(land.capacity, (c, i) =>
        near[i] < apart || c < 400 ? 0 : c * (0.4 + land.s.regions.habitability[i]),
      ),
    );
    if (at < 0) {
      if (homelands.length >= enough || apart <= PEOPLE_TUNING.close) break;
      apart *= 0.7;
      continue;
    }
    homelands.push(at);
    near = land.reach(homelands);
  }

  // Families: the first homeland, then each time the one farthest from those before.
  const [few, many] = PEOPLE_TUNING.families;
  const families = Math.min(homelands.length, few + r.int(many - few + 1));
  const centers = [0];
  const fields = [land.reach([homelands[0]])];
  while (centers.length < families) {
    let next = -1;
    let far = -1;
    homelands.forEach((h, k) => {
      if (centers.includes(k)) return;
      const d = Math.min(1e9, ...fields.map((f) => f[h]));
      if (d > far) [next, far] = [k, d];
    });
    centers.push(next);
    fields.push(land.reach([homelands[next]]));
  }
  const taken = new Set<PaletteId>();
  const roots = centers.map((c, k) => {
    const ring = homes.ring[homelands[c]];
    let pool = PALETTES_OF_RING[k === 0 ? 0 : Math.max(1, ring)].filter((p) => !taken.has(p));
    if (pool.length === 0) pool = PALETTES_OF_RING.flat().filter((p) => !taken.has(p));
    const palette = r.pick(pool);
    taken.add(palette);
    return sim.names.found({ key: `family/${k}`, palette, ring: k === 0 ? 0 : ring, year: 0 });
  });

  const kinds = new Map<PeopleKind, number>();
  homelands.forEach((home, k) => {
    let family = 0;
    fields.forEach((f, j) => {
      if (f[home] < fields[family][home]) family = j;
    });
    if (centers.includes(k)) family = centers.indexOf(k);
    const people = k === 0 ? 'människor' : kindFor(sim, home, kinds);
    kinds.set(people, (kinds.get(people) ?? 0) + 1);
    const language = sim.names.split(roots[family], { key: `culture/${k}`, year: 0 });
    addCulture(sim, { home, people, language, parent: -1, ring: homes.ring[home] });
  });
}

function kindFor(sim: Sim, home: number, had: Map<PeopleKind, number>): PeopleKind {
  const s = sim.land.s.regions;
  const rugged = sim.land.ruggedness(home);
  const list: [PeopleKind, number][] = [
    ['människor', 2.5],
    ['dvärgar', 0.3 + 2.5 * rugged + 2 * s.ore[home]],
    ['alver', 0.3 + 2 * ramp(s.forest[home], 0.35, 0.8)],
    ['vättar', 0.8],
    ['trolls', 0.3 + 1.2 * ramp(s.temperature[home], 4, -6) + 0.8 * rugged],
  ];
  return list[
    draw(
      sim.rng('kinds'),
      list.map(([k, w]) => w / (1 + (k === 'människor' ? 0.35 : 1.6) * (had.get(k) ?? 0))),
    )
  ][0];
}

function addCulture(
  sim: Sim,
  o: { home: number; people: PeopleKind; language: number; parent: number; ring: number },
): LiveCulture {
  const id = sim.cultures.length;
  const r = sim.rng('cultures').fork(String(id));
  const parent = o.parent >= 0 ? sim.cultures[o.parent].rec : null;
  const traits = makeTraits(sim, r, o.people, o.home);
  if (parent)
    for (const k of Object.keys(traits) as (keyof typeof traits)[])
      traits[k] = parent.traits[k] * 0.65 + traits[k] * 0.35;
  const near = sim.land.ways[o.home].filter((w) => !w.bySea).map((w) => w.to);
  const [stone, stoneBecause] = stoneOf(sim.land, o.home, near);
  const live: LiveCulture = {
    rec: {
      id,
      name: 0,
      people: o.people,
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
      building: buildingOf(sim, r, o.home, o.people),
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
const ARRIVALS: [(sim: Sim, i: number) => boolean, string][] = [
  [
    (sim, i) => ['limestone', 'dolomite', 'marble'].includes(sim.land.stone[i]),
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

/** The founding peoples step out of the dark after the sundering. */
export function settleHomelands(sim: Sim, sundering: number): void {
  const told = ARRIVALS.map(() => 0);
  for (const c of [...sim.cultures]) {
    const home = c.rec.homeland;
    sim.people[home] = Math.min(1500, Math.max(300, sim.land.capacity[home] * 0.45));
    // The way least told so far, the first of them that is true of the land.
    let way = -1;
    ARRIVALS.forEach(([fits], k) => {
      if ((way < 0 || told[k] < told[way]) && fits(sim, home)) way = k;
    });
    told[way]++;
    const e = sim.emit(
      'people-arises',
      home,
      `The {culture/${c.rec.id}}, a people of ${c.rec.people}, ${ARRIVALS[way][1]} {region/${home}}`,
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
    settle(sim, home, [{ event: e.id, how: 'the people had come through the dark there' }]);
    nameFeatures(sim, home, e.id);
  }
}

/** Why a region is good to live in, from what the snapshot says of it. */
function homeWords(sim: Sim, i: number): string {
  const s = sim.land.s.regions;
  const parts: string[] = [];
  if (s.river[i] > 5) parts.push('a river that does not fail');
  if (s.harbor[i] > 0.4) parts.push('a good harbor');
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
}

export function growPeoples(sim: Sim): void {
  const { land, people } = sim;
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
  for (let i = 0; i < n; i++) {
    const p = people[i];
    if (p < 100 || full[i] < 0.25) continue;
    let to = -1;
    let score = 0;
    let cost = 1;
    for (const w of land.ways[i]) {
      if (w.bySea && w.cost > seaReach) continue;
      const k = sim.carries(w.to);
      if (k < 30) continue;
      const room = full[i] - people[w.to] / k;
      if (room < 0.15) continue;
      const c = sim.culture[w.to];
      const kin = c < 0 ? 1.3 : c === sim.culture[i] ? 1 : 0.35;
      const v = (room * kin * Math.sqrt(k)) / (w.bySea ? w.cost * 2.5 : w.cost);
      if (v > score) [to, score, cost] = [w.to, v, w.cost];
    }
    if (to < 0) continue;
    const room = Math.min(1, full[i] - people[to] / Math.max(1, sim.carries(to)));
    let count = p * T.moves * room * Math.min(1, land.step / cost);
    if (people[to] <= 0) {
      // Empty land is settled by a band that sets out together, or not at all.
      if (p < 130 || !r.chance(0.8 * room)) continue;
      count = Math.max(T.band, Math.min(count * 2, 200));
    }
    if (count >= 1) arrivals.push({ from: i, to, count });
  }
  for (const a of arrivals) {
    const count = Math.min(a.count, people[a.from] * 0.4);
    people[a.from] -= count;
    arrive(sim, a.from, a.to, count);
  }
  mingle(sim);
}

/** People of one region come to live in another. */
function arrive(sim: Sim, from: number, to: number, count: number): void {
  const culture = sim.culture[from];
  const was = sim.people[to];
  sim.people[to] = was + count;
  if (sim.culture[to] < 0) {
    const why = sim.causesOf(sim.blows[from], 2, 0.15);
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
  addMinority(sim, to, culture, count / (was + count));
}

function addMinority(sim: Sim, region: number, culture: number, share: number): void {
  if (sim.minority[region] === culture)
    sim.minorityShare[region] = sim.minorityShare[region] * (1 - share) + share;
  else if (sim.minorityShare[region] < share || sim.minority[region] < 0) {
    sim.minority[region] = culture;
    sim.minorityShare[region] = Math.max(share, 0.01);
  } else sim.minorityShare[region] -= share * 0.5;
}

/** Subjects take the speech of those who rule them, and settlers in number bring their own. */
function mingle(sim: Sim): void {
  const flips = new Map<string, Flip>();
  for (let i = 0; i < sim.land.count; i++) {
    const c = sim.culture[i];
    if (c < 0) continue;
    const realm = sim.owner[i];
    const ruling = realm >= 0 ? sim.realms[realm].rec.culture : -1;
    if (ruling >= 0 && ruling !== c) {
      // Faster in an open culture and near the capital, slower among the insular.
      const near = 1 - 0.6 * clamp01(sim.realms[realm].far[i] / 400);
      const yields = 1 - 0.5 * Math.max(0, sim.cultures[c].rec.traits.insularity);
      addMinority(sim, i, ruling, 0.018 * near * yields);
    } else if (sim.minority[i] >= 0) {
      sim.minorityShare[i] *= 0.985;
      if (sim.minorityShare[i] < 0.005) sim.minority[i] = -1;
    }
    if (sim.minorityShare[i] <= 0.5) continue;
    const to = sim.minority[i];
    if (sim.cultures[to].rec.died >= 0) {
      sim.minority[i] = -1;
      sim.minorityShare[i] = 0;
      continue;
    }
    const key = `${c}>${to}@${ruling === to ? realm : -1}`;
    let f = flips.get(key);
    if (!f) flips.set(key, (f = { to, from: c, realm: ruling === to ? realm : -1, regions: [] }));
    f.regions.push(i);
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
    for (const i of f.regions) turnRegion(sim, i, f.to, e.id);
  }
}

/** A region changes its people: the old become the minority and the places are named anew. */
export function turnRegion(sim: Sim, i: number, to: number, event: number): void {
  const old = sim.culture[i];
  sim.setCulture(i, to, event);
  sim.minority[i] = old;
  sim.minorityShare[i] = Math.min(0.45, Math.max(0, 1 - sim.minorityShare[i]));
  const r = sim.rng('takeover');
  for (const id of sim.standing[i]) {
    const s = sim.settlements[id];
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
    licensed: sim.land.concepts(s.rec.region, s.site),
    from: sim.settlementName(id),
    how,
  });
  if (s.rec.names[s.rec.names.length - 1].name !== name.id)
    s.rec.names.push({ year: sim.year, name: name.id });
}

// ---- Settlements ----

const OLD_WORDS = ['on the hilltop', 'on the river bank', 'by the cove', 'on open ground'];

/** An old place on its last day, and the one of today its people go to, −1 for none. */
interface Leaving {
  sim: Sim;
  region: number;
  s: LiveSettlement;
  to: number;
}
/** Why people gave a place up for good, where it is true; `kind` is one of `OLD_SITE_KINDS`. */
interface Ending {
  key: string;
  kind?: number;
  when?: (x: Leaving) => boolean;
  why: (x: Leaving) => Cause;
}
const fact = (text: string) => (): Cause => ({ fact: text });
const site = (x: Leaving): LiveSettlement['site'] | undefined => x.sim.settlements[x.to]?.site;
const ENDINGS: readonly Ending[] = [
  {
    key: 'cart',
    kind: 0,
    when: ({ sim, region }) => sim.owner[region] >= 0,
    why: fact(
      'the hilltop was hard to reach with a cart, and there was less to fear below by then',
    ),
  },
  { key: 'hill well', kind: 0, why: fact('the well on the hilltop had gone dry') },
  { key: 'wind', kind: 0, why: fact('the wind took the roofs off the hilltop once too often') },
  {
    key: 'slide',
    kind: 0,
    when: ({ sim, region }) => sim.land.s.regions.relief[region] > 25,
    why: fact('the slope had slid and taken the lower houses with it'),
  },
  { key: 'bed', kind: 1, why: fact('the river had moved its bed and the landing silted up') },
  { key: 'flood', kind: 1, why: fact('the river had come into the houses three springs in a row') },
  { key: 'bank', kind: 1, why: fact('the river had eaten its bank away up to the doorsteps') },
  {
    key: 'fever',
    kind: 1,
    when: ({ sim, region }) => sim.land.s.regions.temperature[region] > 14,
    why: fact('a fever came up off the water meadows there every summer'),
  },
  { key: 'silt', kind: 2, why: fact('the cove had silted up and boats no longer came') },
  { key: 'surge', kind: 2, why: fact('the sea had taken the lowest houses in an autumn storm') },
  { key: 'fish', kind: 2, why: fact('the fish no longer came into the cove') },
  {
    key: 'keels',
    kind: 2,
    when: ({ sim }) => sim.year > 0.4 * sim.end,
    why: fact('the ships of the day drew too much water for the cove'),
  },
  { key: 'wells', kind: 3, why: fact('the wells there gave out') },
  { key: 'soil', kind: 3, why: fact('its fields were worn out and gave less each year') },
  {
    key: 'dust',
    kind: 3,
    when: ({ sim, region }) => sim.land.s.regions.moisture[region] < 0.35,
    why: fact('the dust blew over its fields faster than they could be dug out'),
  },
  {
    key: 'wet',
    kind: 3,
    when: ({ sim, region }) => sim.land.s.regions.moisture[region] > 0.6,
    why: fact('it lay low, and the water stood between the houses every spring'),
  },
  // What the land and the time do to any place.
  {
    key: 'fire',
    when: ({ sim, region }) => sim.land.s.regions.moisture[region] < 0.7,
    why: fact('it had burned down one dry night, and nobody built it up again'),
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
    when: ({ sim, region, to }) =>
      to >= 0 && sim.land.ways[region].some((w) => !w.bySea && sim.land.s.edges.road[w.edge] === 2),
    why: ({ to }) => ({
      fact: `the great road went by {settlement/${to}}, and nobody came past the old place any more`,
    }),
  },
  {
    key: 'port',
    when: (x) => site(x)?.port === true,
    why: ({ to }) => ({ fact: `the ships put in at {settlement/${to}}, and the trade was there` }),
  },
  {
    key: 'mill',
    when: (x) => x.s.site.kind !== 1 && site(x)?.river === true,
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
 * How an old place ends: by the last thing that struck it, or else by one of the endings that are
 * true of it, and not one that a place near it had. Notes that its ground is given up for good.
 */
function endingOf(x: Leaving, hit: readonly Cause[]): Cause[] {
  const { sim, region, s } = x;
  if (hit.length > 0) {
    s.spent = 'struck';
    return [...hit];
  }
  const near = new Set(
    [region, ...sim.land.ways[region].map((w) => w.to)].flatMap((i) =>
      sim.ruined[i].map((id) => sim.settlements[id].spent),
    ),
  );
  const fits = ENDINGS.filter(
    (e) => (e.kind === undefined || e.kind === s.site.kind) && (!e.when || e.when(x)),
  );
  const fresh = fits.filter((e) => !near.has(e.key));
  const pool = fresh.length > 0 ? fresh : fits;
  const weights = pool.map((e) => (e.kind === undefined ? 0.55 : 1));
  const end = pool[draw(sim.rng('endings'), weights)];
  s.spent = end.key;
  return [end.why(x)];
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
): number {
  const r = sim.rng('settling');
  const sites = sim.land.sites[region];
  const stands = new Set(sim.standing[region].map((id) => sim.settlements[id].site));
  const era = ramp(sim.year, 0.83 * sim.end, 0.4 * sim.end);
  const spent = new Set(
    sim.ruined[region]
      .filter((id) => sim.settlements[id].spent || lastState(sim.settlements[id]).year === sim.year)
      .map((id) => sim.settlements[id].site),
  );
  const at = draw(
    r,
    sites.map((s) =>
      stands.has(s) || spent.has(s)
        ? 0
        : s.engine >= 0
          ? Math.sqrt(s.weight)
          : Math.sqrt(s.weight) * 0.55 * era,
    ),
  );
  if (at < 0) return 0;
  const site = sites[at];
  const ruin = sim.ruined[region].find((id) => sim.settlements[id].site === site);
  if (ruin !== undefined) return refound(sim, ruin, settlers, because) + 1;
  const id = sim.settlements.length;
  const first = sim.standing[region].length === 0 && sim.culture[region] < 0;
  const where = site.engine < 0 ? ` ${OLD_WORDS[site.kind]}` : '';
  const e = sim.emit(
    'settlement-founded',
    region,
    from >= 0
      ? `The {culture/${settlers}} came from ${sim.place(from)} into empty land and founded {settlement/${id}}${where}`
      : `The {culture/${settlers}} founded {settlement/${id}}${where}`,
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
    licensed: sim.land.concepts(region, site),
  });
  sim.settlements.push({
    rec: {
      id,
      names: [{ year: sim.year, name: name.id }],
      engine: site.engine,
      region,
      dir: [...site.dir],
      founded: sim.year,
      culture: settlers,
      states: [{ year: sim.year, state: 'thriving', event: e.id }],
      people: [],
      peak: 0,
      events: [e.id],
    },
    site,
    people: 0,
    state: 'thriving',
    noted: -1,
    best: { people: 0, year: sim.year, events: sim.events.length },
    least: { people: 0, year: sim.year },
    under: -1,
    spent: '',
  });
  joinIn(sim, region, id);
  if (sim.culture[region] < 0) sim.setCulture(region, settlers, e.id);
  share(sim, region);
  return id + 1;
}

function refound(sim: Sim, id: number, settlers: number, because: Cause[]): number {
  const s = sim.settlements[id];
  const { region } = s.rec;
  const left = lastState(s);
  const long = sim.year - left.year > 90;
  const e = sim.emit(
    'settlement-refounded',
    region,
    long
      ? `The {culture/${settlers}} built on the old footings of {settlement/${id}} and lived there again`
      : `The {culture/${settlers}} roofed the empty houses of {settlement/${id}} and lived there again`,
    {
      who: [['founder', `culture/${settlers}`]],
      because: [
        ...because,
        { event: left.event, how: `the place had stood empty since ${left.year}` },
      ],
      effects: [{ what: 'founded', ref: `settlement/${id}`, text: 'again' }],
      weight: 0.12,
      settlement: id,
    },
  );
  setState(sim, s, 'thriving', e.id);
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
    e.text = `The {culture/${settlers}} ${long ? 'built on the old footings' : 'roofed the empty houses'} of ${was}, and called the place {settlement/${id}}`;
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
  s.under = sim.owner[region];
  note(sim, s);
  sim.standing[region].splice(sim.standing[region].indexOf(id), 1);
  sim.ruined[region].push(id);
  sim.names.freeze(sim.settlementName(id), sim.year);
}

/** The last people of a region are gone. */
function empty(sim: Sim, region: number): void {
  const because = sim.causesOf(sim.blows[region], 3);
  if (because.length === 0) because.push({ fact: 'the land no longer fed those who were left' });
  let last = -1;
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
    great
      ? `The last families left {settlement/${id}}, where ${sizeWords(s.rec.peak)} had lived`
      : `The last families left {settlement/${id}}`,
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
  return `${String(x).replace(/\B(?=(\d{3})+$)/g, ',')} people`;
};

/**
 * A settlement takes its share of a region's people. That makes the others smaller and is no loss,
 * so what they are measured by shrinks with them.
 */
function joinIn(sim: Sim, region: number, id: number): void {
  const list = sim.standing[region];
  const sum = list.reduce((n, x) => n + sim.settlements[x].site.weight, 0);
  const left = sum / (sum + sim.settlements[id].site.weight);
  for (const x of list) {
    const { best, least } = sim.settlements[x];
    best.people *= left;
    least.people *= left;
  }
  list.push(id);
}

/** Shares a region's people out over its settlements; the rest live in hamlets and farms. */
function share(sim: Sim, region: number): void {
  const list = sim.standing[region];
  let sum = 0;
  for (const id of list) sum += sim.settlements[id].site.weight;
  for (const id of list) {
    const s = sim.settlements[id];
    s.people = (sim.people[region] * 0.92 * s.site.weight) / sum;
    if (s.people > s.rec.peak) s.rec.peak = Math.round(s.people);
    if (s.people > s.best.people) measure(sim, s);
    if (s.noted < 0 || s.people > s.noted * 1.4 || s.people < s.noted * 0.68) note(sim, s);
  }
}

function note(sim: Sim, s: LiveSettlement): void {
  s.noted = s.people;
  const list = s.rec.people;
  const entry = { year: sim.year, people: Math.round(s.people) };
  if (list.length > 0 && list[list.length - 1].year === sim.year) list[list.length - 1] = entry;
  else list.push(entry);
}

/** Settlements founded where the people have room to spread, and left where they have not. */
export function growSettlements(sim: Sim): void {
  const { land } = sim;
  const r = sim.rng('settlements');
  // Every old place has the same chance of being left in any year of the span, so that the ruins
  // are of all ages and the last are empty before the present.
  const [from, until] = PEOPLE_TUNING.leaving.map((x) => x * sim.end);
  const leaving = sim.year < from ? 0 : TICK / Math.max(TICK, until - sim.year);
  for (let i = 0; i < land.count; i++) {
    const p = sim.people[i];
    if (p <= 0 || sim.culture[i] < 0) continue;
    const sites = land.sites[i];
    const engines = land.engineSites[i];
    const total = engines + (sim.year < 0.8 * sim.end ? (sites.length - engines) * 0.25 : 0);
    const share01 = clamp01(p / (0.62 * land.capacity[i]));
    const wanted = Math.max(1, Math.min(sites.length, Math.round(total * share01)));
    const list = sim.standing[i];
    if (list.length === 0 && p >= 25) settle(sim, i, [{ fact: 'the farms had grown together' }]);
    else if (list.length < wanted && p > 90 * (list.length + 1) && r.chance(0.3)) {
      settle(sim, i, [
        {
          event: sim.settlements[list[0]].rec.states[0].event,
          how: `{settlement/${list[0]}} had grown and its fields were far to walk`,
        },
      ]);
    } else if (list.length > wanted + 1 && r.chance(0.04)) {
      const least = list.reduce((a, b) =>
        sim.settlements[b].people < sim.settlements[a].people ? b : a,
      );
      const why = sim.causesOf(sim.blows[i], 2);
      abandon(
        sim,
        least,
        why.length > 0
          ? why
          : [{ fact: `its young people had gone to {settlement/${sim.seatOf(i)}}` }],
      );
    }
    for (const id of [...sim.standing[i]]) {
      const s = sim.settlements[id];
      if (s.site.engine >= 0) continue;
      const hit = sim.causesOf(sim.blows[i], 1, 0.3);
      if (!r.chance(leaving * (hit.length > 0 ? PEOPLE_TUNING.struck : 1))) continue;
      // Nobody gives up a place they have just built, but in the last years of all.
      if (leaving < 1 && sim.year - s.rec.states[s.rec.states.length - 1].year < 40) continue;
      if (engines > 0 && todays(sim, i) < 0) settleEngine(sim, i, id);
      const to = todays(sim, i);
      if (engines > 0 && to < 0 && leaving < 1) continue;
      const why = endingOf({ sim, region: i, s, to }, hit);
      if (isCapital(sim, id) && to >= 0) moveSeat(sim, i, id, to, why);
      abandon(sim, id, [
        ...why,
        {
          fact:
            to >= 0
              ? `there was room for them in {settlement/${to}}`
              : 'there was land for single farms, and they went to live on it',
        },
      ]);
    }
    share(sim, i);
    for (const id of sim.standing[i]) markSize(sim, id);
  }
}

/** The first of today's settlements that stands in a region, −1 for none. */
const todays = (sim: Sim, region: number): number =>
  sim.standing[region].find((x) => sim.settlements[x].site.engine >= 0) ?? -1;

/** Founds the best place of today's that is still free, for the people of an old one. */
function settleEngine(sim: Sim, region: number, old: number): void {
  const before = sim.standing[region].map((id) => sim.settlements[id].site);
  const free = sim.land.sites[region].some((s) => s.engine >= 0 && !before.includes(s));
  if (!free) return;
  settle(sim, region, [
    {
      event: sim.settlements[old].rec.states[0].event,
      how: `the people of {settlement/${old}} were looking for better ground`,
    },
  ]);
}

function isCapital(sim: Sim, id: number): boolean {
  const realm = sim.owner[sim.settlements[id].rec.region];
  return realm >= 0 && sim.realms[realm].capital === id;
}

function moveSeat(sim: Sim, region: number, from: number, to: number, because: Cause[]): void {
  const live = sim.realms[sim.owner[region]];
  live.capital = to;
  live.rec.capitals.push({ year: sim.year, settlement: to });
  sim.emit(
    'capital-moved',
    region,
    `The court of {realm/${live.id}} moved from {settlement/${from}} to {settlement/${to}}`,
    {
      who: [['realm', `realm/${live.id}`]],
      because,
      effects: [{ what: 'gained', ref: `settlement/${to}`, text: 'became the capital' }],
      weight: 0.2,
      settlement: to,
    },
  );
}

/** Marks when a settlement becomes a city, declines, and recovers. */
function markSize(sim: Sim, id: number): void {
  const s = sim.settlements[id];
  const region = s.rec.region;
  // Only what has struck it since it was as large as that can have made it smaller. Where nothing
  // has in a lifetime, its people have moved about as people do, and its size is what it is now.
  const why = sim.blows[region]
    .filter((b) => b.year > s.best.year || b.event >= s.best.events)
    .filter((b) => sim.year - b.year <= PEOPLE_TUNING.told)
    .sort((a, b) => b.force - a.force || b.event - a.event)
    .slice(0, 2)
    .map((b): Cause => ({ event: b.event, how: b.how }));
  if (s.state === 'thriving' && why.length === 0) measure(sim, s);
  if (s.state === 'declining' && s.people < 0.97 * s.least.people)
    s.least = { people: s.people, year: sim.year };
  const over = s.state === 'declining' ? recovery(sim, s) : null;
  if (s.state === 'thriving' && s.best.people >= 800 && s.people < 0.6 * s.best.people) {
    const e = sim.emit(
      'settlement-declines',
      region,
      `{settlement/${id}} had lost more than two in five of its people, and whole streets stood empty`,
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

/** How a decline is over, in words: it is as large again, or grows, or has held on; null while it lasts. */
function recovery(sim: Sim, s: LiveSettlement): string | null {
  const place = `{settlement/${s.rec.id}}`;
  if (s.people > 0.85 * s.best.people) return `The empty streets of ${place} had filled again`;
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
  for (const c of sim.cultures) {
    c.people = 0;
  }
  const regions: number[][] = sim.cultures.map(() => []);
  for (let i = 0; i < sim.land.count; i++)
    if (sim.culture[i] >= 0) {
      regions[sim.culture[i]].push(i);
      sim.cultures[sim.culture[i]].people += sim.people[i];
    }
  for (const c of sim.cultures)
    if (c.rec.died < 0 && regions[c.rec.id].length === 0 && sim.year > 0) fade(sim, c);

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
    const near = sim.land.reach([heart], Infinity, inside);
    let pole = -1;
    let far = 0;
    for (const i of mine) {
      const d = near[i] === Infinity ? 1200 : near[i];
      if (d > far) [pole, far] = [i, d];
    }
    if (pole < 0 || far < 330) continue;
    const away = sim.land.reach([pole], Infinity, inside);
    const part = mine.filter((i) => away[i] * 1.1 < near[i]);
    if (part.length < 14) continue;
    divide(sim, c, part, pole, homes);
    living++;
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
    `The people round {region/${home}} no longer called themselves {culture/${parent.rec.id}}; they were the {culture/${id}} now, a people of ${c.rec.people} still`,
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
    const local = sim.land
      .concepts(region)
      .filter(([c]) => !HEADS.has(c))
      .map(([c, w]) => [c, w * 0.5] as Licensed[number]);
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
