/**
 * The sides of the present day (P-073): the states of each realm's peoples that hang together round
 * its heartland make one realm, and whoever is left over stands in at most a few neutral sides. The
 * realms are at war with each other; neutral sides trade with all of them and fight for none.
 */
import { counted } from '../chronicle/prose';
import { clamp, ramp } from '../maths';
import { BASES } from '../record/kinds';
import type { Aspect, Base, Cause, Faction, School, Stance } from '../record/types';
import { closeWays } from './cradles';
import { markOf, prayed } from './culture';
import { inForce, landClaims } from './realms';
import { sanctuaryOf, startsOf } from './starts';
import type { Sim } from './state';

export const FACTION_TUNING = {
  /** The least and the most of the people a realm may have, a little within what is asked (0.2 to 0.4). */
  least: 0.215,
  most: 0.385,
  /** The least part of a realm that hangs together, a little within what is asked (0.8). */
  whole: 0.84,
  /** What is asked, of a realm's wholeness and of the share of its own peoples in it. */
  asked: 0.8,
  /** How many of its peoples' other lands a realm may grow from, where its largest is shut in. */
  hearts: 3,
  /** The size of the parts in which those beyond a wide water come to a realm short of people. */
  landing: 0.01,
  /** How many others may live on the strip that joins a realm's own to it, against those. */
  strip: 0.35,
  /** How many neutral sides there are at most, and the least part of the people that is one of its own. */
  neutral: 3,
  small: 0.03,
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
} as const;

/** A state, or a part of one that spans more than one side. */
interface Unit {
  realm: number;
  regions: number[];
  people: number;
  /** How many of its people are of each realm's peoples. */
  of: Record<Base, number>;
}
interface Bloc {
  base: Base | null;
  units: Unit[];
  people: number;
}

const sizeOf = (units: readonly Unit[]): number => units.reduce((sum, u) => sum + u.people, 0);

function unit(sim: Sim, realm: number, regions: number[]): Unit {
  const of = Object.fromEntries(BASES.map((b) => [b, 0])) as Record<Base, number>;
  let people = 0;
  for (const i of regions) {
    people += sim.people[i];
    const base = sim.baseIn(i);
    if (base) of[base] += sim.people[i];
  }
  return { realm, regions, people, of };
}

export function formFactions(sim: Sim, taught: readonly School[]): Faction[] {
  let total = 0;
  for (const live of sim.living) total += live.people;
  if (sim.shards.length === 0 || !(total > 0)) return [];
  return name(sim, sides(sim, total), total, taught);
}

/** The sides, and how near each realm comes to what is asked of it: 1 where it hangs together and is of its own peoples. */
interface Sides {
  blocs: Bloc[];
  fits: Map<Base, number>;
}

/**
 * The sides of the present. A realm grows from the largest land of its peoples; where others shut
 * that in, so that it could grow only by scattered islands, from the next largest that does better.
 */
function sides(sim: Sim, total: number): Bloc[] {
  const T = FACTION_TUNING;
  const ways = closeWays(sim);
  const worst = (x: Sides): number => Math.min(...x.fits.values());
  let best = grow(sim, ways, total, {});
  const from: Partial<Record<Base, number>> = {};
  for (const base of BASES) {
    if ((best.fits.get(base) ?? 1) >= 1) continue;
    for (let k = 1; k <= T.hearts && worst(best) < 1; k++) {
      const other = grow(sim, ways, total, { ...from, [base]: k });
      if (worst(other) > worst(best)) [best, from[base]] = [other, k];
    }
  }
  return best.blocs;
}

/** The sides grown from each realm's largest heartland, or from the one so many below it. */
function grow(
  sim: Sim,
  ways: ReturnType<typeof closeWays>,
  total: number,
  from: Partial<Record<Base, number>>,
): Sides {
  const T = FACTION_TUNING;
  const units = sim.living.flatMap((live) => parts(sim, ways, live.id, total));

  // Which units touch: by land, or over a narrow strait.
  const at = new Int32Array(sim.land.count).fill(-1);
  let beside: Set<number>[] = [];
  let index = new Map<Unit, number>();
  const link = (): void => {
    units.forEach((u, k) => u.regions.forEach((i) => (at[i] = k)));
    beside = units.map((u, k) => {
      const out = new Set<number>();
      for (const i of u.regions)
        for (const w of ways[i]) if (at[w.to] >= 0 && at[w.to] !== k) out.add(at[w.to]);
      return out;
    });
    index = new Map(units.map((u, k) => [u, k]));
  };
  link();
  const touch = (u: Unit, v: Unit): boolean => beside[index.get(u)!].has(index.get(v)!);
  /** The units in pieces that hang together, the most peopled first. */
  const pieces = (list: readonly Unit[]): Unit[][] => {
    const left = new Set(list);
    const out: Unit[][] = [];
    for (const u of list) {
      if (!left.delete(u)) continue;
      const piece = [u];
      for (const x of piece) for (const v of [...left]) if (touch(x, v) && left.delete(v)) piece.push(v); // prettier-ignore
      out.push(piece);
    }
    return out.sort((a, b) => sizeOf(b) - sizeOf(a) || index.get(a[0])! - index.get(b[0])!);
  };

  const home = (u: Unit): Base | null => {
    const best = BASES.reduce((a, b) => (u.of[b] > u.of[a] ? b : a));
    return u.of[best] > 0.5 * u.people ? best : null;
  };
  const free = new Set(units);
  const realms = BASES.map((base): Bloc => {
    const all = pieces(units.filter((u) => home(u) === base));
    const heart = all[Math.min(from[base] ?? 0, all.length - 1)] ?? [];
    heart.forEach((u) => free.delete(u));
    return { base, units: heart, people: sizeOf(heart) };
  }).filter((b) => b.units.length > 0);

  // The loosest states of one too large go their own way: those whose peoples are least of it and
  // that lie farthest out, as long as the rest still hangs together.
  for (const b of realms) {
    if (b.people <= T.most * total) continue;
    const seat = b.units.reduce((x, y) => (y.people > x.people ? y : x));
    const far = sim.ground.reach([sim.realms[seat.realm].capitalRegion]);
    const out = (u: Unit): number =>
      Math.min(...u.regions.map((i) => far[i])) / 400 - (2 * u.of[b.base!]) / (u.people + 1);
    for (const u of [...b.units].sort((x, y) => out(y) - out(x))) {
      if (b.people <= T.most * total) break;
      if (u === seat || b.people - u.people < T.least * total) continue;
      const rest = b.units.filter((v) => v !== u);
      if (pieces(rest).length > 1) continue;
      b.units = rest;
      b.people -= u.people;
      free.add(u);
    }
  }
  // Its own who live beyond a strip of others come in with whoever lives between, where those are few.
  const adopt = (b: Bloc, list: readonly Unit[]): void => {
    for (const u of list) {
      if (b.people + u.people > T.most * total || !free.delete(u)) continue;
      b.units.push(u);
      b.people += u.people;
    }
  };
  for (const b of realms)
    for (;;) {
      let best: Unit[] | null = null;
      let most = 0;
      for (const piece of pieces([...free].filter((u) => home(u) === b.base))) {
        const gain = sizeOf(piece);
        for (const u of free) {
          const fits = b.people + u.people + gain <= T.most * total;
          if (!fits || u.people > T.strip * gain || gain - u.people <= most) continue;
          if (piece.some((v) => touch(u, v)) && b.units.some((v) => touch(u, v)))
            [best, most] = [[u, ...piece], gain - u.people];
        }
      }
      if (!best) break;
      adopt(b, best);
    }
  // Its own who live cut off from the rest go with it all the same, the smallest first or, for a realm
  // that is short of people, the largest, while enough of it still hangs together.
  for (const b of realms) {
    const main = b.people;
    const own = pieces([...free].filter((u) => home(u) === b.base));
    if (b.people >= T.least * total) own.reverse();
    for (const piece of own) {
      const size = sizeOf(piece);
      const small = size <= T.small * total || b.people < T.least * total;
      if (!small || b.people + size > T.most * total || main < T.whole * (b.people + size))
        continue;
      adopt(b, piece);
    }
  }
  // Where a wide water parts a realm's own and it is short of people, the nearest of those beyond it
  // go with it, as many as leave it whole.
  for (const b of realms) {
    if (b.people >= T.least * total) continue;
    const main = b.people;
    const own = [...free].filter((u) => home(u) === b.base);
    const small = own.flatMap((u) => halves(sim, u, T.landing * total));
    if (small.length > own.length) {
      own.forEach((u) => free.delete(u));
      units.splice(0, units.length, ...units.filter((u) => !own.includes(u)), ...small);
      small.forEach((u) => free.add(u));
      link();
    }
    const far = sim.ground.reach(b.units.flatMap((u) => u.regions));
    const way = (u: Unit): number => Math.min(...u.regions.map((i) => far[i]));
    for (const u of small.sort((x, y) => way(x) - way(y) || x.regions[0] - y.regions[0]))
      if (b.people < T.least * total && main >= T.whole * (b.people + u.people)) adopt(b, [u]);
  }
  // One too small is joined by free neighbors, its own peoples first, and then by those of a realm
  // that has enough without them; by neighbors of its main part before those of its parts beyond the
  // water, who would leave it in two halves.
  const stands = (list: readonly Unit[]): boolean => sizeOf(pieces(list)[0]) >= 0.98 * sizeOf(list);
  for (;;) {
    const [b] = realms
      .filter((x) => x.people < T.least * total)
      .sort((x, y) => x.people - y.people);
    if (!b) break;
    let best: { u: Unit; from: Bloc | null } | null = null;
    let most = -Infinity;
    const [main] = pieces(b.units);
    const holds = (u: Unit): boolean =>
      main.some((v) => touch(u, v)) || sizeOf(main) >= T.whole * (b.people + u.people);
    const consider = (u: Unit, from: Bloc | null): void => {
      if (b.people + u.people > T.most * total || !b.units.some((v) => touch(u, v))) return;
      const v =
        (2 * u.of[b.base!]) / (u.people + 1) +
        u.people / total -
        (from ? 3 : 0) -
        (holds(u) ? 0 : 6);
      if (v > most) [best, most] = [{ u, from }, v];
    };
    for (const u of free) consider(u, null);
    for (const from of realms) {
      if (from === b) continue;
      for (const u of from.units)
        if (from.people - u.people > T.least * total && stands(from.units.filter((v) => v !== u))) consider(u, from); // prettier-ignore
    }
    if (!best) break;
    const { u, from } = best as { u: Unit; from: Bloc | null };
    if (from) {
      from.units = from.units.filter((v) => v !== u);
      from.people -= u.people;
    } else free.delete(u);
    b.units.push(u);
    b.people += u.people;
  }
  // The rest: each piece by itself, the small ones with the nearest of the others.
  let neutral: Bloc[] = pieces([...free]).map((list) => ({ base: null, units: list, people: sizeOf(list) })); // prettier-ignore
  while (neutral.length > 1) {
    const least = neutral.reduce((a, b) => (b.people < a.people ? b : a));
    if (neutral.length <= T.neutral && least.people >= T.small * total) break;
    const far = sim.ground.reach(least.units.flatMap((u) => u.regions));
    const way = (b: Bloc): number =>
      Math.min(...b.units.flatMap((u) => u.regions.map((i) => far[i])));
    const rest = neutral.filter((b) => b !== least);
    const near = rest.reduce((a, b) => (way(b) < way(a) ? b : a));
    near.units.push(...least.units);
    near.people += least.people;
    neutral = rest;
  }
  neutral.sort((a, b) => b.people - a.people);
  const fits = realms.map((b): [Base, number] => {
    const holds = sizeOf(pieces(b.units)[0]) / b.people;
    const own = b.units.reduce((sum, u) => sum + u.of[b.base!], 0) / b.people;
    return [b.base!, Math.min(1, holds / T.asked, own / T.asked, b.people / (T.least * total))];
  });
  return { blocs: [...realms, ...neutral], fits: new Map(fits) };
}

/**
 * A state as the sides see it: whole, but for one that has gathered so many lands of another realm's
 * peoples, or so much of the world, that its parts take sides of their own.
 */
function parts(
  sim: Sim,
  ways: readonly (readonly { to: number; cost: number }[])[],
  realm: number,
  total: number,
): Unit[] {
  const live = sim.realms[realm];
  const whole = unit(sim, realm, [...live.regions]);
  const own = Math.max(...BASES.map((b) => whole.of[b]));
  const mixed = BASES.some((b) => whole.of[b] < own && whole.of[b] > 0.04 * total);
  // Every state by what of it hangs together, and by whose peoples live there where there are several.
  const alike = (i: number, j: number): boolean => !mixed || sim.baseIn(i) === sim.baseIn(j);
  const list = apart(ways, live.regions, alike).map((x) => unit(sim, realm, x));
  return mixed || whole.people >= 0.15 * total
    ? list.flatMap((u) => halves(sim, u, 0.12 * total))
    : list;
}

/** Regions in pieces, each of which hangs together by ways between regions that are alike. */
function apart(
  ways: readonly (readonly { to: number; cost: number }[])[],
  regions: Iterable<number>,
  alike: (i: number, j: number) => boolean,
): number[][] {
  const left = new Set(regions);
  const out: number[][] = [];
  for (const i of regions) {
    if (!left.delete(i)) continue;
    const piece = [i];
    for (const x of piece)
      for (const { to } of ways[x])
        if (left.has(to) && alike(i, to)) {
          left.delete(to);
          piece.push(to);
        }
    out.push(piece);
  }
  return out;
}

/** Cuts a part in two, by which end of it each region lies nearer to, until each is of a size to move. */
function halves(sim: Sim, u: Unit, size: number): Unit[] {
  if (u.people <= size || u.regions.length < 2) return [u];
  const inside = new Set(u.regions);
  const through = (i: number): boolean => inside.has(i);
  const farthest = (from: number): number => {
    const d = sim.ground.reach([from], Infinity, through);
    return u.regions.reduce((x, i) => (d[i] > d[x] && d[i] < Infinity ? i : x), from);
  };
  const one = farthest(u.regions[0]);
  const ends = [farthest(one), one].map((i) => sim.ground.reach([i], Infinity, through));
  const there = u.regions.filter((i) => ends[1][i] < ends[0][i]);
  const here = u.regions.filter((i) => !(ends[1][i] < ends[0][i]));
  if (here.length === 0 || there.length === 0) return [u];
  return [here, there].flatMap((list) => halves(sim, unit(sim, u.realm, list), size));
}

function nearestShard(sim: Sim, region: number): number {
  let best = 0;
  for (const s of sim.shards) if (s.far[region] < sim.shards[best].far[region]) best = s.rec.id;
  return best;
}

/** How much of a side looks to each shard: lives near it, prays to it, or has learned its ways. */
function pullOf(sim: Sim, regions: readonly number[]): Float64Array {
  const pull = new Float64Array(sim.shards.length);
  for (const i of regions) {
    const p = sim.people[i];
    pull[nearestShard(sim, i)] += p;
    const f = sim.faith[i] >= 0 ? sim.faiths[sim.faith[i]].rec : null;
    // Whoever shuns a shard gathers round it less than whoever prays to it or watches it.
    if (f && f.shard >= 0) pull[f.shard] += (f.stance === 'shun' ? 0.3 : 0.8) * p;
    const c = sim.culture[i];
    const school = c >= 0 ? sim.cultures[c].rec.school : null;
    if (school) pull[school.shard] += 0.8 * p;
  }
  return pull;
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
 * mark of it leads only where nobody does. A realm is led by one of its own peoples.
 */
function leader(sim: Sim, regions: readonly number[], shard: number, base: Base | null): number {
  const sum = new Map<number, number>();
  for (const i of regions) {
    const c = sim.culture[i];
    if (c >= 0 && (base === null || sim.cultures[c].rec.base === base))
      sum.set(c, (sum.get(c) ?? 0) + sim.people[i]);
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
    return Array.from(pullOf(sim, regions), (x, k) => {
      const held = holds.has(sim.shards[k].rec.region) ? T.held : 0;
      const mark = plain(sim, leader(sim, regions, k, b.base), k);
      return x / (b.people + 1) + held + (mark > 0 ? T.marked * mark : -T.bare);
    });
  });
  let best: number[] = [];
  let most = -Infinity;
  // At most 7 × 6 × 5 × 4 × 3 × 2 ways; the first of the best wins.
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
const STANDS: Record<Stance | 'none', { look: string; does: string }> = {
  worship: { look: 'pray to', does: 'prays to it' },
  ward: { look: 'keep watch over', does: 'keeps watch over it' },
  shun: { look: 'have turned against', does: 'will not have it named' },
  none: { look: 'look to', does: '' },
};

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

/** Why a side stands together: only what is true of it, and how it stands to its shard. */
function reasons(sim: Sim, f: Faction) {
  const K = `{shard/${f.shard}}`;
  const because: Cause[] = [];
  const { rec, fall } = sim.shards[f.shard];
  if (f.base) {
    // The first of its peoples, from whom the others have their tongue.
    const first = sim.cultures.find((c) => c.rec.base === f.base)!.rec;
    const kin = share(sim, f.regions, (i) => sim.baseIn(i) === f.base);
    because.push({
      event: first.bornEvent,
      how:
        first.id === f.culture
          ? `${most(kin)} of them were {culture/${first.id}} or their kin, with one mother tongue`
          : `${most(kin)} of them were kin of the {culture/${first.id}}, with one mother tongue`,
    });
  } else
    because.push({ fact: 'they lay between the realms or beyond them, and would fight for none' });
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
  return { because, stance };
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
    const culture = Math.max(0, leader(sim, regions, shard, b.base));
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
      base: b.base,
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
  pairs.forEach((p) => {
    // The realms are at war with each other. Who is neutral fights nobody, whatever they think.
    const war = p.a.base !== null && p.b.base !== null;
    const stance = war ? 'hostile' : p.score < 0 ? 'wary' : 'friendly';
    const score = Math.round(p.score * 100) / 100;
    let why = chiefGround(p.list, stance === 'hostile' ? -1 : p.score);
    // Enemies for want of a worse reason: each would gather the shards, and only one side can.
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
    const { because, stance } = reasons(sim, f);
    const part = `${Math.round(f.share * 100)}% of the people, in ${counted(f.realms.length, 'state')}. Most ${STANDS[stance].look} {shard/${f.shard}}`;
    f.text = f.base
      ? `The realm of the {culture/${f.culture}} and their kin: ${part}`
      : `Neutral lands, which trade with every realm and fight for none: ${part}`;
    const lead = f.realms.reduce((x, y) => (sim.realms[y].people > sim.realms[x].people ? y : x));
    const seat =
      f.capital >= 0
        ? sim.settlements[f.capital].rec.region
        : f.regions.reduce((x, y) => (sim.people[y] > sim.people[x] ? y : x));
    const others =
      f.realms.length === 1 ? '' : ` and ${counted(f.realms.length - 1, 'other state')}`;
    const does = f.base ? (others ? 'stand together' : 'stands') : others ? 'take no side' : 'takes no side'; // prettier-ignore
    const e = sim.emit(
      'faction-formed',
      seat,
      `{realm/${lead}}${others} ${does}, as {faction/${f.id}}`,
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
    // A land's name in its own tongue (P-073).
    f.name = sim.names.coin({
      entity: `faction/${f.id}`,
      type: 'land',
      language: sim.tongue(f.culture),
      year: sim.year,
      reason: { event: e.id },
      licensed: [...sim.ground.concepts(seat), ['land', 3], ['people', 0.7]],
    }).id;
  }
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
