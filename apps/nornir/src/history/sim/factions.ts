/**
 * The blocs of the present day (P-027, Section 6): the realms that stand gather round the shards
 * they pray to, study or live by, and draw together until three to five are left, each of a size
 * to matter, at least two of them enemies, and those with an enemy in common often sworn allies.
 */
import type { ConceptId } from '../../naming/types';
import { counted } from '../chronicle/prose';
import { clamp, ramp } from '../maths';
import type { Aspect, Cause, Faction, School, Stance } from '../record/types';
import { markOf, prayed } from './culture';
import { inForce, landClaims } from './realms';
import { ASPECT_WORDS } from './shards';
import { sanctuaryOf, startsOf } from './starts';
import type { Sim } from './state';

export const FACTION_TUNING = {
  least: 3,
  most: 5,
  share: 0.15,
  /** What holding a shard is worth when patrons are given out, against being looked to by all. */
  held: 0.6,
  /** What it is worth then that the shard has made their leading people like itself, half of it for any
   * mark that shows; and the mark (`markOf`) that is worth it all. */
  marked: 2,
  plain: 0.2,
  /** What it costs that it has left none on them: more than all the rest, so that nobody is given such
   * a shard while there is another way to give them out. */
  bare: 10,
  /** Least size of a people that can lead a side, against its largest. */
  leads: 0.5,
  /** Years after which a war between two sides begins to be forgotten, and is. */
  remembered: [80, 400],
  /** What an enemy of both is worth to two sides that think of swearing a pact, the liking a pact
   * needs with that, and the most of the people the two may have together. */
  foe: 0.35,
  sworn: -0.2,
  together: 0.7,
} as const;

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

export function formFactions(sim: Sim, taught: readonly School[]): Faction[] {
  const T = FACTION_TUNING;
  const units: Unit[] = [];
  let total = 0;
  for (const live of sim.living) total += live.people;
  if (sim.shards.length === 0 || !(total > 0)) return [];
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
  const smallest = (list: readonly Bloc[]): Bloc =>
    list.reduce((a, b) => (b.people < a.people ? b : a));
  while (blocs.length > wanted) blocs = dissolve(sim, blocs, smallest(blocs), total);
  while (blocs.length < T.least) {
    // The largest that has two parts; where none has, the largest realm of all is cut in two first.
    const parted = blocs.filter((b) => b.units.length > 1);
    const large = (parted.length > 0 ? parted : blocs).reduce((a, b) =>
      b.people > a.people ? b : a,
    );
    if (large.units.length < 2 && !cut(sim, large)) break;
    const half = split(sim, large);
    if (!half) break;
    blocs.push(half);
  }
  // Those too small to matter win over the likeliest realms of the others.
  for (const b of blocs) while (b.people < total * T.share && win(sim, b, blocs, total * T.share));
  // A side is a people that a shard has made (D-206). Whoever looks to a shard that has left no mark
  // on them, only because the others are farther off, is no side of their own while enough others are.
  while (blocs.length > T.least) {
    const given = patrons(sim, blocs);
    const bare = blocs.filter((b, k) => {
      const regions = b.units.flatMap((u) => u.regions);
      return plain(sim, leader(sim, regions, given[k]), given[k]) === 0;
    });
    if (bare.length === 0) break;
    blocs = dissolve(sim, blocs, smallest(bare), total);
  }
  blocs.sort((a, b) => b.people - a.people);
  return name(sim, blocs, total, taught);
}

/** The blocs without one of them, whose realms go to those they like best, and sooner to few than to many. */
function dissolve(sim: Sim, blocs: readonly Bloc[], gone: Bloc, total: number): Bloc[] {
  const rest = blocs.filter((b) => b !== gone);
  const fit = (b: Bloc): number => bond(sim, gone, b) - (1.5 * b.people) / total;
  const best = rest.reduce((a, b) => (fit(b) > fit(a) ? b : a));
  for (const u of gone.units) join(best, u);
  return rest;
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
    const f = sim.faith[i] >= 0 ? sim.faiths[sim.faith[i]].rec : null;
    // Whoever shuns a shard gathers round it less than whoever prays to it or watches it.
    if (f && f.shard >= 0) pull[f.shard] += (f.stance === 'shun' ? 0.3 : 0.8) * p;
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

/** Cuts the one realm of a bloc in two, by which end of it each region lies nearer to. */
function cut(sim: Sim, b: Bloc): boolean {
  const whole = b.units.reduce((a, u) => (u.regions.length > a.regions.length ? u : a));
  if (whole.regions.length < 2) return false;
  const inside = new Set(whole.regions);
  const through = (i: number): boolean => inside.has(i);
  const farthest = (from: number): number => {
    const d = sim.ground.reach([from], Infinity, through);
    return whole.regions.reduce((x, i) => (d[i] > d[x] ? i : x), from);
  };
  const one = farthest(sim.realms[whole.realm].capitalRegion);
  const ends = [farthest(one), one].map((i) => sim.ground.reach([i], Infinity, through));
  const there = whole.regions.filter((i) => ends[1][i] < ends[0][i]);
  const here = whole.regions.filter((i) => !there.includes(i));
  if (here.length === 0 || there.length === 0) return false;
  leave(b, whole);
  join(b, unit(sim, whole.realm, here));
  join(b, unit(sim, whole.realm, there));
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
  const near = sim.ground.reach([sim.realms[seed.realm].capitalRegion]);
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

/** How plain the mark of a shard is on a culture, 0..1; 0 where it has left none. */
function plain(sim: Sim, culture: number, shard: number): number {
  if (culture < 0) return 0;
  const mark = markOf(sim, culture, shard);
  return mark > 0 ? 0.5 + 0.5 * ramp(mark, 0, FACTION_TUNING.plain) : 0;
}

/**
 * The culture that leads those who gather round a shard: of the largest among them and any at least
 * half its size, the one that is most and that the shard has made most like itself. Whoever bears no
 * mark of it leads only where nobody does.
 */
function leader(sim: Sim, regions: readonly number[], shard: number): number {
  const sum = new Map<number, number>();
  for (const i of regions) {
    const c = sim.culture[i];
    if (c >= 0) sum.set(c, (sum.get(c) ?? 0) + sim.people[i]);
  }
  const largest = Math.max(0, ...sum.values());
  const rank = (c: number, people: number): number => {
    const mark = plain(sim, c, shard);
    return people / largest + mark + (mark > 0 ? 1 : 0);
  };
  let best = -1;
  let most = -1;
  for (const [c, people] of [...sum].sort((x, y) => y[1] - x[1] || x[0] - y[0])) {
    if (people < largest * FACTION_TUNING.leads) break;
    const v = rank(c, people);
    if (v > most) [best, most] = [c, v];
  }
  return best;
}

/**
 * The patrons: one shard a bloc, so that all together they are given to those who look to them, and
 * whose leading people has lived by them long enough to have grown like them (D-206).
 */
function patrons(sim: Sim, blocs: Bloc[]): number[] {
  const n = sim.shards.length;
  const T = FACTION_TUNING;
  const fits = blocs.map((b) => {
    const regions = b.units.flatMap((u) => u.regions);
    const holds = new Set(regions);
    return Array.from(b.pull, (x, k) => {
      const held = holds.has(sim.shards[k].rec.region) ? T.held : 0;
      const mark = plain(sim, leader(sim, regions, k), k);
      return x / (b.people + 1) + held + (mark > 0 ? T.marked * mark : -T.bare);
    });
  });
  let best: number[] = [];
  let most = -1;
  // At most 7 × 6 × 5 × 4 × 3 ways; the first of the best wins.
  const give = (chosen: number[], sum: number): void => {
    if (chosen.length === blocs.length) {
      if (sum > most) [best, most] = [chosen, sum];
      return;
    }
    for (let k = 0; k < n; k++)
      // Where there are fewer shards than blocs, two must want the same.
      if (!chosen.includes(k) || chosen.length >= n)
        give([...chosen, k], sum + fits[chosen.length][k]);
  };
  give([], 0);
  return best;
}

/** What a side does about its shard, by the faith most of those who care about it hold. */
const STANDS: Record<Stance | 'none', { they: string; it: string; look: string; does: string }> = {
  worship: { they: 'stand together for', it: 'stands for', look: 'pray to', does: 'prays to it' },
  ward: {
    they: 'stand watch together over',
    it: 'stands watch over',
    look: 'keep watch over',
    does: 'keeps watch over it',
  },
  shun: {
    they: 'stand together against',
    it: 'stands against',
    look: 'have turned against',
    does: 'will not have it named',
  },
  none: { they: 'stand together round', it: 'stands by', look: 'look to', does: '' },
};

/** Words for a side's name that say what it is: how it stands to its shard, and its people's bent. */
function nameWords(sim: Sim, f: Faction, stance: Stance | 'none', learned: number) {
  const t = sim.cultures[f.culture].rec.traits;
  const words: [ConceptId, number][] = [
    ['oath', stance === 'worship' ? 3 : 0.4],
    ['holy', stance === 'worship' ? 2 : 0],
    ['watch', stance === 'ward' ? 3 : 0.1],
    ['shield', stance === 'ward' ? 2 : 0.2],
    ['warden', stance === 'ward' ? 2 : 0],
    ['gate', stance === 'shun' ? 3 : 0],
    ['law', stance === 'shun' ? 2 : 0.2],
    ['quiet', stance === 'shun' ? 2 : 0],
    ['hand', 0.3 + 2 * learned],
    ['hall', 2 * learned],
    ['spear', 3 * Math.max(0, t.martial)],
    ['clan', 1.5 * Math.max(0, t.insularity)],
  ];
  return words.filter(([, w]) => w > 0);
}

const share = (sim: Sim, regions: readonly number[], of: (i: number) => boolean): number => {
  let yes = 0;
  let all = 1e-9;
  for (const i of regions) {
    all += sim.people[i];
    if (of(i)) yes += sim.people[i];
  }
  return yes / all;
};

/** The value most of the people of some regions share, passing over those below 0. */
function chief(sim: Sim, regions: readonly number[], of: (i: number) => number): number {
  const sum = new Map<number, number>();
  for (const i of regions) if (of(i) >= 0) sum.set(of(i), (sum.get(of(i)) ?? 0) + sim.people[i]);
  return [...sum].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0]?.[0] ?? -1;
}

const most = (x: number): string => (x > 0.5 ? 'most' : 'many');

/** Why a side gathers round its shard: only what is true of it, and how it stands to the shard. */
function reasons(sim: Sim, f: Faction) {
  const K = `{shard/${f.shard}}`;
  const because: Cause[] = [];
  const { rec, fall } = sim.shards[f.shard];
  const holder = sim.owner[rec.region];
  if (f.regions.includes(rec.region) && holder >= 0)
    because.push({
      event: sim.lastOwnerEvent[rec.region],
      how: `{realm/${holder}} had come to hold ${K}`,
    });
  const about = (i: number): number =>
    sim.faith[i] >= 0 && sim.faiths[sim.faith[i]].rec.shard === f.shard ? sim.faith[i] : -1;
  const faith = chief(sim, f.regions, about);
  const pray = share(sim, f.regions, (i) => about(i) === faith && faith >= 0);
  let stance: Stance | 'none' = 'none';
  if (pray >= 0.2) {
    ({ stance } = sim.faiths[faith].rec);
    because.push({
      event: sim.faiths[faith].rec.bornEvent,
      how: `${most(pray)} of them hold to the {faith/${faith}}, which ${STANDS[stance].does}`,
    });
  }
  const school = (i: number): number =>
    sim.culture[i] >= 0 && sim.cultures[sim.culture[i]].rec.school?.shard === f.shard
      ? sim.culture[i]
      : -1;
  const learned = share(sim, f.regions, (i) => school(i) >= 0);
  if (learned >= 0.2) {
    const c = chief(sim, f.regions, school);
    because.push({
      event: sim.cultures[c].schooled,
      how: `${most(learned)} of them have learned its ways, the {culture/${c}} first among them`,
    });
  }
  const near = share(sim, f.regions, (i) => nearestShard(sim, i) === f.shard);
  if (near >= 0.25 || because.length === 0)
    because.push({
      event: fall,
      how:
        near >= 0.25
          ? `${most(near)} of them live nearer to ${K} than to any other`
          : `no other side had claimed ${K}`,
    });
  if (markOf(sim, f.culture, f.shard) >= FACTION_TUNING.plain / 2)
    because.push({
      event: rec.events[rec.events.length - 1],
      how: `the {culture/${f.culture}} at their head had ${prayed(sim, f.culture, f.shard) ? 'long been devoted to' : 'lived long by'} ${K} and grown like it`,
    });
  // What binds the realms to each other: an oath, or a war fought side by side.
  const oath = [...sim.treaties]
    .reverse()
    .find(
      (t) => t.kind === 'alliance' && t.end < 0 && t.parties.every((x) => f.realms.includes(x)),
    );
  const war = [...sim.wars]
    .reverse()
    .find((w) =>
      [w.attackers, w.defenders].some((x) => x.filter((y) => f.realms.includes(y)).length > 1),
    );
  if (oath) {
    const [a, b] = oath.parties;
    because.push({
      event: oath.startEvent,
      how: `{realm/${a}} and {realm/${b}} had sworn to stand by each other`,
    });
  } else if (war) {
    const side = [war.attackers, war.defenders].find(
      (x) => x.filter((y) => f.realms.includes(y)).length > 1,
    )!;
    const [a, b] = side.filter((x) => f.realms.includes(x));
    because.push({
      event: war.events[0],
      how: `{realm/${a}} and {realm/${b}} had fought on one side in {war/${war.id}}`,
    });
  }
  return { because, stance, learned };
}

/** Aspects that undo each other, a prior for enmity (D-219), and how. */
const OPPOSED: readonly (readonly [Aspect, Aspect, string])[] = [
  ['fire', 'ice', 'what the one burns the other freezes'],
  ['storm', 'stone', 'what the one holds up the other tears down'],
  ['deep', 'sand', 'what the one drowns the other dries'],
];

/** One reason for how two sides stand, and how much it weighs, below 0 for enmity. */
interface Ground {
  by: number;
  because: string;
  event?: number;
}

function grounds(sim: Sim, a: Faction, b: Faction): Ground[] {
  const out: Ground[] = [];
  // What their realms think of each other, told by the pair that weighs most in it.
  let opinion = 0;
  let weight = 0;
  const pairs: { x: number; y: number; v: number }[] = [];
  for (const x of a.realms)
    for (const y of b.realms) {
      const rel = x === y ? undefined : sim.known(x, y);
      if (!rel) continue;
      const w = Math.min(sim.realms[x].people, sim.realms[y].people);
      opinion += rel.opinion * w;
      weight += w;
      pairs.push({ x, y, v: rel.opinion * w });
    }
  if (weight > 0 && opinion !== 0) {
    const top = pairs.reduce((p, q) => (q.v * opinion > p.v * opinion ? q : p));
    out.push({ by: opinion / weight, ...told(sim, top.x, top.y, opinion > 0) });
  }

  const met = (x: number[], y: number[]): boolean =>
    x.some((r) => a.realms.includes(r)) && y.some((r) => b.realms.includes(r));
  const war = [...sim.wars]
    .reverse()
    .find((w) => met(w.attackers, w.defenders) || met(w.defenders, w.attackers));
  if (war) {
    const ago = war.end < 0 ? 0 : sim.year - war.end;
    const [fresh, gone] = FACTION_TUNING.remembered;
    const by = -0.35 * ramp(ago, gone, fresh);
    if (by < 0)
      out.push({
        by,
        event: war.events[war.events.length - 1],
        because:
          ago === 0
            ? `{war/${war.id}} has only now been fought`
            : `{war/${war.id}} is ${counted(ago, 'year')} past and not forgotten`,
      });
  }

  const sa = sim.shards[a.shard].rec;
  const sb = sim.shards[b.shard].rec;
  if (a.shard === b.shard)
    out.push({ by: -0.35, because: `both would have {shard/${a.shard}} for their own` });
  const against = OPPOSED.find(
    ([x, y]) => [x, y].includes(sa.aspect) && [x, y].includes(sb.aspect),
  );
  if (against && a.shard !== b.shard) {
    const [first, second] = against[0] === sa.aspect ? [sa, sb] : [sb, sa];
    out.push({
      by: -0.3,
      because: `they look to {shard/${first.id}} and {shard/${second.id}}, and ${against[2]}`,
    });
  }

  const fa = a.faith >= 0 ? sim.faiths[a.faith].rec : null;
  const fb = b.faith >= 0 ? sim.faiths[b.faith].rec : null;
  if (fa && fa === fb)
    out.push({ by: 0.25, event: fa.bornEvent, because: `both hold to the {faith/${fa.id}}` });
  else if (fa && fb && fa.shard === fb.shard && fa.shard >= 0)
    out.push({
      by: -0.35,
      event: Math.max(fa.bornEvent, fb.bornEvent),
      because: `one holds to the {faith/${fa.id}} and the other to the {faith/${fb.id}}, and the two teach opposite things about {shard/${fa.shard}}`,
    });
  return out;
}

/** Why two realms like each other or do not. */
function told(sim: Sim, x: number, y: number, well: boolean): Omit<Ground, 'by'> {
  const rel = sim.known(x, y)!;
  const both = `{realm/${x}} and {realm/${y}}`;
  if (well) {
    if (inForce(sim, rel.alliance))
      return {
        event: sim.treaties[rel.alliance].startEvent,
        because: `${both} are sworn to each other`,
      };
    const trade = inForce(sim, rel.trade) ? sim.treaties[rel.trade] : null;
    if (trade)
      return {
        event: trade.startEvent,
        because: `${both} have traded since ${trade.start}`,
      };
    return { because: `${both} have long been on good terms` };
  }
  const claim = landClaims(sim, rel).pop();
  if (claim)
    return { event: claim.event, because: `${claim.how}, and it is remembered at both courts` };
  const [fx, fy] = [sim.realms[x].rec.faith, sim.realms[y].rec.faith];
  if (fx >= 0 && fy >= 0 && fx !== fy)
    return {
      because: `{realm/${x}} holds to the {faith/${fx}} and {realm/${y}} to the {faith/${fy}}, and neither trusts the other`,
    };
  return { because: `${both} are ill neighbors` };
}

/** The reason that weighs most on the side the sum came down on. */
function chiefGround(list: readonly Ground[], score: number): Ground {
  const sign = score < 0 ? -1 : 1;
  const best = list.reduce<Ground | null>(
    (x, y) => (!x || y.by * sign > x.by * sign ? y : x),
    null,
  );
  return best ?? { by: 0, because: 'they know little of each other' };
}

function name(sim: Sim, blocs: Bloc[], total: number, taught: readonly School[]): Faction[] {
  const given = patrons(sim, blocs);
  const factions = blocs.map((b, id): Faction => {
    const shard = given[id];
    const regions = b.units.flatMap((u) => u.regions).sort((x, y) => x - y);
    const culture = Math.max(0, leader(sim, regions, shard));
    const faith = chief(sim, regions, (i) => sim.faith[i]);
    let capital = -1;
    let greatest = -1;
    const holy = faith >= 0 ? sim.faiths[faith].rec.holySite : -1;
    for (const i of regions) {
      const s = sim.seatOf(i);
      if (s < 0) continue;
      const v = sim.settlements[s].people * (i === holy ? 3 : 1);
      if (v > greatest) [capital, greatest] = [s, v];
    }
    const realms = [...new Set(b.units.map((u) => u.realm))].sort((x, y) => x - y);
    const mine = new Set(regions);
    // A school is learned where its field is strong, more by a people that has made it its own, and
    // most by whoever holds the shard (D-204).
    const schools = sim.shards.map((s, k) => {
      let sum = 0;
      for (const i of regions) sum += (sim.people[i] * taught[k].strength[i]) / 255;
      const own = share(
        sim,
        regions,
        (i) => sim.culture[i] >= 0 && sim.cultures[sim.culture[i]].rec.school?.shard === k,
      );
      return sum * (mine.has(s.rec.region) ? 2 : 1) * (1 + own);
    });
    let sum = 0;
    for (const x of schools) sum += x;
    // Out of every shard's reach, a side has what little it knows from its patron.
    if (sum <= 0) schools[shard] = sum = 1;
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
      schools: schools
        .map((x, k) => ({ shard: k, weight: Math.round((x / sum) * 1000) / 1000 }))
        .filter((x) => x.weight >= 0.02)
        .sort((x, y) => y.weight - x.weight),
      sanctuary: null,
      starts: [],
      attitudes: [],
      text: '',
    };
  });

  // Attitudes: what their realms think of each other, what they fought, what their shards do to
  // each other, and how they pray.
  const pairs: { a: Faction; b: Faction; score: number; list: Ground[] }[] = [];
  for (const a of factions)
    for (const b of factions) {
      if (a.id >= b.id) continue;
      const list = grounds(sim, a, b);
      let score = 0;
      for (const g of list) score += g.by;
      pairs.push({ a, b, score: clamp(score, -1, 1), list });
    }
  pairs.sort((x, y) => x.score - y.score || x.a.id - y.a.id || x.b.id - y.b.id);
  pairs.forEach((p, k) => {
    // At least one pair must be enemies (P-031 needs a borderland): the two least fond.
    const stance = p.score < -0.35 || k === 0 ? 'hostile' : p.score < 0.12 ? 'wary' : 'friendly';
    const score = Math.round(p.score * 100) / 100;
    let why = chiefGround(p.list, stance === 'hostile' ? -1 : p.score);
    // Enemies for want of worse ones: each would gather the shards, and only one side can.
    if (stance === 'hostile' && why.by >= 0)
      why = {
        by: 0,
        because: `each wants both {shard/${p.a.shard}} and {shard/${p.b.shard}} in its own keeping`,
      };
    const { because, event } = why;
    const told = { score, stance, because, ...(event === undefined ? {} : { event }) } as const;
    p.a.attitudes.push({ faction: p.b.id, ...told });
    p.b.attitudes.push({ faction: p.a.id, ...told });
  });

  for (const f of factions) {
    f.attitudes.sort((x, y) => x.faction - y.faction);
    const aspect = sim.shards[f.shard].rec.aspect;
    const { because, stance, learned } = reasons(sim, f);
    const says = STANDS[stance];
    f.text = `The realms that ${says.look} {shard/${f.shard}}: ${Math.round(f.share * 100)}% of the people, in ${counted(f.realms.length, 'realm')}`;
    const lead = f.realms.reduce((x, y) => (sim.realms[y].people > sim.realms[x].people ? y : x));
    const e = sim.emit(
      'faction-formed',
      f.capital >= 0
        ? sim.settlements[f.capital].rec.region
        : f.regions.reduce((x, y) => (sim.people[y] > sim.people[x] ? y : x)),
      f.realms.length === 1
        ? `{realm/${lead}} ${says.it} {shard/${f.shard}}, as {faction/${f.id}}`
        : `{realm/${lead}} and ${counted(f.realms.length - 1, 'other realm')} ${says.they} {shard/${f.shard}}, as {faction/${f.id}}`,
      {
        who: [
          ['faction', `faction/${f.id}`],
          ...f.realms.map((x) => ['member', `realm/${x}`] as const),
        ],
        because,
        effects: [{ what: 'founded', ref: `faction/${f.id}` }],
        weight: 0.8,
        ...(f.capital >= 0 ? { settlement: f.capital } : {}),
      },
    );
    const words = ASPECT_WORDS[aspect].concepts
      .slice(0, 3)
      .map((c, k): [ConceptId, number] => [c, 6 - k]);
    f.name = sim.names.coin({
      entity: `faction/${f.id}`,
      type: 'faction',
      language: sim.tongue(f.culture),
      year: sim.year,
      reason: { event: e.id },
      licensed: sim.unlike(
        factions.slice(0, factions.indexOf(f)).map((x) => x.name),
        [...words, ...nameWords(sim, f, stance, learned)],
      ),
      show: 'english',
    }).id;
  }
  swearPacts(sim, factions);
  for (const f of factions) {
    const foes = f.attitudes.filter((a) => a.stance === 'hostile');
    f.sanctuary = sanctuaryOf(sim, f);
    f.starts = startsOf(
      sim,
      f,
      foes.flatMap((a) => factions[a.faction].regions),
    );
  }
  for (const d of sim.deeds) {
    // Whoever lives there now remembers it, if the land has a faction.
    const f = factions.find((x) => x.regions.includes(d.region));
    if (f) d.faction = f.id;
  }
  return factions;
}

const towards = (f: Faction, other: number): Faction['attitudes'][number] =>
  f.attitudes.find((x) => x.faction === other)!;

/**
 * Two sides swear a pact where they like each other well enough, and sooner against an enemy of both:
 * a common foe makes friends of sides that only distrusted each other. A side has one ally at most,
 * and no two that would hold nearly all the people are allied.
 */
function swearPacts(sim: Sim, factions: Faction[]): void {
  const T = FACTION_TUNING;
  const most = Math.min(...factions.flatMap((f) => f.attitudes.map((x) => x.score)));
  const pairs: { a: Faction; b: Faction; foe?: Faction; liking: number }[] = [];
  for (const a of factions)
    for (const { faction, score } of a.attitudes) {
      const b = factions[faction];
      // The worst of enemies stay enemies: a border needs two sides (P-031).
      if (b.id < a.id || score <= most || a.share + b.share > T.together) continue;
      const [foe] = factions
        .filter(
          (c) =>
            c !== a &&
            c !== b &&
            towards(a, c.id).stance === 'hostile' &&
            towards(b, c.id).stance === 'hostile',
        )
        .sort((x, y) => y.share - x.share || x.id - y.id);
      const liking = score + (foe ? T.foe : 0);
      if (liking >= T.sworn && (foe || score >= 0.12)) pairs.push({ a, b, foe, liking });
    }
  pairs.sort((x, y) => y.liking - x.liking || x.a.id - y.a.id || x.b.id - y.b.id);
  const sworn = new Set<number>();
  for (const { a, b, foe } of pairs) {
    if (sworn.has(a.id) || sworn.has(b.id)) continue;
    sworn.add(a.id).add(b.id);
    const was = towards(a, b.id);
    const both = `{faction/${a.id}} and {faction/${b.id}}`;
    const because: Cause[] = [];
    if (foe) {
      const formed = sim.events.findLast((e) =>
        e.effects.some((x) => x.what === 'founded' && x.ref === `faction/${foe.id}`),
      )!;
      because.push({ event: formed.id, how: `{faction/${foe.id}} was the enemy of both` });
    }
    // What stood between them, or what they had in common already.
    if (!foe || was.stance === 'friendly')
      because.push(
        was.event === undefined ? { fact: was.because } : { event: was.event, how: was.because },
      );
    const seat = a.capital >= 0 ? sim.settlements[a.capital].rec.region : a.regions[0];
    const e = sim.emit(
      'faction-pact',
      seat,
      foe
        ? `${both} swore to stand together against {faction/${foe.id}}${was.stance === 'hostile' ? ', and let their own quarrel rest' : ''}`
        : `${both} swore to stand by each other`,
      {
        who: [
          ['ally', `faction/${a.id}`],
          ['ally', `faction/${b.id}`],
        ],
        because,
        effects: [
          { what: 'gained', ref: `faction/${a.id}`, text: 'an ally' },
          { what: 'gained', ref: `faction/${b.id}`, text: 'an ally' },
        ],
        weight: 0.75,
      },
    );
    const told = {
      stance: 'allied',
      event: e.id,
      because: foe
        ? `they are sworn to each other against {faction/${foe.id}}`
        : 'they are sworn to each other',
    } as const;
    Object.assign(was, told);
    Object.assign(towards(b, a.id), told);
  }
}
