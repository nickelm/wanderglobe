/**
 * The shards of the broken god: where they fell, how their corruption spreads, stirs and calms.
 * A shard falls where the land is most like it, as the design has it: the terrain draws the shard.
 */
import type { ConceptId } from '../../naming/types';
import { clamp01, exp, ramp } from '../maths';
import { counted, thousands } from '../chronicle/prose';
import { ASPECTS } from '../record/types';
import type { Aspect, Cause, Effect, EventKind } from '../record/types';
import type { Land } from './land';
import { draw } from './state';
import type { LiveShard, Sim } from './state';

export const SHARD_TUNING = {
  count: [4, 8],
  /** Least travel cost between two shards (km). */
  apart: 380,
  /** How well the land must suit a shard, 0..1. */
  suits: 0.45,
  /** On a small land both are let go of, until there is a shard for so many regions. */
  shardOf: 15,
  /** Corruption falls to 1/e over this much travel (km). */
  fades: 85,
  /** Chance a year that a resting shard stirs by itself, and that a school wakes it. */
  stirs: 1 / 700,
  wakes: 1 / 450,
} as const;

export const ASPECT_WORDS: Record<Aspect, { concepts: ConceptId[]; ground: string; does: string }> =
  {
    fire: { concepts: ['fire', 'ash', 'burnt', 'red'], ground: 'volcanic ground', does: 'burned' },
    ice: { concepts: ['ice', 'frost', 'winter', 'white'], ground: 'old ice', does: 'froze' },
    deep: { concepts: ['deep', 'dark', 'sea', 'hidden'], ground: 'deep water', does: 'drowned' },
    storm: { concepts: ['storm', 'thunder', 'wind', 'sky'], ground: 'windy heights', does: 'tore' },
    stone: { concepts: ['stone', 'old', 'gray', 'mountain'], ground: 'old rock', does: 'cracked' },
    bloom: { concepts: ['bloom', 'green', 'thorn', 'honey'], ground: 'wet forest', does: 'choked' },
    sand: { concepts: ['sand', 'dust', 'golden', 'sun'], ground: 'dry sand', does: 'buried' },
  };

/** How well a region suits an aspect, 0..1. */
export function suits(land: Land, region: number, aspect: Aspect): number {
  const r = land.s.regions;
  const t = r.temperature[region];
  const province = land.province[region];
  switch (aspect) {
    case 'fire':
      return province === 'volcanic arc' || province === 'hotspot'
        ? 0.6 + 0.4 * ramp(r.top[region], 100, 900)
        : province === 'rift'
          ? 0.35
          : 0;
    case 'ice':
      return ramp(t, -8, -22) * (land.biome[region] === 'ice sheet' ? 1 : 0.7);
    case 'deep':
      return clamp01(0.7 * ramp(r.coast[region], 0.3, 0.9) + r.lake[region]) * ramp(t, -12, 2);
    case 'storm':
      return clamp01(
        0.55 * ramp(r.top[region], 250, 900) + 0.45 * ramp(r.rain[region], 1500, 6000),
      );
    case 'stone':
      return province === 'old mountains' || province === 'shield' || province === 'high plateau'
        ? 0.3 + 0.7 * ramp(r.relief[region], 10, 80)
        : 0.3 * ramp(r.relief[region], 30, 120);
    case 'bloom':
      return (
        ramp(t, 14, 23) * ramp(r.moisture[region], 0.5, 0.95) * clamp01(r.forest[region] * 1.4)
      );
    case 'sand':
      return ramp(t, 8, 22) * ramp(r.moisture[region], 0.3, 0.06);
  }
}

/** Places the shards: a first by lot, then each apart from the others, no aspect twice. */
export function dropShards(sim: Sim, sundering: number): void {
  const { land } = sim;
  const r = sim.rng('shards');
  const [least, most] = SHARD_TUNING.count;
  const count = least + r.int(most - least + 1);
  const nearest = new Float64Array(land.count).fill(Infinity);
  const free = new Set<Aspect>(ASPECTS);
  const enough = Math.min(least, 1 + Math.floor(land.count / SHARD_TUNING.shardOf));
  let eased = 1;
  while (sim.shards.length < count && free.size > 0) {
    const tries: { aspect: Aspect; region: number; score: number }[] = [];
    for (const aspect of free) {
      const scores = Array.from({ length: land.count }, (_, i) => {
        const s = suits(land, i, aspect);
        return nearest[i] < SHARD_TUNING.apart * eased || s < SHARD_TUNING.suits * eased
          ? 0
          : s * s * s;
      });
      const region = draw(r, scores);
      if (region >= 0) tries.push({ aspect, region, score: suits(land, region, aspect) });
    }
    if (tries.length === 0) {
      if (sim.shards.length >= enough || eased < 0.1) break;
      eased *= 0.7;
      continue;
    }
    const pick =
      tries[
        draw(
          r,
          tries.map((x) => x.score),
        )
      ];
    free.delete(pick.aspect);
    addShard(sim, pick.aspect, pick.region, sundering);
    const far = sim.shards[sim.shards.length - 1].far;
    for (let i = 0; i < land.count; i++) nearest[i] = Math.min(nearest[i], far[i]);
  }
}

function addShard(sim: Sim, aspect: Aspect, region: number, sundering: number): void {
  const { land, ground } = sim;
  const id = sim.shards.length;
  const s = land.s.regions;
  const words = ASPECT_WORDS[aspect];
  const top = Math.round(s.top[region]);
  const mean = Math.round(s.temperature[region]);
  const because = {
    fire: `the ground here is volcanic, ${thousands(top)} m at its highest`,
    ice: `the ice lies here all year; the mean is ${mean} °C`,
    deep: s.lake[region] > 0.2 ? 'a deep lake lies here' : 'the coast drops into deep water here',
    storm: `the winds break on these heights, ${thousands(top)} m`,
    stone: `the rock here is ${land.stone[region]}, among the oldest of the land`,
    bloom: 'the forest here is the wettest and thickest for many days round',
    sand: 'nothing holds the ground here but dry sand',
  }[aspect];
  const e = sim.emit(
    'shard-fall',
    region,
    `{shard/${id}} fell on ${words.ground} and the land round it began to turn`,
    {
      who: [['shard', `shard/${id}`]],
      because: [{ event: sundering, how: 'the god was broken' }, { fact: because }],
      effects: [{ what: 'founded', ref: `shard/${id}` }],
      weight: 0.9,
    },
  );
  const far = ground.reach([region]);
  const rest = 0.55 + 0.3 * sim.rng('shards').nextFloat();
  sim.shards.push({
    rec: {
      id,
      name: 0,
      aspect,
      region,
      dir: land.dir(region),
      because,
      fell: sim.year,
      keepers: [],
      events: [e.id],
    },
    far,
    strength: rest,
    rest,
    calms: 0,
    pulse: -1,
    fall: e.id,
    surges: new Map(),
  });
}

/** Names the shards, in the tongue of the people who live nearest to each. */
export function nameShards(sim: Sim): void {
  for (const shard of sim.shards) {
    let near = 0;
    let least = Infinity;
    for (const c of sim.cultures)
      if (shard.far[c.rec.homeland] < least) [near, least] = [c.rec.id, shard.far[c.rec.homeland]];
    shard.rec.name = sim.names.coin({
      entity: `shard/${shard.rec.id}`,
      type: 'shard',
      language: sim.language(near),
      year: sim.year,
      reason: { event: shard.fall },
      licensed: ASPECT_WORDS[shard.rec.aspect].concepts.map((c, i) => [c, 4 - i] as const),
      show: 'english',
    }).id;
  }
}

const falls = new WeakMap<LiveShard, Float32Array>();
function fallOf(shard: LiveShard): Float32Array {
  let f = falls.get(shard);
  if (!f) falls.set(shard, (f = Float32Array.from(shard.far, (x) => exp(-x / SHARD_TUNING.fades))));
  return f;
}

/** The corruption of this year, from every shard; the strongest counts. */
export function spreadCorruption(sim: Sim): void {
  sim.corruption.fill(0);
  sim.corrupter.fill(-1);
  for (const shard of sim.shards) {
    const f = fallOf(shard);
    for (let i = 0; i < f.length; i++) {
      const c = Math.min(1, shard.strength * f[i]);
      if (c > sim.corruption[i]) {
        sim.corruption[i] = c;
        sim.corrupter[i] = shard.rec.id;
      }
    }
  }
}

/** What leaves many dead in a district. */
const DEADLY = new Set<EventKind>([
  'plague',
  'famine',
  'eruption',
  'corruption',
  'battle',
  'siege',
  'settlement-sacked',
]);

/** Stirs and calms the shards; once a year. */
export function stirShards(sim: Sim): void {
  const r = sim.rng('corruption');
  for (const shard of sim.shards) {
    const { rec } = shard;
    if (shard.pulse >= 0) {
      if (sim.year >= shard.calms) {
        shard.pulse = -1;
        // Each stirring leaves the shard a little less at rest than it was.
        shard.rest = Math.min(0.95, shard.rest + 0.02);
      }
      continue;
    }
    shard.strength += (shard.rest - shard.strength) * 0.02;
    const keeper = rec.keepers[rec.keepers.length - 1]?.realm ?? -1;
    // The people who rule there, if they have a school of it.
    const school =
      keeper >= 0 && sim.isAlive(keeper) ? sim.cultures[sim.realms[keeper].rec.culture] : undefined;
    const drawn = school?.rec.school?.shard === rec.id;
    // Many deaths beside a shard rouse it; its own last outbreak and the fall of a crown do not.
    const lately = sim.blows[rec.region].filter(
      (b) =>
        sim.felt(b) > 0.25 && !rec.events.includes(b.event) && DEADLY.has(sim.events[b.event].kind),
    );
    // Whoever prays to a shard rouses it; whoever keeps watch over it lets it rest.
    const held = keeper >= 0 && sim.isAlive(keeper) ? sim.realms[keeper].rec.faith : -1;
    const faith = held >= 0 && sim.faiths[held].rec.shard === rec.id ? sim.faiths[held].rec : null;
    const devotion = faith?.stance === 'worship' ? 1.6 : faith?.stance === 'ward' ? 0.5 : 1;
    const chance =
      devotion * sim.temper.stir * (SHARD_TUNING.stirs + (drawn ? SHARD_TUNING.wakes : 0)) +
      (lately.length > 0 ? 1 / 250 : 0);
    if (sim.year < 120 || !r.chance(chance)) continue;
    const because: Cause[] = sim
      .causesOf(lately, 1)
      .map((c) => ('event' in c ? { ...c, how: `a shard wakes where many die, and ${c.how}` } : c));
    if (drawn && r.chance(0.7)) {
      because.push({
        event: school!.schooled,
        how: `the {culture/${school!.rec.id}} drew on it under {realm/${keeper}}, for their school`,
      });
    }
    if (faith?.stance === 'worship')
      because.push({
        event: faith.bornEvent,
        how: `{realm/${keeper}} held to the {faith/${faith.id}} and prayed for it to wake`,
      });
    if (because.length === 0)
      because.push({ fact: 'a shard stirs by itself every few centuries, and nobody knows why' });
    shard.strength = 1.3 + 0.9 * r.nextFloat();
    shard.calms = sim.year + 30 + r.int(70);
    let lost = 0;
    let struck = 0;
    const fall = fallOf(shard);
    const hit: number[] = [];
    const deadOf: [region: number, dead: number][] = [];
    for (let i = 0; i < fall.length; i++) {
      const more = Math.min(1, shard.strength * fall[i]) - sim.corruption[i];
      if (more < 0.12 || sim.people[i] <= 0) continue;
      const dead = sim.people[i] * more * 0.45;
      sim.people[i] -= dead;
      lost += dead;
      struck++;
      hit.push(i);
      deadOf.push([i, dead]);
    }
    const e = sim.emit(
      'corruption',
      rec.region,
      `{shard/${rec.id}} stirred and ${ASPECT_WORDS[rec.aspect].does} the land round it` +
        (struck > 0 ? `; ${lostWords(lost)} died or fled from ${counted(struck, 'district')}` : ''),
      {
        who: [
          ['shard', `shard/${rec.id}`],
          ...(keeper >= 0 && sim.isAlive(keeper) ? ([['keeper', `realm/${keeper}`]] as const) : []),
        ],
        because,
        effects: [
          { what: 'changed', ref: `shard/${rec.id}`, text: 'stirred' },
          ...losses(sim, deadOf),
        ],
        weight: 0.45 + Math.min(0.4, sim.toll(lost) / 60_000),
      },
    );
    rec.events.push(e.id);
    shard.surges.set(e.id, shard.strength);
    shard.pulse = e.id;
    for (const i of hit) sim.strike(i, e.id, `{shard/${rec.id}} had poisoned the land`, 0.7);
    for (const realm of new Set(hit.map((i) => sim.owner[i])))
      if (realm >= 0) {
        const live = sim.realms[realm];
        const share = hit.filter((i) => sim.owner[i] === realm).length / live.regions.length;
        sim.strikeRealm(
          live,
          e.id,
          `{shard/${rec.id}} had stirred in the lands of {realm/${live.id}}`,
          0.3 + 0.6 * share,
        );
        live.stress += 0.25 * share;
      }
  }
}

/**
 * Who lost how many, as effects: the realms first, then the districts, the worst first. `what`
 * says what became of them.
 */
export function losses(
  sim: Sim,
  dead: readonly (readonly [region: number, dead: number])[],
  text = 'people',
): Effect[] {
  const realms = new Map<number, number>();
  for (const [i, n] of dead)
    if (sim.owner[i] >= 0) realms.set(sim.owner[i], (realms.get(sim.owner[i]) ?? 0) + n);
  const list = (kind: 'realm' | 'region', of: Iterable<readonly [number, number]>): Effect[] =>
    [...of]
      .map(([id, n]): Effect => ({
        what: 'lost',
        ref: `${kind}/${id}`,
        amount: Math.round(n),
        text,
      }))
      .filter((x) => x.amount! > 0)
      .sort((a, b) => b.amount! - a.amount!);
  return [...list('realm', realms), ...list('region', dead)];
}

/** "about 1,200 people". */
export function lostWords(n: number): string {
  const x = Math.max(1, n);
  const digits = x >= 10_000 ? 1000 : x >= 1000 ? 100 : 10;
  const rounded = Math.max(digits === 10 ? 10 : digits, Math.round(x / digits) * digits);
  return `about ${String(rounded).replace(/\B(?=(\d{3})+$)/g, ',')} people`;
}

/** The realm that holds a shard's region keeps the shard. */
export function noteKeepers(sim: Sim): void {
  for (const shard of sim.shards) {
    const { rec } = shard;
    const now = sim.owner[rec.region];
    const last = rec.keepers[rec.keepers.length - 1]?.realm ?? -1;
    if (now === last) continue;
    const event = sim.lastOwnerEvent[rec.region];
    rec.keepers.push({ year: sim.year, realm: now, event: event >= 0 ? event : shard.fall });
  }
}
