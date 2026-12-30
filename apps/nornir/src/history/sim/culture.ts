/**
 * What makes a culture: its traits and how the shards bend them, the stone it builds in, its
 * motifs, how it buries its dead, the school of magic it learned from the shard it lives by, and the
 * crafts it learns.
 */
import { wayOf } from '../record/kinds';
import type { Way } from '../record/kinds';
import type { Rng } from '@nickelm/wanderglobe/core';
import type { ConceptId } from '../../naming/types';
import { counted } from '../chronicle/prose';
import { clamp, ramp } from '../maths';
import type { Aspect, Base, Cause, Craft, PeopleKind, Traits } from '../record/types';
import { CRAFTS } from '../record/types';
import type { BiomeName, RockName } from '../snapshot/tables';
import type { Land, Site } from './land';
import type { LiveCulture, Sim } from './state';
import { draw } from './state';
import { DWELLS } from './under';

const AXES = ['zeal', 'insularity', 'martial', 'trade', 'piety', 'openness'] as const;

/** How each people leans (P-054: no people is hostile by birth; these are habits, not fates). */
const LEANINGS: Record<Way, Partial<Traits>> = {
  field: { trade: 0.1, openness: 0.1 },
  hall: { insularity: 0.25, trade: 0.2, martial: 0.05 },
  wood: { insularity: 0.2, piety: 0.2, openness: -0.05 },
  bank: { insularity: 0.1, trade: 0.15, martial: -0.25 },
  stone: { insularity: 0.2, martial: 0.1, zeal: -0.15 },
};

export function makeTraits(sim: Sim, r: Rng, people: PeopleKind, home: number): Traits {
  const { land } = sim;
  const t: Traits = { zeal: 0, insularity: 0, martial: 0, trade: 0, piety: 0, openness: 0 };
  for (const k of AXES) t[k] = r.range(-0.45, 0.45) + (LEANINGS[wayOf(people)][k] ?? 0);
  const rugged = land.ruggedness(home);
  t.insularity += 0.25 * rugged;
  t.trade += 0.3 * sim.ground.harbor[home] - 0.15 * rugged;
  t.openness += 0.2 * sim.ground.harbor[home];
  if (land.biome[home] === 'temperate grassland' || land.biome[home] === 'savanna')
    t.martial += 0.2;
  if (land.isDry(home)) t.piety += 0.2;
  for (const k of AXES) t[k] = clamp(t[k], -0.9, 0.9);
  return t;
}

/** What long years by a shard do to a people (D-206), per unit of corruption and century. */
export const BENDS: Record<Aspect, Partial<Traits>> = {
  fire: { zeal: 0.22 },
  ice: { insularity: 0.22, openness: -0.08 },
  storm: { martial: 0.22 },
  deep: { openness: -0.2, trade: -0.05 },
  bloom: { openness: 0.18, martial: 0.05 },
  stone: { piety: 0.12, insularity: 0.1 },
  sand: { trade: 0.12, zeal: 0.08 },
};

/** How deep a shard works on those whose faith is about it: prayer lets it in, silence keeps it out. */
const DEVOTION = { worship: 1.6, ward: 1, shun: 0.5 } as const;
/**
 * The corruption that reaches those who pray to a shard or keep watch over it from afar: as much as
 * the outermost fields it touches have. A people grows like what it gives its days to (P-031: devotion
 * and distance), and whoever will not name a shard has it far from their minds.
 */
const FROM_AFAR = 0.08;

/**
 * What each shard has done to each culture so far: `culture/axis` → by shard, signed. `prayer` is the
 * part of it that came from afar.
 */
const pushes = new WeakMap<Sim, Map<string, Float64Array>>();
function pushed(sim: Sim, culture: number, axis: keyof Traits, prayer = false): Float64Array {
  let all = pushes.get(sim);
  if (!all) pushes.set(sim, (all = new Map()));
  const key = `${culture}/${axis}${prayer ? '/prayer' : ''}`;
  let by = all.get(key);
  if (!by) all.set(key, (by = new Float64Array(sim.shards.length)));
  return by;
}

/** How far apart two peoples are in character: the mean difference over the six axes, 0..2. */
export function apart(a: Traits, b: Traits): number {
  let sum = 0;
  for (const k of AXES) sum += Math.abs(a[k] - b[k]);
  return sum / AXES.length;
}

/**
 * How far a shard has made a culture like itself since it was born: what it did to the traits its
 * aspect bends, as far as that still shows in them. Below 0 where they went the other way; what the
 * culture became by itself is not the shard's.
 */
export function markOf(sim: Sim, culture: number, shard: number): number {
  const { traits, traitsAtBirth } = sim.cultures[culture].rec;
  let done = 0;
  let shows = 0;
  let weight = 0;
  for (const [k, by] of Object.entries(BENDS[sim.shards[shard].rec.aspect]) as [
    keyof Traits,
    number,
  ][]) {
    done += by * pushed(sim, culture, k)[shard];
    shows += by * (traits[k] - traitsAtBirth[k]);
    weight += Math.abs(by);
  }
  return Math.min(done, shows) / weight;
}

/** Whether a shard did most of its work on a culture from afar, on those who prayed to it or kept watch over it. */
export function prayed(sim: Sim, culture: number, shard: number): boolean {
  let far = 0;
  let all = 0;
  for (const k of AXES) {
    far += Math.abs(pushed(sim, culture, k, true)[shard]);
    all += Math.abs(pushed(sim, culture, k)[shard]);
  }
  return far > 0.5 * all;
}

export interface Bent {
  axis: keyof Traits;
  /** How far it has moved since the culture was born. */
  by: number;
  /** What it has made them, in a word or two: "fervent", "less thrifty". */
  word: string;
  shard: number;
  /** The shard's last stirring, or its fall, and what it did, as a cause. */
  cause: { event: number; how: string };
}

/** The trait a shard has bent furthest in a culture since it was born (D-206); null if none by `least`. */
export function bentBy(sim: Sim, culture: number, least = 0.3): Bent | null {
  const { rec } = sim.cultures[culture];
  let best: Bent | null = null;
  for (const axis of AXES) {
    const by = rec.traits[axis] - rec.traitsAtBirth[axis];
    if (Math.abs(by) < least || (best && Math.abs(by) <= Math.abs(best.by))) continue;
    const push = pushed(sim, culture, axis);
    let shard = -1;
    push.forEach((x, k) => {
      if (x * by > 0 && (shard < 0 || Math.abs(x) > Math.abs(push[shard]))) shard = k;
    });
    // The shard must have done most of it.
    if (shard < 0 || Math.abs(push[shard]) < 0.5 * Math.abs(by)) continue;
    const { events } = sim.shards[shard].rec;
    const [high, low] = CHARACTER[axis];
    const now = rec.traits[axis];
    const word = by > 0 ? (now > 0.1 ? high : `less ${low}`) : now < -0.1 ? low : `less ${high}`;
    best = {
      axis,
      by,
      word,
      shard,
      cause: {
        event: events[events.length - 1],
        how: `long years ${prayed(sim, culture, shard) ? 'of devotion to' : 'by'} {shard/${shard}} had made the {culture/${culture}} ${word}`,
      },
    };
  }
  return best;
}

/** The same cause with what followed from it. */
export const bentCause = (bent: Bent, so: string): Cause => ({
  event: bent.cause.event,
  how: `${bent.cause.how}${so}`,
});

/** Drifts the living cultures by a quarter of a century. */
export function driftCultures(sim: Sim): void {
  const n = sim.cultures.length;
  const near = sim.shards.map(() => new Float64Array(n));
  const afar = sim.shards.map(() => new Float64Array(n));
  const count = new Float64Array(n);
  for (let i = 0; i < sim.land.count; i++) {
    const c = sim.culture[i];
    if (c < 0) continue;
    count[c]++;
    const k = sim.corrupter[i];
    const f = sim.faith[i] >= 0 ? sim.faiths[sim.faith[i]].rec : null;
    if (k >= 0) near[k][c] += sim.corruption[i] * (f && f.shard === k ? DEVOTION[f.stance] : 1);
    if (!f || f.shard < 0 || f.stance === 'shun') continue;
    const here = f.shard === k ? sim.corruption[i] : 0;
    afar[f.shard][c] += Math.max(0, FROM_AFAR - here) * DEVOTION[f.stance];
  }
  const r = sim.rng('drift');
  for (const live of sim.cultures) {
    const { rec } = live;
    if (rec.died >= 0 || count[rec.id] === 0) continue;
    for (const k of AXES) rec.traits[k] += r.range(-0.015, 0.015);
    for (const shard of sim.shards) {
      const prayer = afar[shard.rec.id][rec.id] / count[rec.id];
      const dose = near[shard.rec.id][rec.id] / count[rec.id] + prayer;
      for (const [k, by] of Object.entries(BENDS[shard.rec.aspect]) as [keyof Traits, number][]) {
        rec.traits[k] += by * dose * 0.25;
        pushed(sim, rec.id, k)[shard.rec.id] += by * dose * 0.25;
        pushed(sim, rec.id, k, true)[shard.rec.id] += by * prayer * 0.25;
      }
    }
    for (const k of AXES) rec.traits[k] = clamp(rec.traits[k], -1, 1);
  }
}

const VALUES: [axis: keyof Traits, high: string, low: string][] = [
  ['zeal', 'a cause is worth more than a life', 'no cause is worth a life'],
  ['insularity', 'the hearth is for kin', 'a stranger is a story'],
  ['martial', 'a name is won in arms', 'whoever draws first has lost'],
  ['trade', 'a fair bargain is an oath', 'what matters cannot be sold'],
  ['piety', 'the dead and the holy hear every word', 'luck helps those who mend their nets'],
  ['openness', 'the new road is the better one', 'the old way is the way'],
];

export function valuesOf(t: Traits): string[] {
  return VALUES.map(([k, high, low]) => ({ k, words: t[k] > 0 ? high : low, by: Math.abs(t[k]) }))
    .sort((a, b) => b.by - a.by || (a.k < b.k ? -1 : 1))
    .slice(0, 3)
    .map((x) => x.words);
}

/** Each axis in a word, for much of it and for little. */
const CHARACTER: Record<keyof Traits, [high: string, low: string]> = {
  zeal: ['fervent', 'easygoing'],
  insularity: ['wary of strangers', 'hospitable'],
  martial: ['warlike', 'peaceable'],
  trade: ['fond of a bargain', 'thrifty'],
  piety: ['pious', 'irreverent'],
  openness: ['curious', 'tradition-bound'],
};

const STONE_WORDS: Partial<Record<RockName, string>> = {
  granite: 'gray granite in great blocks',
  gneiss: 'banded gneiss, split along its bands',
  schist: 'glittering schist, laid dry',
  slate: 'dark slate in thin courses',
  quartzite: 'pale quartzite',
  marble: 'white marble',
  sandstone: 'warm sandstone, cut and carved',
  shale: 'brick and shale rubble under plaster',
  limestone: 'pale limestone, sawn smooth',
  dolomite: 'cream-colored dolomite',
  evaporite: 'blocks of salt and gypsum',
  basalt: 'black basalt columns',
  tuff: 'soft tuff, hollowed as much as built',
  serpentine: 'green serpentine',
  conglomerate: 'rough pudding stone',
};

/** The commonest building stone round a homeland, and why they use it. */
export function stoneOf(land: Land, home: number, near: Iterable<number>): [RockName, string] {
  const sum = new Map<RockName, number>();
  const add = (i: number, w: number): void => {
    const s = land.stone[i];
    sum.set(s, (sum.get(s) ?? 0) + w);
  };
  add(home, 2);
  for (const i of near) add(i, 1);
  const best = [...sum].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
  return [best, `the ground of their homeland is ${best}`];
}

export const stoneWords = (stone: string): string => STONE_WORDS[stone as RockName] ?? stone;

const MOTIFS_OF_BIOME: Partial<Record<BiomeName, string[]>> = {
  taiga: ['pine boughs', 'bear heads', 'interlaced ropes'],
  tundra: ['reindeer antlers', 'swan necks', 'snow stars'],
  'temperate forest': ['oak leaves', 'stag antlers', 'boar tusks'],
  'temperate rainforest': ['fern fronds', 'moss knots', 'owls'],
  'temperate grassland': ['running horses', 'barley ears', 'hawks'],
  'moorland and heath': ['heather sprigs', 'bees', 'standing stones'],
  wetland: ['reeds', 'herons', 'eels'],
  mangrove: ['roots', 'crabs', 'tide lines'],
  savanna: ['lion paws', 'acacia thorns', 'sun rays'],
  shrubland: ['vine leaves', 'goat horns', 'olive sprays'],
  'tropical seasonal forest': ['palm crowns', 'serpents', 'rain lines'],
  'tropical rainforest': ['orchids', 'coiled serpents', 'drums'],
  'cloud forest': ['tree ferns', 'mist bands', 'hummingbirds'],
  'hot desert': ['dune waves', 'date palms', 'scorpions'],
  'rocky desert': ['stepped lines', 'falcons', 'wells'],
  'red rock desert': ['stepped lines', 'red hands', 'arches'],
  'fog desert': ['nets', 'fog bands', 'seabirds'],
  'cold desert': ['camels', 'stepped lines', 'felt scrolls'],
  'alpine meadow': ['eagles', 'gentians', 'peaks'],
  'ice sheet': ['ice needles', 'seals', 'drifts'],
};
const MOTIFS_OF_ASPECT: Record<Aspect, string> = {
  fire: 'tongues of flame',
  ice: 'cracked ice',
  deep: 'waves within waves',
  storm: 'forked lightning',
  stone: 'nested squares',
  bloom: 'opening flowers',
  sand: 'hourglasses',
};

/** What a people carves wherever it lives; the farmers take theirs from the land. */
const MOTIF_OF_PEOPLE: Partial<Record<Way, string>> = {
  hall: 'hammers and tongs',
  wood: 'stars among branches',
  bank: 'small lanterns',
  stone: 'standing stones',
};
const MOTIF_OF_RACE: Partial<Record<PeopleKind, string>> = {
  trolls: 'knotted tails',
  frostalver: 'stars of frost',
};

export function motifsOf(
  sim: Sim,
  r: Rng,
  home: number,
  inherited: readonly string[],
  people: PeopleKind,
): string[] {
  const { land } = sim;
  const s = land.s;
  const pool = [...(MOTIFS_OF_BIOME[land.biome[home]] ?? ['plaited bands', 'footprints'])];
  if (s.regions.coast[home] > 0.3) pool.push('fish scales', 'ship prows');
  if (land.ruggedness(home) > 0.6) pool.push('mountain lines');
  const out: string[] = [];
  const own = MOTIF_OF_RACE[people] ?? MOTIF_OF_PEOPLE[wayOf(people)];
  if (own) out.push(own);
  const handed = inherited.filter((m) => m !== own);
  if (handed.length > 0) out.push(r.pick(handed));
  if (sim.corruption[home] > 0.25)
    out.push(MOTIFS_OF_ASPECT[sim.shards[sim.corrupter[home]].rec.aspect]);
  while (out.length < 3 && pool.length > 0) {
    const [m] = pool.splice(r.int(pool.length), 1);
    if (!out.includes(m)) out.push(m);
  }
  return out;
}

/** Each people's own ways come before the land's in most of its cultures (D-916). */
const OWN_WAY = 6;

export function burialOf(sim: Sim, r: Rng, home: number, people: PeopleKind): string {
  const own = (way: Way): number => (wayOf(people) === way ? OWN_WAY : 0);
  const { land } = sim;
  const s = land.s.regions;
  const words = [
    'in mounds within sight of the hall',
    'in chambers of stone, the family together',
    'under a cairn by the road',
    'by fire, the ashes under the threshold',
    'in a grove, a tree for each',
    'in the sea, with a lamp',
    'in the peat, with a cup of honey',
    'in caves, painted in ochre',
    'on platforms open to the sky',
    'in a sealed gallery of the mine, tools in hand',
    'under a boulder nobody else can lift',
  ];
  const weights = [
    2 + (land.ruggedness(home) < 0.3 ? 1 : 0),
    1 + 2 * land.ruggedness(home) + own('bank'),
    1,
    1,
    3 * s.forest[home] + own('wood'),
    s.coast[home] > 0.3 ? 2 : 0,
    s.moisture[home] > 0.7 && s.temperature[home] < 12 ? 2 : 0,
    land.stone[home] === 'limestone' || land.stone[home] === 'dolomite' ? 3 : 0,
    land.isDry(home) || land.biome[home] === 'temperate grassland' ? 1.5 : 0,
    own('hall'),
    own('stone'),
  ];
  return words[draw(r, weights)];
}

export function buildingOf(
  sim: Sim,
  r: Rng,
  home: number,
  people: PeopleKind,
  base: Base | null,
): string {
  const own = (way: Way): number => (wayOf(people) === way ? OWN_WAY : 0);
  const { land } = sim;
  const s = land.s.regions;
  const words: [string, number][] = [
    ['long halls of timber on stone footings', 0.5 + 2 * s.forest[home]],
    ['tower houses round a yard', 0.5 + 1.5 * land.ruggedness(home)],
    ['round houses under turf', s.temperature[home] < 6 ? 2 : 0.3],
    ['flat-roofed houses round a shaded court', s.moisture[home] < 0.35 ? 2.5 : 0.2],
    ['houses on stilts, joined by boardwalks', land.biome[home] === 'wetland' ? 3 : 0.1],
    ['terraces with stairs between them', s.relief[home] > 40 ? 1.5 : 0.1],
    ['gabled houses along one straight street', 1],
    ['halls cut into the rock behind a carved gate', own('hall')],
    ['open halls among living trees', own('wood')],
    ['low houses dug under the hill, with the farm above', own('bank')],
    ['great rooms of unhewn stone, dark by day', own('stone')],
  ];
  const drawn =
    words[
      draw(
        r,
        words.map((w) => w[1]),
      )
    ][0];
  // The Norse build longhouses, but for the peoples with a way of their own.
  return base === 'norse' && wayOf(people) === 'field' ? 'longhouses under turf' : drawn;
}

/** Words that are true of a people: where they live and what they are like. */
export function peopleConcepts(sim: Sim, home: number, t: Traits): [ConceptId, number][] {
  const out: [ConceptId, number][] = sim.ground
    .concepts(home)
    .filter(([c]) => !['village', 'farm', 'home', 'hall'].includes(c))
    .map(([c, w]) => [c, w * 0.6]);
  const add = (w: number, ...ids: ConceptId[]): void =>
    void (w > 0 && ids.forEach((id) => out.push([id, w])));
  add(1.5, 'people', 'clan');
  add(t.martial > 0.3 ? 2 : 0, 'spear', 'shield', 'brave');
  add(t.insularity > 0.3 ? 2 : 0, 'hidden', 'quiet');
  add(t.trade > 0.3 ? 2 : 0, 'market', 'road');
  add(t.piety > 0.3 ? 2 : 0, 'holy', 'god');
  return out;
}

/**
 * A culture near a shard makes a school of what the shard does to the land: in a town of its own,
 * once it has lived there long enough and the shard is quiet enough to study.
 */
export function foundSchools(sim: Sim): void {
  const r = sim.rng('schools');
  for (const c of sim.cultures) {
    if (c.rec.died >= 0 || c.rec.school || sim.year - c.rec.born < 150 || !r.chance(0.12)) continue;
    let best = -1;
    let score = 0;
    for (let i = 0; i < sim.land.count; i++) {
      if (sim.culture[i] !== c.rec.id || sim.corruption[i] < 0.12 || sim.corruption[i] > 0.75)
        continue;
      const v = sim.people[i] * ramp(sim.corruption[i], 0.1, 0.35);
      if (v > score) [best, score] = [i, v];
    }
    const seat = best < 0 ? -1 : sim.seatOf(best);
    if (seat < 0 || sim.settlements[seat].people < 600) continue;
    teach(sim, c, sim.corrupter[best], best, seat);
  }
}

function teach(sim: Sim, c: LiveCulture, shard: number, region: number, seat: number): void {
  const s = sim.shards[shard];
  const days = Math.max(1, Math.round(s.far[region] / 30));
  const because = `{settlement/${seat}} lies ${counted(days, 'day')} from {shard/${shard}}`;
  c.rec.school = { shard, because };
  const e = sim.emit(
    'school-founded',
    region,
    `The {culture/${c.rec.id}} opened a school at {settlement/${seat}} to learn the ways of {shard/${shard}}`,
    {
      who: [
        ['founder', `culture/${c.rec.id}`],
        ['shard', `shard/${shard}`],
      ],
      because: [{ event: s.fall, how: 'the shard had fallen near' }, { fact: because }],
      effects: [{ what: 'changed', ref: `culture/${c.rec.id}`, text: 'took up a school of magic' }],
      weight: 0.35,
      settlement: seat,
    },
  );
  c.schooled = e.id;
}

// ---- Crafts (D-209) ----

interface Trade {
  /** Chance a quarter century to come upon it, where the ground and a town allow it. */
  chance: number;
  /** Least people in the town, and the first year anyone could. */
  town: number;
  from: number;
  /** What must be true of the region, and of the town. */
  where: (sim: Sim, region: number) => boolean;
  at?: (sim: Sim, site: Site) => boolean;
  /** The sentence, and the fact that let them. */
  text: (people: string, town: string) => string;
  fact: (town: string, c: LiveCulture, stone: string) => string;
}

const TRADES: Record<Craft, Trade> = {
  watermills: {
    chance: 0.035,
    town: 600,
    from: 300,
    where: (sim, i) => sim.land.s.regions.river[i] > 5,
    at: (_, site) => site.river,
    text: (people, town) =>
      `The ${people} set a wheel in the river at ${town} and let the water grind their grain`,
    fact: (town) => `${town} had many to feed and a river that does not fail`,
  },
  'masonry arches': {
    chance: 0.025,
    town: 1000,
    from: 500,
    where: (sim, i) => !['shale', 'evaporite'].includes(sim.land.stone[i]),
    text: (people, town) =>
      `Masons of the ${people} closed an arch at ${town} and took the props away, and it stood`,
    fact: (town, _, stone) =>
      `the quarries of ${town} gave ${stoneWords(stone).split(',')[0]}, and it wanted gates wider than a beam can span`,
  },
  'deep mining': {
    chance: 0.03,
    town: 300,
    from: 400,
    where: (sim, i) => sim.land.s.regions.ore[i] > 0.5,
    text: (people, town) =>
      `Miners of the ${people} at ${town} learned to drain a shaft and follow the ore down`,
    fact: (town) => `the hills round ${town} are rich in ore`,
  },
  'ocean ships': {
    chance: 0.02,
    town: 600,
    from: 700,
    where: (sim, i) => sim.ground.harbor[i] > 0.4,
    at: (sim, site) => sim.ground.isPort(site),
    text: (people, town) =>
      `Shipwrights of the ${people} at ${town} built a ship to sail for weeks out of sight of land`,
    fact: (town) => `${town} has a good harbor and lives by it`,
  },
  'black powder': {
    chance: 0.06,
    town: 600,
    from: 2400,
    where: (sim, i) => sim.land.s.regions.ore[i] > 0.3,
    text: (people, town) =>
      `Miners of the ${people} at ${town} mixed a black powder that splits rock; a few carry it in iron tubes, slower than a bow and no better`,
    fact: (_, c) => `the {culture/${c.rec.id}} are curious, and they dig deep`,
  },
};
/** What the makers inside the mountain come to first (P-054). */
const OF_DVARGAR: ReadonlySet<Craft> = new Set<Craft>(['masonry arches', 'deep mining']);
/** Most peoples who ever have black powder: it stays a rarity (D-209). */
const POWDER = 2;

/**
 * The crafts a people learns, one by one: by itself where the land and a town allow it, and sooner
 * from a people it trades with. They change nothing yet but what is built.
 */
export function learnCrafts(sim: Sim): void {
  const r = sim.rng('crafts');
  const { land } = sim;
  // The best town of each culture for each craft.
  const best = sim.cultures.map(() => CRAFTS.map(() => -1));
  for (let i = 0; i < land.count; i++) {
    const c = sim.culture[i];
    if (c < 0) continue;
    const own = DWELLS[sim.cultures[c].rec.people];
    CRAFTS.forEach((craft, k) => {
      const { at, town, where } = TRADES[craft];
      if (!where(sim, i)) return;
      // Whose craft it becomes are the people of the land, not those who live beneath them.
      const seat = sim.seatOf(i, (s) => s.site.dwelling === own && (!at || at(sim, s.site)));
      if (seat < 0) return;
      const { people } = sim.settlements[seat];
      if (people < town) return;
      if (best[c][k] < 0 || people > sim.settlements[best[c][k]].people) best[c][k] = seat;
    });
  }
  // Who trades with whom, and by which treaty.
  const partners = new Map<number, Map<number, number>>();
  for (const t of sim.treaties) {
    if (t.kind !== 'trade' || t.end >= 0) continue;
    const [a, b] = t.parties.map((x) => sim.realms[x].rec.culture);
    if (a === b) continue;
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!partners.has(x)) partners.set(x, new Map());
      partners.get(x)!.set(y, t.startEvent);
    }
  } // prettier-ignore
  for (const c of sim.cultures) {
    if (c.rec.died >= 0) continue;
    const has = (id: number, craft: Craft) =>
      sim.cultures[id].rec.crafts.find((x) => x.craft === craft);
    CRAFTS.forEach((craft, k) => {
      const t = TRADES[craft];
      const seat = best[c.rec.id][k];
      if (seat < 0 || sim.year < t.from || has(c.rec.id, craft)) return;
      if (craft === 'black powder') {
        if (!has(c.rec.id, 'deep mining') || c.rec.traits.openness < 0.3) return;
        if (sim.cultures.filter((x) => has(x.rec.id, craft)).length >= POWDER) return;
      }
      const teacher = [...(partners.get(c.rec.id) ?? [])].find(
        ([id]) => sim.cultures[id].rec.died < 0 && has(id, craft),
      );
      const gift = wayOf(c.rec.people) === 'hall' && OF_DVARGAR.has(craft) ? 3 : 1;
      if (!r.chance(t.chance * gift * (teacher ? 4 : 1))) return;
      const town = `{settlement/${seat}}`;
      const because: Cause[] = teacher
        ? [
            {
              event: has(teacher[0], craft)!.event,
              how: sim.events[has(teacher[0], craft)!.event].who.some(
                (x) => x.ref === `culture/${teacher[0]}`,
              )
                ? `the {culture/${teacher[0]}} had it already`
                : `the {culture/${teacher[0]}} had it from their forebears`,
            },
            { event: teacher[1], how: 'the two peoples had opened their markets to each other' },
          ]
        : [{ fact: t.fact(town, c, land.stone[sim.settlements[seat].rec.region]) }];
      const e = sim.emit(
        'craft',
        sim.settlements[seat].rec.region,
        t.text(`{culture/${c.rec.id}}`, town),
        {
          who: [
            ['maker', `culture/${c.rec.id}`],
            ['place', `settlement/${seat}`],
          ],
          because,
          effects: [{ what: 'gained', ref: `culture/${c.rec.id}`, text: `learned ${craft}` }],
          weight: craft === 'black powder' ? 0.4 : 0.3,
          settlement: seat,
        },
      );
      c.rec.crafts.push({ craft, year: sim.year, event: e.id });
    });
  }
}
