/**
 * The blocs of the present day (P-027, Section 6): the realms that stand gather round the shards
 * they pray to, study or live by, and draw together until three to five are left, each of a size
 * to matter, at least two of them enemies.
 */
import type { ConceptId } from '../../naming/types';
import { exp } from '../maths';
import type { Faction } from '../record/types';
import { ASPECT_WORDS } from './shards';
import type { Sim } from './state';

export const FACTION_TUNING = {
  least: 3,
  most: 5,
  share: 0.15,
  /** Reach of a shard's field off its own land (km), and its loss across its own (P-030). */
  abroad: 200,
} as const;

/** A shard's field at a region: 1 where it lies to 0.8 at its land's far end, fading over sea. */
export function field(sim: Sim, shard: number, region: number): number {
  const s = sim.shards[shard];
  const node = sim.land.s.regions.node;
  const d = s.far[region];
  if (d === Infinity) return 0;
  return node[region] === node[s.rec.region]
    ? 1 - 0.2 * Math.min(1, d / longest(sim, shard))
    : 0.8 * exp(-Math.max(0, d - 60) / FACTION_TUNING.abroad);
}
const lengths = new WeakMap<object, number>();
function longest(sim: Sim, shard: number): number {
  const s = sim.shards[shard];
  let most = lengths.get(s);
  if (most === undefined) {
    most = 1;
    const node = sim.land.s.regions.node;
    for (let i = 0; i < s.far.length; i++)
      if (node[i] === node[s.rec.region] && s.far[i] < Infinity) most = Math.max(most, s.far[i]);
    lengths.set(s, most);
  }
  return most;
}

/** A realm, or a part of one that is too large to stand on one side. */
interface Unit {
  realm: number;
  regions: number[];
  people: number;
  pull: Float64Array;
}
interface Bloc {
  units: Unit[];
  people: number;
  /** Shards by how much of the bloc looks to each. */
  pull: Float64Array;
}

export function formFactions(sim: Sim): Faction[] {
  const T = FACTION_TUNING;
  const units: Unit[] = [];
  let total = 0;
  for (const live of sim.living) total += live.people;
  if (sim.shards.length === 0 || total <= 0) return [];
  for (const live of sim.living) {
    if (live.people > total * 0.4) {
      // One realm over half the world: its own parts take sides.
      const parts = new Map<number, number[]>();
      for (const i of live.regions) {
        const k = nearestShard(sim, i);
        const list = parts.get(k);
        if (list) list.push(i);
        else parts.set(k, [i]);
      }
      for (const [, regions] of [...parts].sort((a, b) => a[0] - b[0]))
        units.push(unit(sim, live.id, regions));
    } else units.push(unit(sim, live.id, [...live.regions]));
  }

  let blocs: Bloc[] = sim.shards.map(() => ({
    units: [],
    people: 0,
    pull: new Float64Array(sim.shards.length),
  }));
  for (const u of units) join(blocs[top(u.pull)], u);
  blocs = blocs.filter((b) => b.units.length > 0);

  const wanted = T.least + sim.rng('factions').int(T.most - T.least + 1);
  while (blocs.length > wanted) {
    const small = blocs.reduce((a, b) => (b.people < a.people ? b : a));
    const rest = blocs.filter((b) => b !== small);
    // Into the one they like best, and sooner into a small one than a great one.
    const fit = (b: Bloc): number => bond(sim, small, b) - (1.5 * b.people) / total;
    const best = rest.reduce((a, b) => (fit(b) > fit(a) ? b : a));
    for (const u of small.units) join(best, u);
    blocs = rest;
  }
  while (blocs.length < T.least) {
    const large = blocs.reduce((a, b) => (b.people > a.people ? b : a));
    const half = split(sim, large);
    if (!half) break;
    blocs.push(half);
  }
  // Those too small to matter win over the likeliest realms of the others.
  for (const b of blocs) while (b.people < total * T.share && win(sim, b, blocs, total * T.share));
  blocs.sort((a, b) => b.people - a.people);
  return name(sim, blocs, total);
}

function nearestShard(sim: Sim, region: number): number {
  let best = 0;
  for (const s of sim.shards) if (s.far[region] < sim.shards[best].far[region]) best = s.rec.id;
  return best;
}

function unit(sim: Sim, realm: number, regions: number[]): Unit {
  const pull = new Float64Array(sim.shards.length);
  let people = 0;
  for (const i of regions) {
    const p = sim.people[i];
    people += p;
    pull[nearestShard(sim, i)] += p;
    const f = sim.faith[i];
    if (f >= 0 && sim.faiths[f].rec.shard >= 0) pull[sim.faiths[f].rec.shard] += 0.8 * p;
    const c = sim.culture[i];
    const school = c >= 0 ? sim.cultures[c].rec.school : null;
    if (school) pull[school.shard] += 0.8 * p;
  }
  return { realm, regions, people, pull };
}

function top(pull: Float64Array): number {
  let best = 0;
  pull.forEach((x, k) => {
    if (x > pull[best]) best = k;
  });
  return best;
}

function join(b: Bloc, u: Unit): void {
  b.units.push(u);
  b.people += u.people;
  u.pull.forEach((x, k) => (b.pull[k] += x));
}
function leave(b: Bloc, u: Unit): void {
  b.units.splice(b.units.indexOf(u), 1);
  b.people -= u.people;
  u.pull.forEach((x, k) => (b.pull[k] -= x));
}

/** How two sets of realms stand: their opinions, their shards, and whether they touch. */
function bond(sim: Sim, a: Bloc, b: Bloc): number {
  let opinion = 0;
  let weight = 0;
  let touch = 0;
  for (const u of a.units)
    for (const v of b.units) {
      if (u.realm === v.realm) {
        touch++;
        continue;
      }
      const rel = sim.known(u.realm, v.realm);
      if (!rel) continue;
      const w = Math.min(u.people, v.people);
      opinion += rel.opinion * w;
      weight += w;
      if (sim.realms[u.realm].neighbors.has(v.realm)) touch++;
    }
  let shared = 0;
  a.pull.forEach((x, k) => (shared += Math.min(x / (a.people + 1), b.pull[k] / (b.people + 1))));
  return (weight > 0 ? opinion / weight : -0.2) + 0.5 * shared + (touch > 0 ? 0.8 : -0.8);
}

/** Moves the unit most drawn to a bloc's shard from another that can spare it. */
function win(sim: Sim, b: Bloc, blocs: Bloc[], wanted: number): boolean {
  if (b.people >= wanted) return false;
  const shard = top(b.pull);
  let best: { from: Bloc; u: Unit; v: number } | null = null;
  const mine = new Set(b.units.map((u) => u.realm));
  for (const from of blocs) {
    if (from === b) continue;
    for (const u of from.units) {
      if (from.people - u.people < wanted) continue;
      const beside = [...mine].some((r) => sim.realms[r].neighbors.has(u.realm));
      const v = u.pull[shard] / (u.people + 1) + (beside ? 1.5 : 0) - u.people / (wanted * 4);
      if (!best || v > best.v) best = { from, u, v };
    }
  }
  if (!best) return false;
  leave(best.from, best.u);
  join(b, best.u);
  return true;
}

/** Divides a bloc by the two shards that pull most, or round its two realms least fond of each other. */
function split(sim: Sim, b: Bloc): Bloc | null {
  if (b.units.length < 2) return null;
  const first = top(b.pull);
  const order = [...b.units].sort(
    (u, v) =>
      u.pull[first] / (u.people + 1) - v.pull[first] / (v.people + 1) ||
      u.regions[0] - v.regions[0],
  );
  const out: Bloc = { units: [], people: 0, pull: new Float64Array(b.pull.length) };
  const seed = order[0];
  const goal = b.people * 0.42;
  leave(b, seed);
  join(out, seed);
  const near = sim.land.reach([sim.realms[seed.realm].capitalRegion]);
  const rest = order
    .slice(1)
    .sort((u, v) => near[u.regions[0]] - near[v.regions[0]] || u.regions[0] - v.regions[0]);
  for (const u of rest) {
    if (out.people >= goal || b.units.length < 2) break;
    if (out.people + u.people > b.people) continue;
    leave(b, u);
    join(out, u);
  }
  return out;
}

const FACTION_WORDS: [ConceptId, number][] = [
  ['oath', 1.6],
  ['shield', 1],
  ['warden', 1],
  ['hand', 0.8],
  ['star', 0.6],
  ['law', 0.5],
];

function name(sim: Sim, blocs: Bloc[], total: number): Faction[] {
  const taken = new Set<number>();
  const factions = blocs.map((b, id): Faction => {
    let shard = -1;
    b.pull.forEach((x, k) => {
      if (!taken.has(k) && (shard < 0 || x > b.pull[shard])) shard = k;
    });
    if (shard < 0) shard = top(b.pull);
    taken.add(shard);
    const regions = b.units.flatMap((u) => u.regions).sort((x, y) => x - y);
    const by = (of: (i: number) => number): number => {
      const sum = new Map<number, number>();
      for (const i of regions) sum.set(of(i), (sum.get(of(i)) ?? 0) + sim.people[i]);
      return [...sum].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0][0];
    };
    const culture = Math.max(
      0,
      by((i) => sim.culture[i]),
    );
    const faith = by((i) => sim.faith[i]);
    let capital = -1;
    const holy = faith >= 0 ? sim.faiths[faith].rec.holySite : -1;
    for (const i of regions) {
      const s = sim.seatOf(i);
      if (s < 0) continue;
      const v = sim.settlements[s].people * (i === holy ? 3 : 1);
      if (capital < 0 || v > sim.settlements[capital].people) capital = s;
    }
    const realms = [...new Set(b.units.map((u) => u.realm))].sort((x, y) => x - y);
    const schools = new Float64Array(sim.shards.length);
    for (const i of regions)
      sim.shards.forEach((_, k) => (schools[k] += sim.people[i] * field(sim, k, i)));
    let sum = 0;
    for (const x of schools) sum += x;
    const mine = new Set(regions);
    const shards = sim.shards.filter((s) => mine.has(s.rec.region)).map((s) => s.rec.id);
    return {
      id,
      name: 0,
      shard,
      shards: shards.filter((s) => s !== shard),
      realms,
      regions,
      capital,
      culture,
      faith,
      people: Math.round(b.people),
      share: b.people / total,
      schools: Array.from(schools, (x, k) => ({
        shard: k,
        weight: Math.round((x / sum) * 1000) / 1000,
      }))
        .filter((x) => x.weight >= 0.02)
        .sort((x, y) => y.weight - x.weight),
      attitudes: [],
      text: '',
    };
  });

  // Attitudes: what their realms think of each other, what they fought, and how they pray.
  const pairs: { a: Faction; b: Faction; score: number; because: string }[] = [];
  for (const a of factions)
    for (const b of factions) {
      if (a.id >= b.id) continue;
      let opinion = 0;
      let weight = 0;
      for (const x of a.realms)
        for (const y of b.realms) {
          const rel = x === y ? undefined : sim.known(x, y);
          if (!rel) continue;
          const w = Math.min(sim.realms[x].people, sim.realms[y].people);
          opinion += rel.opinion * w;
          weight += w;
        }
      const war = [...sim.wars]
        .reverse()
        .find(
          (w) =>
            (w.attackers.some((x) => a.realms.includes(x)) &&
              w.defenders.some((x) => b.realms.includes(x))) ||
            (w.attackers.some((x) => b.realms.includes(x)) &&
              w.defenders.some((x) => a.realms.includes(x))),
        );
      const fa = a.faith >= 0 ? sim.faiths[a.faith].rec : null;
      const fb = b.faith >= 0 ? sim.faiths[b.faith].rec : null;
      const clash =
        fa !== null && fb !== null && fa.id !== fb.id && fa.shard === fb.shard && fa.shard >= 0;
      const score =
        (weight > 0 ? opinion / weight : 0) -
        (war ? 0.35 : 0) -
        (clash ? 0.35 : 0) +
        (fa !== null && fa === fb ? 0.25 : 0);
      const because = war
        ? `{war/${war.id}} is ${sim.year - (war.end < 0 ? sim.year : war.end)} years past and not forgotten`
        : clash
          ? `one holds to the {faith/${fa.id}} and the other to the {faith/${fb.id}}`
          : fa !== null && fa === fb
            ? `both hold to the {faith/${fa.id}}`
            : 'they know little of each other';
      pairs.push({ a, b, score, because });
    }
  pairs.sort((x, y) => x.score - y.score || x.a.id - y.a.id || x.b.id - y.b.id);
  pairs.forEach((p, k) => {
    // At least one pair must be enemies (P-031 needs a borderland): the two least fond.
    const stance = p.score < -0.35 || k === 0 ? 'hostile' : p.score < 0.12 ? 'wary' : 'friendly';
    const score = Math.round(p.score * 100) / 100;
    p.a.attitudes.push({ faction: p.b.id, score, stance, because: p.because });
    p.b.attitudes.push({ faction: p.a.id, score, stance, because: p.because });
  });

  for (const f of factions) {
    f.attitudes.sort((x, y) => x.faction - y.faction);
    const aspect = sim.shards[f.shard].rec.aspect;
    f.text = `The realms that look to {shard/${f.shard}}: ${Math.round(f.share * 100)}% of the people, in ${f.realms.length} ${f.realms.length === 1 ? 'realm' : 'realms'}`;
    const lead = f.realms.reduce((x, y) => (sim.realms[y].people > sim.realms[x].people ? y : x));
    const learned = sim.cultures[f.culture].schooled;
    const e = sim.emit(
      'faction-formed',
      sim.settlements[f.capital].rec.region,
      f.realms.length === 1
        ? `{realm/${lead}} stands for {shard/${f.shard}}, as {faction/${f.id}}`
        : `{realm/${lead}} and ${f.realms.length - 1} more stand together for {shard/${f.shard}}, as {faction/${f.id}}`,
      {
        who: [
          ['faction', `faction/${f.id}`],
          ...f.realms.map((x) => ['member', `realm/${x}`] as const),
        ],
        because: [
          { event: sim.shards[f.shard].fall, how: `they live by {shard/${f.shard}}` },
          ...(f.faith >= 0
            ? [
                {
                  event: sim.faiths[f.faith].rec.bornEvent,
                  how: `most of them hold to the {faith/${f.faith}}`,
                },
              ]
            : []),
          ...(learned >= 0 ? [{ event: learned, how: 'they share a school' }] : []),
        ],
        effects: [{ what: 'founded', ref: `faction/${f.id}` }],
        weight: 0.8,
        settlement: f.capital,
      },
    );
    const words = ASPECT_WORDS[aspect].concepts.map((c, k): [ConceptId, number] => [c, 6 - k]);
    f.name = sim.names.coin({
      entity: `faction/${f.id}`,
      type: 'faction',
      language: sim.tongue(f.culture),
      year: sim.year,
      reason: { event: e.id },
      licensed: [...words, ...FACTION_WORDS],
      show: 'english',
    }).id;
  }
  for (const d of sim.deeds) {
    // Whoever lives there now remembers it, if the land has a faction.
    const f = factions.find((x) => x.regions.includes(d.region));
    if (f) d.faction = f.id;
  }
  return factions;
}
