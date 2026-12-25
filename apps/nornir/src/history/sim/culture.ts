/**
 * What makes a culture: its traits and how the shards bend them, the stone it builds in, its
 * motifs, how it buries its dead, and the school of magic it learned from the shard it lives by.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import type { ConceptId } from '../../naming/types';
import { clamp, ramp } from '../maths';
import type { Aspect, Cause, PeopleKind, Traits } from '../record/types';
import type { BiomeName, RockName } from '../snapshot/tables';
import type { Land } from './land';
import type { LiveCulture, Sim } from './state';
import { draw } from './state';

const AXES = ['zeal', 'insularity', 'martial', 'trade', 'piety', 'openness'] as const;

/** How each people leans (P-054: no people is hostile by birth; these are habits, not fates). */
const LEANINGS: Record<PeopleKind, Partial<Traits>> = {
  människor: { trade: 0.1, openness: 0.1 },
  dvärgar: { insularity: 0.25, trade: 0.2, martial: 0.05 },
  alver: { insularity: 0.2, piety: 0.2, openness: -0.05 },
  vättar: { insularity: 0.1, trade: 0.15, martial: -0.25 },
  trolls: { insularity: 0.2, martial: 0.1, zeal: -0.15 },
};

export function makeTraits(sim: Sim, r: Rng, people: PeopleKind, home: number): Traits {
  const { land } = sim;
  const s = land.s.regions;
  const t: Traits = { zeal: 0, insularity: 0, martial: 0, trade: 0, piety: 0, openness: 0 };
  for (const k of AXES) t[k] = r.range(-0.45, 0.45) + (LEANINGS[people][k] ?? 0);
  const rugged = land.ruggedness(home);
  t.insularity += 0.25 * rugged;
  t.trade += 0.3 * s.harbor[home] - 0.15 * rugged;
  t.openness += 0.2 * s.harbor[home];
  if (land.biome[home] === 'temperate grassland' || land.biome[home] === 'savanna')
    t.martial += 0.2;
  if (land.isDry(home)) t.piety += 0.2;
  for (const k of AXES) t[k] = clamp(t[k], -0.9, 0.9);
  return t;
}

/** What long years by a shard do to a people (D-206), per unit of corruption and century. */
const BENDS: Record<Aspect, Partial<Traits>> = {
  fire: { zeal: 0.22 },
  ice: { insularity: 0.22, openness: -0.08 },
  storm: { martial: 0.22 },
  deep: { openness: -0.2, trade: -0.05 },
  bloom: { openness: 0.18, martial: 0.05 },
  stone: { piety: 0.12, insularity: 0.1 },
  sand: { trade: 0.12, zeal: 0.08 },
};

/** How far each shard has bent each culture since its birth, by axis: shard → axis → by. */
const bends = new WeakMap<LiveCulture, Map<number, Partial<Traits>>>();

/** How unlike two peoples are: the mean difference of their traits, 0..2. */
export function apart(a: Traits, b: Traits): number {
  let sum = 0;
  for (const k of AXES) sum += Math.abs(a[k] - b[k]);
  return sum / AXES.length;
}

export interface Bent {
  axis: keyof Traits;
  /** How far the axis lies from where it was at the culture's birth, 0..2. */
  by: number;
  /** What it has made them, in a word: "fervent". */
  word: string;
  shard: number;
}

/** What long years by a shard have made of a culture, null where none has changed it much. */
export function bentBy(sim: Sim, culture: number): Bent | null {
  const { rec } = sim.cultures[culture];
  const from = bends.get(sim.cultures[culture]);
  if (!from) return null;
  let best: Bent | null = null;
  for (const axis of AXES) {
    const moved = rec.traits[axis] - rec.traitsAtBirth[axis];
    const by = Math.abs(moved);
    if (by <= 0.3 || (best && by <= best.by)) continue;
    let shard = -1;
    let most = by / 3;
    for (const [id, on] of from) {
      const push = (on[axis] ?? 0) * Math.sign(moved);
      if (push > most) [shard, most] = [id, push];
    }
    const [, high, low] = CHARACTERS.find((c) => c[0] === axis)!;
    const word = moved < 0 ? low : axis === 'trade' ? 'keen on gain' : high;
    if (shard >= 0) best = { axis, by, word, shard };
  }
  return best;
}

/** The same as a cause: the shard's last stirring, or its fall, and what it did to them. */
export function bentCause(sim: Sim, culture: number, bent: Bent, so = ''): Cause {
  const { rec, fall } = sim.shards[bent.shard];
  return {
    event: rec.events[rec.events.length - 1] ?? fall,
    how: `long years by {shard/${bent.shard}} had made the {culture/${culture}} ${bent.word}${so}`,
  };
}

/** Drifts the living cultures by a quarter of a century. */
export function driftCultures(sim: Sim): void {
  const n = sim.cultures.length;
  const near = sim.shards.map(() => new Float64Array(n));
  const count = new Float64Array(n);
  for (let i = 0; i < sim.land.count; i++) {
    const c = sim.culture[i];
    if (c < 0) continue;
    count[c]++;
    if (sim.corrupter[i] >= 0) near[sim.corrupter[i]][c] += sim.corruption[i];
  }
  const r = sim.rng('drift');
  for (const live of sim.cultures) {
    const { rec } = live;
    if (rec.died >= 0 || count[rec.id] === 0) continue;
    let from = bends.get(live);
    if (!from) bends.set(live, (from = new Map()));
    for (const k of AXES) rec.traits[k] += r.range(-0.015, 0.015);
    for (const shard of sim.shards) {
      const dose = near[shard.rec.id][rec.id] / count[rec.id];
      if (dose <= 0) continue;
      const on = from.get(shard.rec.id) ?? {};
      from.set(shard.rec.id, on);
      for (const [k, by] of Object.entries(BENDS[shard.rec.aspect]) as [keyof Traits, number][]) {
        rec.traits[k] += by * dose * 0.25;
        on[k] = (on[k] ?? 0) + by * dose * 0.25;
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
  ['piety', 'the dead and the holy hear every word', 'the gods help those who mend their nets'],
  ['openness', 'the new road is the better one', 'the old way is the way'],
];

export function valuesOf(t: Traits): string[] {
  return VALUES.map(([k, high, low]) => ({ k, words: t[k] > 0 ? high : low, by: Math.abs(t[k]) }))
    .sort((a, b) => b.by - a.by || (a.k < b.k ? -1 : 1))
    .slice(0, 3)
    .map((x) => x.words);
}

const CHARACTERS: [axis: keyof Traits, high: string, low: string][] = [
  ['zeal', 'fervent', 'easygoing'],
  ['insularity', 'closed', 'hospitable'],
  ['martial', 'warlike', 'peaceable'],
  ['trade', 'trading', 'thrifty'],
  ['piety', 'pious', 'irreverent'],
  ['openness', 'curious', 'tradition-bound'],
];

/** A culture in one word, for sentences: "warlike", "pious". */
export function characterOf(t: Traits): string {
  return CHARACTERS.map(([k, high, low]) => ({
    word: t[k] > 0 ? high : low,
    by: Math.abs(t[k]),
  })).sort((a, b) => b.by - a.by || (a.word < b.word ? -1 : 1))[0].word;
}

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

export function motifsOf(sim: Sim, r: Rng, home: number, inherited: readonly string[]): string[] {
  const { land } = sim;
  const s = land.s;
  const pool = [...(MOTIFS_OF_BIOME[land.biome[home]] ?? ['plaited bands', 'footprints'])];
  if (s.regions.coast[home] > 0.3) pool.push('fish scales', 'ship prows');
  if (land.ruggedness(home) > 0.6) pool.push('mountain lines');
  const out: string[] = [];
  if (inherited.length > 0) out.push(r.pick(inherited));
  if (sim.corruption[home] > 0.25)
    out.push(MOTIFS_OF_ASPECT[sim.shards[sim.corrupter[home]].rec.aspect]);
  while (out.length < 3 && pool.length > 0) {
    const [m] = pool.splice(r.int(pool.length), 1);
    if (!out.includes(m)) out.push(m);
  }
  return out;
}

export function burialOf(sim: Sim, r: Rng, home: number): string {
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
  ];
  const weights = [
    2 + (land.ruggedness(home) < 0.3 ? 1 : 0),
    1 + 2 * land.ruggedness(home),
    1,
    1,
    3 * s.forest[home],
    s.coast[home] > 0.3 ? 2 : 0,
    s.moisture[home] > 0.7 && s.temperature[home] < 12 ? 2 : 0,
    land.stone[home] === 'limestone' || land.stone[home] === 'dolomite' ? 3 : 0,
    land.isDry(home) || land.biome[home] === 'temperate grassland' ? 1.5 : 0,
  ];
  return words[draw(r, weights)];
}

export function buildingOf(sim: Sim, r: Rng, home: number): string {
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
  ];
  return words[
    draw(
      r,
      words.map((w) => w[1]),
    )
  ][0];
}

/** Words that are true of a people: where they live and what they are like. */
export function peopleConcepts(sim: Sim, home: number, t: Traits): [ConceptId, number][] {
  const out: [ConceptId, number][] = sim.land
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
  const because = `{settlement/${seat}} lies ${days} ${days === 1 ? 'day' : 'days'} from {shard/${shard}}`;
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
