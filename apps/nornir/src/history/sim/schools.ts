/**
 * The schools of magic over the land (P-030, section 2; D-202, D-203): how strong each shard's school
 * is in every region, and where two are strong enough at once for a third to grow out of them.
 *
 * **The field.** A shard has a **home**: the part of its landmass that lies nearer to it, by way, than
 * to any other shard there. In it the school falls from 1 at the shard to 0.8 at the farthest place.
 * Outside it falls on from 0.8, to 1/e of that over `fades` of travel from the home's border, over
 * land and sea alike. A shard alone on its continent has all of it for a home, as P-030 has it. Several
 * share theirs: with a home as wide as the continent for each, nearly everyone would live under every
 * school of the world, and no land would have a magic of its own (D-1300).
 *
 * **Hybrids.** Where two fields both exceed a half, a hybrid school exists. What it is follows from
 * what its parents are like: each aspect has a vector of properties, and the hybrid is the word
 * nearest to the mean of its parents'. No pair needs an entry of its own.
 *
 * The fields follow from the land and the places of the shards alone, not from what peoples did there.
 */
import type { ConceptId } from '../../naming/types';
import { exp } from '../maths';
import type { Sim } from './state';
import type { Aspect, HistoryRecord, Hybrid, HybridKind, School } from '../record/types';
import type { HistorySnapshot } from '../snapshot/format';
import { Land } from './land';
import { WorkedLand } from './workedLand';

export const SCHOOL_TUNING = {
  /** The least a field is in its home. */
  home: 0.8,
  /** Travel (km of easy walking) from the border of its home over which a school falls to 1/e. */
  fades: 200,
  /** How strong both parents of a hybrid are. */
  hybrid: 0.5,
} as const;

export interface Field {
  /** The regions of its home. */
  home: number[];
  /** Strength in every region, 0..1. */
  strength: Float32Array;
}

/** Heat, wet, motion, solidity and life, each from −1 to 1. */
type Properties = readonly [heat: number, wet: number, motion: number, solid: number, life: number];

const ASPECT: Readonly<Record<Aspect, Properties>> = {
  fire: [1, -0.6, 0.5, -0.4, 0],
  ice: [-1, 0.3, -0.4, 0.6, -0.3],
  deep: [-0.2, 1, 0.2, -0.3, 0],
  storm: [-0.1, 0.3, 1, -0.8, 0],
  stone: [0, -0.3, -0.8, 1, -0.2],
  bloom: [0.3, 0.5, 0, 0, 1],
  sand: [0.6, -1, 0.3, 0.3, -0.5],
};
/** What there is between the aspects, by the same properties; an aspect to come finds its own here. */
const HYBRID: Readonly<Record<HybridKind, Properties>> = {
  steam: [0.8, 0.7, 0.7, -0.8, 0],
  magma: [1, -0.6, -0.3, 0.6, -0.2],
  blizzard: [-1, 0.5, 0.8, -0.2, -0.3],
  mire: [0.1, 1, -0.1, -0.1, 0.9],
  lightning: [0.7, -0.2, 1, -0.8, 0],
  glass: [0.9, -1, 0.3, 0.1, -0.4],
  thaw: [0, -0.3, 0.1, 0.2, -0.3],
  ember: [1, -0.1, 0.4, -0.3, 0.8],
  rime: [-1, 1, -0.2, 0.3, -0.3],
  glacier: [-0.8, 0, -1, 1, -0.4],
  frostflower: [-0.6, 0.7, -0.4, 0.5, 0.7],
  salt: [-0.3, -0.6, -0.1, 0.8, -0.7],
  tide: [-0.2, 0.9, 0.9, -0.8, 0],
  clay: [-0.2, 0.6, -0.5, 0.6, -0.2],
  silt: [0.4, 0.1, 0.5, 0, -0.5],
  thunder: [-0.1, 0, 0.3, 0.2, -0.2],
  pollen: [0.2, 0.6, 0.8, -0.7, 0.8],
  'dust storm': [0.4, -0.5, 1, -0.4, -0.4],
  root: [0.3, 0.2, -0.7, 0.8, 0.7],
  dune: [0.5, -1, -0.4, 1, -0.6],
  thorn: [0.8, -0.4, 0.3, 0.3, 0.5],
};

/** What grows where two aspects meet: the word most like the mean of the two. */
export function hybridOf(a: Aspect, b: Aspect): HybridKind {
  const mean = ASPECT[a].map((x, k) => x + ASPECT[b][k]);
  let best: HybridKind = 'steam';
  let most = -Infinity;
  for (const [kind, v] of Object.entries(HYBRID) as [HybridKind, Properties][]) {
    let dot = 0;
    let size = 0;
    v.forEach((x, k) => {
      dot += x * mean[k];
      size += x * x;
    });
    const like = dot / Math.sqrt(size);
    if (like > most) [best, most] = [kind, like];
  }
  return best;
}

/** For every region the part of its landmass, by the ways over land alone. */
export function landmasses(land: Land): Int32Array {
  const { ways } = new WorkedLand(land);
  const of = new Int32Array(land.count).fill(-1);
  let next = 0;
  for (let i = 0; i < land.count; i++) {
    if (of[i] >= 0) continue;
    const stack = [i];
    of[i] = next;
    while (stack.length > 0)
      for (const w of ways[stack.pop()!])
        if (!w.bySea && of[w.to] < 0) {
          of[w.to] = next;
          stack.push(w.to);
        }
    next++;
  }
  return of;
}

/** The field of a school for each shard, by the region it lies in. */
export function schoolFields(land: Land, shards: readonly number[]): Field[] {
  const T = SCHOOL_TUNING;
  const ways = new WorkedLand(land);
  const mass = landmasses(land);
  // To a home the way goes over its own land.
  const far = shards.map((at) => ways.reach([at], Infinity, (i) => mass[i] === mass[at]));
  const homes: number[][] = shards.map(() => []);
  for (let i = 0; i < land.count; i++) {
    let best = -1;
    shards.forEach((at, k) => {
      if (mass[at] === mass[i] && (best < 0 || far[k][i] < far[best][i])) best = k;
    });
    if (best >= 0) homes[best].push(i);
  }
  return shards.map((_, k) => {
    const home = homes[k];
    const widest = Math.max(1, ...home.map((i) => far[k][i]));
    const beyond = ways.reach(home);
    const strength = Float32Array.from(beyond, (x) => T.home * exp(-x / T.fades));
    for (const i of home) strength[i] = 1 - ((1 - T.home) * far[k][i]) / widest;
    return { home, strength };
  });
}

/** The fields of a history's shards, by their numbers in its record: for any reader of a record. */
export const schoolsOf = (record: HistoryRecord, snapshot: Readonly<HistorySnapshot>): Field[] =>
  schoolFields(
    new Land(snapshot),
    record.shards.map((s) => s.region),
  );

/** What a hybrid is like, in the words a people has. */
const LIKE: Readonly<Record<HybridKind, readonly ConceptId[]>> = {
  steam: ['misty', 'rain', 'warm'],
  magma: ['fire', 'stone', 'red'],
  blizzard: ['snow', 'white', 'wind'],
  mire: ['marsh', 'moss', 'reed'],
  lightning: ['thunder', 'storm', 'bright'],
  glass: ['sand', 'bright', 'fire'],
  thaw: ['ice', 'warm', 'fire'],
  ember: ['ash', 'red', 'warm'],
  rime: ['frost', 'misty', 'white'],
  glacier: ['glacier', 'ice', 'stone'],
  frostflower: ['frost', 'bloom', 'rose'],
  salt: ['salt', 'white', 'dry'],
  tide: ['sea', 'moon', 'storm'],
  clay: ['clay', 'wet', 'stone'],
  silt: ['sand', 'river', 'wet'],
  thunder: ['thunder', 'stone', 'storm'],
  pollen: ['bloom', 'wind', 'golden'],
  'dust storm': ['dust', 'storm', 'sand'],
  root: ['oak', 'moss', 'stone'],
  dune: ['dune', 'sand', 'stone'],
  thorn: ['thorn', 'dry', 'bloom'],
};

/** What the people most of those who live there belong to call it (D-1301). */
function nameHybrid(
  sim: Sim,
  id: number,
  kind: HybridKind,
  parents: readonly [number, number],
  regions: readonly number[],
): number {
  const living = new Map<number, number>();
  for (const i of regions)
    if (sim.culture[i] >= 0)
      living.set(sim.culture[i], (living.get(sim.culture[i]) ?? 0) + sim.people[i]);
  // Where nobody lives, the oldest people alive have the word.
  const culture =
    [...living].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ??
    sim.cultures.find((c) => c.rec.died < 0)!.rec.id;
  return sim.names.coin({
    entity: `hybrid/${id}`,
    type: 'magic',
    language: sim.tongue(culture),
    year: sim.year,
    reason: { fact: `there the fields of {shard/${parents[0]}} and {shard/${parents[1]}} meet` },
    licensed: LIKE[kind].map((c, k) => [c, 3 - k] as const),
  }).id;
}

/** The schools and hybrids of the present, with who lives under them. */
export function tellSchools(sim: Sim): { schools: School[]; hybrids: Hybrid[] } {
  const { land, shards } = sim;
  const fields = schoolFields(
    land,
    shards.map((s) => s.rec.region),
  );
  const count = (regions: readonly number[]): number =>
    Math.round(regions.reduce((sum, i) => sum + sim.people[i], 0));
  const strong = fields.map((f) =>
    Array.from(f.strength.keys()).filter((i) => f.strength[i] > SCHOOL_TUNING.hybrid),
  );
  const schools = fields.map((f, shard) => ({
    shard,
    home: f.home,
    strength: Uint8Array.from(f.strength, (x) => Math.round(255 * x)),
    people: count(strong[shard]),
  }));
  const hybrids: Hybrid[] = [];
  for (let a = 0; a < shards.length; a++)
    for (let b = a + 1; b < shards.length; b++) {
      const regions = strong[a].filter((i) => fields[b].strength[i] > SCHOOL_TUNING.hybrid);
      if (regions.length === 0) continue;
      const id = hybrids.length;
      const kind = hybridOf(shards[a].rec.aspect, shards[b].rec.aspect);
      hybrids.push({
        id,
        name: nameHybrid(sim, id, kind, [shards[a].rec.id, shards[b].rec.id], regions),
        kind,
        parents: [a, b],
        regions,
        people: count(regions),
      });
    }
  return { schools, hybrids };
}
