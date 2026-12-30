/**
 * Wars: what they are fought over, who is drawn in, a campaign a year at the border between the
 * two sides, and the peace. Armies are levies on foot and mounted; nothing here is counted finer
 * than a battle.
 */
import { wayOf } from '../record/kinds';
import type { NamePart } from '../../naming/types';
import { clamp01, exp, lerp, log, ramp } from '../maths';
import type { Cause, Effect, HallSiege, HistoryEvent, War, WarKind } from '../record/types';
import { fieldsLost, hallTaken } from './below';
import { roadsOf } from './deepRoads';
import { burnOut, hallOf, setGate } from './halls';
import { lodges, ordinal, ruin } from './peoples';
import { capital, counted } from '../chronicle/prose';
import { bentBy } from './culture';
import { breach, broughtTogether, cameBy, heldBehind, tollsOf, wallBefore } from './greatWorks';
import { die, earn, GROWN, lives, makePerson } from './persons';
import {
  greatestTown,
  conquering,
  crowding,
  endRealm,
  endTreaty,
  inForce,
  landClaims,
  setOverlord,
  succeed,
  surveyRealm,
  throneClaim,
  wonBy,
} from './realms';
import type { Dwelling } from './land';
import { lostWords } from './shards';
import type { LiveRealm, LiveSettlement, Relation, Sim } from './state';
import { draw, STRAIT, TICK } from './state';
import { phrase } from './wording';
import { stolenBy } from './treasures';

export const WAR_TUNING = {
  /** Chance a tick of the strongest wish becoming a war. */
  chance: 0.05,
  /** Share of a people that can be called to arms. */
  levy: 0.05,
  /**
   * Chance that an army burns a place of a district it has won, in country that lies waste already
   * and in country that war has not touched, where there is more to burn; how much less each village
   * burned makes it for the rest of the war, since the others are warned; and that nobody builds
   * there again.
   */
  burns: [0.4, 1],
  warned: 0.5,
  forGood: 0.88,
  /** Longest war (years). */
  longest: 18,
} as const;

interface Side {
  realms: number[];
  /** 0 fresh, 1 spent. */
  spent: number;
  /** Regions the other side took and has not given back, and whose each was. */
  lost: Map<number, number>;
  /** Commanders who are no rulers, by realm. */
  generals: Map<number, number>;
}
interface LiveWar {
  rec: War;
  begin: number;
  sides: [Side, Side];
  /** Who marches this year: 0 the attacker, 1 the defender. */
  turn: 0 | 1;
  /** Travel cost to the goal, to steer the march. */
  toGoal: Float64Array;
  /** Which state of the ways it was measured over (`WorkedLand.revision`). */
  surveyed: number;
  held: number;
  /** A hall whose gate the attackers of the year lie before: it takes years, and the war waits for it. */
  hall: HallCamp | null;
  /** Fights won in it, by who led. */
  wins: Map<number, number>;
  /** Villages burned in it. */
  burned: number;
  over: boolean;
}
interface HallCamp {
  seat: number;
  region: number;
  lead: number;
  foe: number;
  event: number;
  /** The gate of a hall beneath fields already taken, whose lord is still the old one. */
  beneath: boolean;
  /** Years the grain behind the gate lasts. */
  grain: number;
  rec: HallSiege;
}
const liveWars = new WeakMap<Sim, LiveWar[]>();
const warsOf = (sim: Sim): LiveWar[] => {
  let w = liveWars.get(sim);
  if (!w) liveWars.set(sim, (w = []));
  return w;
};

const pow = (x: number, p: number): number => (x <= 0 ? 0 : exp(log(x) * p));

/** Fighters a realm can call up. */
export function strength(sim: Sim, live: LiveRealm): number {
  const t = sim.cultures[live.rec.culture].rec.traits;
  return (
    live.people *
    WAR_TUNING.levy *
    (0.8 + 0.35 * t.martial) *
    (0.45 + 0.65 * live.cohesion) *
    // Who digs does not march.
    (1 - Math.min(0.4, live.hands / (live.people * WAR_TUNING.levy * 2 + 1))) *
    (conquering(sim, live) ? 2.2 : 1) *
    (live.rec.government === 'empire' ? 0.8 : live.rec.government === 'chiefdom' ? 1.1 : 1)
  );
}

// ---- Names that come again: the Second Battle of … ----

const ORDINALS = ['', 'Second ', 'Third '];
const counts = new WeakMap<Sim, Map<string, number>>();
/** How often a name has been given already. */
const used = (sim: Sim, template: string, base: string): number =>
  counts.get(sim)?.get(`${template}|${base}`) ?? 0;
export function again(sim: Sim, template: string, base: string): string {
  let m = counts.get(sim);
  if (!m) counts.set(sim, (m = new Map()));
  const n = used(sim, template, base);
  m.set(`${template}|${base}`, n + 1);
  const tens = Math.floor(((n + 1) % 100) / 10);
  const end = tens === 1 ? 'th' : (['th', 'st', 'nd', 'rd'][(n + 1) % 10] ?? 'th');
  const ordinal = ORDINALS[n] ?? `${n + 1}${end} `;
  return template.replace(/^the /, `the ${ordinal}`);
}

/** A place name for a battle: the town, or the river or height it was fought by. */
function battleground(sim: Sim, region: number): number {
  const r = sim.rng('battlegrounds');
  const near = sim.land.features[region].filter((f) => {
    const kind = sim.land.s.features[f].kind;
    return (
      ['river', 'peak', 'range', 'lake', 'hills', 'wetland', 'strait'].includes(kind) &&
      sim.features.some((x) => x.feature === f)
    );
  });
  const seat = sim.seatOf(region);
  if (near.length > 0 && (seat < 0 || r.chance(0.35))) {
    const f = r.pick(near);
    return sim.features.find((x) => x.feature === f)!.names[0].name;
  }
  if (seat >= 0) return sim.settlementName(seat);
  const old = sim.ruined[region];
  return old.length > 0 ? sim.settlementName(old[0]) : -1;
}

// ---- Beginning ----

interface Wish {
  kind: WarKind;
  want: number;
  goal: number;
  because: Cause[];
  text: string;
  good?: string;
  over?: War['over'];
}

/** What `a` would go to war with `b` over, the strongest wish. */
function wish(sim: Sim, a: LiveRealm, b: LiveRealm, rel: Relation): Wish | null {
  const ca = sim.cultures[a.rec.culture].rec;
  const t = ca.traits;
  const wishes: Wish[] = [];
  const A = `{realm/${a.id}}`;
  const B = `{realm/${b.id}}`;
  const land = landClaims(sim, rel)
    .filter((c) => c.by === a.id && sim.owner[c.region] === b.id)
    .pop();
  if (land)
    wishes.push({
      kind: 'border',
      want: 0.55,
      goal: land.region,
      because: [{ event: land.event, how: land.how }],
      text:
        land.heirOf === undefined
          ? `${A} marched to take back ${sim.place(land.region)} from ${B}`
          : `${A} marched on ${sim.place(land.region)}: it and ${B} both called themselves the heirs of {realm/${land.heirOf}}`,
    });
  const vacant = b.blows.find((x) => x.how.includes('died out') && sim.year - x.year < 20);
  const house =
    vacant && sim.events[vacant.event].effects.find((x) => x.ref.startsWith('dynasty/'));
  const throne = house && throneClaim(sim, rel, a, Number(house.ref.slice(8)));
  if (throne && vacant)
    wishes.push({
      kind: 'succession',
      want: 1,
      goal: b.capitalRegion,
      because: [
        { event: vacant.event, how: vacant.how },
        { event: throne.event, how: throne.how },
      ],
      text: `{person/${a.ruler}} of ${A} claimed the throne of ${B}, where the old house was gone, and ${takesField(sim, a.ruler) ? 'marched' : 'sent an army'} on {settlement/${b.capital}}`,
    });
  for (const good of ['salt', 'ore', 'marble', 'amber']) {
    if (a.goods.includes(good) || !b.goods.includes(good)) continue;
    const holds = (x: LiveRealm): number =>
      x.regions.filter((i) => sim.ground.goods(i).slice(0, 2).includes(good)).length;
    const own = holds(a);
    if (own * 2 >= holds(b)) continue;
    if (inForce(sim, rel.trade) && sim.treaties[rel.trade].goods?.includes(good)) continue;
    let goal = -1;
    let near = Infinity;
    for (const i of b.regions)
      if (sim.ground.goods(i)[0] === good && a.far[i] < near) [goal, near] = [i, a.far[i]];
    if (goal < 0) goal = b.regions.find((i) => sim.ground.goods(i)[0] === good) ?? -1;
    if (goal < 0) continue;
    const hurt = sim
      .causesOf(
        a.blows.filter((x) => sim.year - x.year <= 30),
        1,
        0.2,
      )
      .map((c) => ({
        ...c,
        how: `${'how' in c ? c.how : ''}, and ${A} needed what others had`,
      }));
    wishes.push({
      kind: 'wealth',
      want: 0.38 + 0.15 * hurt.length,
      goal,
      good,
      because: [
        ...hurt,
        {
          fact: `${B} held ${good === 'marble' ? 'the quarries' : `the ${good}`} of ${sim.place(goal)}, and ${A} had ${own === 0 ? 'none' : 'too little of its own'}`,
        },
      ],
      text: `${A} went to war with ${B} for the ${good} of ${sim.place(goal)}`,
    });
    break;
  }
  wishes.push(...hallWishes(sim, a, b));
  for (const { because, what } of stolenBy(sim, a, b))
    wishes.push({
      kind: 'wealth',
      want: 0.95,
      good: what.split(' {')[0],
      goal: b.capitalRegion,
      because: [because],
      text: `${A} went to war with ${B} to bring home ${what}`,
    });
  const toll = tollsOf(sim, a, b);
  if (toll)
    wishes.push({
      kind: 'wealth',
      want: 0.5,
      goal: toll.region,
      good: 'tolls',
      because: [toll.cause],
      text: `${A} went to war with ${B} for ${toll.work} and its tolls`,
    });
  const bent = bentBy(sim, ca.id);
  if (a.rec.faith >= 0 && a.rec.faith !== b.rec.faith) {
    const f = sim.faiths[a.rec.faith].rec;
    const site = sim.owner[f.holySite] === b.id;
    const g = b.rec.faith >= 0 ? sim.faiths[b.rec.faith].rec : null;
    const child = g?.parent === f.id ? g : g && f.parent === g.id ? f : null;
    // A parting angers those who saw it and those they brought up, and nobody after them.
    const split = child !== null && sim.year - child.born <= 150;
    const [F, G] = [`the {faith/${f.id}}`, `the {faith/${b.rec.faith}}`];
    wishes.push({
      kind: 'holy',
      want: 0.45 * Math.max(0, t.zeal + 0.15) + (site ? 0.4 : 0) + (split ? 0.2 : 0),
      goal: site ? f.holySite : b.capitalRegion,
      because: site
        ? [
            {
              event: sim.lastOwnerEvent[f.holySite],
              how: `the holy place of ${F} had come under ${B}`,
            },
          ]
        : split
          ? [{ event: child.bornEvent, how: 'the two faiths had parted in anger' }]
          : [
              {
                fact:
                  g === null
                    ? `${A} held to ${F} and ${B} did not`
                    : child === g
                      ? `${A} held to ${F}, and ${B} to ${G}, which had broken from it`
                      : child === f
                        ? `${A} held to ${F}, which had broken from ${G}, and ${B} had stayed`
                        : `${A} held to ${F} and ${B} to ${G}`,
              },
              bent?.axis === 'zeal' && bent.by > 0
                ? bent.cause
                : t.zeal > 0.25
                  ? { fact: `the {culture/${ca.id}} were a fervent people` }
                  : { fact: `each called the other's prayers an insult` },
            ],
      text: `${A} raised its banners against ${B} for the {faith/${f.id}}`,
    });
  }
  for (const shard of sim.shards) {
    if (sim.owner[shard.rec.region] !== b.id) continue;
    const learned = ca.school?.shard === shard.rec.id;
    // Who shuns a shard does not go to war to hold it.
    const faith = a.rec.faith >= 0 ? sim.faiths[a.rec.faith].rec : null;
    const holds = faith?.shard === shard.rec.id && faith.stance !== 'shun';
    if (!learned && !holds) continue;
    wishes.push({
      kind: 'shard',
      want: 0.5 + (learned && holds ? 0.2 : 0),
      goal: shard.rec.region,
      because: [
        {
          event: sim.lastOwnerEvent[shard.rec.region],
          how: `${B} had come to hold {shard/${shard.rec.id}}`,
        },
        learned
          ? {
              event: sim.cultures[ca.id].schooled,
              how: `the school of the {culture/${ca.id}} lived by it`,
            }
          : {
              event: sim.faiths[a.rec.faith].rec.bornEvent,
              how: `the {faith/${a.rec.faith}} is about it`,
            },
      ],
      text: `${A} went to war with ${B} for {shard/${shard.rec.id}}`,
    });
  }
  const bold = lives(sim, a.ruler) ? sim.persons[a.ruler].martial : 0.3;
  let border = -1;
  for (const i of b.regions)
    if (
      sim.ground.ways[i].some((w) => sim.owner[w.to] === a.id) &&
      (border < 0 || sim.people[i] > sim.people[border])
    )
      border = i;
  if (border >= 0)
    wishes.push({
      kind: 'conquest',
      want:
        0.12 +
        0.3 * Math.max(0, t.martial) +
        0.3 * Math.max(0, bold - 0.45) +
        (conquering(sim, a) ? 0.8 : 0),
      goal: b.regions.length < 12 || conquering(sim, a) ? b.capitalRegion : border,
      because: [
        ...sim.causesOf(b.blows, 2, 0.12),
        ...(conquering(sim, a)
          ? [{ fact: `no captain of that age was the equal of {person/${a.ruler}} of ${A}` }]
          : boldness(sim, a, b, bold)),
      ],
      text: `{person/${a.ruler}} ${takesField(sim, a.ruler) ? 'led' : 'sent the host of'} ${A} into the lands of ${B}`,
    });
  let best: Wish | null = null;
  for (const w of wishes) if (!best || w.want > best.want) best = w;
  return best;
}

/** What the halls of `a` would have of `b`: the valley whose bread they eat, and a vein where their own has grown thin. */
function hallWishes(sim: Sim, a: LiveRealm, b: LiveRealm): Wish[] {
  if (wayOf(sim.cultures[a.rec.culture].rec.people) !== 'hall') return [];
  const out: Wish[] = [];
  const [A, B] = [`{realm/${a.id}}`, `{realm/${b.id}}`];
  let fed: { hall: number; goal: number; share: number; hunger: Cause | null } | null = null;
  let ore: { hall: number; goal: number; sign: number; gone: boolean } | null = null;
  const seams = (): number => b.regions.filter((j) => sim.land.s.regions.ore[j] > 0.25 && a.far[j] < Infinity).reduce((x, y) => (x < 0 || a.far[y] < a.far[x] ? y : x), -1);
  for (const i of a.regions) {
    if (sim.under.can.hall[i] === 0) continue;
    // A mine that ran out is remembered for as long as those who dug there live.
    const mines: readonly number[] = ore ? [] : sim.ruined[i];
    for (const id of mines) {
      const f = sim.halls.get(id)?.rec.falls.at(-1);
      if (f?.cause !== 'vein' || f.again >= 0 || sim.year - f.year > 60) continue;
      const goal = seams();
      if (goal >= 0) ore = { hall: id, goal, sign: f.event, gone: true };
    }
    const hall = sim.seatOf(i, (s) => s.site.dwelling === 'hall');
    if (hall < 0 || sim.settlements[hall].people < 400) continue;
    const theirs = sim.under.eats.get(i)?.filter((x) => sim.owner[x.region] === b.id) ?? [];
    const blow = sim.blows[i].findLast((x) => sim.events[x.event].kind === 'famine' && x.dwelling === 'hall' && sim.year - x.year < 40);
    if (theirs.length > 0 || blow) {
      const goal = theirs.length > 0 ? theirs.reduce((x, y) => (y.people > x.people ? y : x)).region : near(sim, i, b);
      const share = theirs.reduce((n, x) => n + x.people, 0) / Math.max(1, sim.people[i]);
      if (goal >= 0 && (!fed || share + (blow ? 0.5 : 0) > fed.share + (fed.hunger ? 0.5 : 0)))
        fed = { hall, goal, share, hunger: blow ? { event: blow.event, how: `{settlement/${hall}} had gone hungry when its carts stayed away` } : null };
    }
    const trouble = sim.halls.get(hall)?.trouble;
    if (trouble?.cause === 'vein' && !ore) {
      const goal = seams();
      if (goal >= 0) ore = { hall, goal, sign: trouble.events[trouble.events.length - 1], gone: false };
    }
  }
  if (fed && (fed.hunger || fed.share > 0.1))
    out.push({
      kind: 'wealth',
      over: 'valley',
      good: 'grain',
      want: 0.22 + 0.5 * Math.min(0.5, fed.share) + (fed.hunger ? 0.32 : 0),
      goal: fed.goal,
      because: [
        ...(fed.hunger ? [fed.hunger] : []),
        { fact: `${sim.place(fed.goal)} was ${B}'s, and the bread of {settlement/${fed.hall}} grew there` },
      ],
      text: `${A} went to war with ${B} for ${sim.place(fed.goal)}, the valley that fed {settlement/${fed.hall}}`,
    });
  if (ore)
    out.push({
      kind: 'wealth',
      over: 'vein',
      good: 'ore',
      want: 0.8,
      goal: ore.goal,
      because: [
        { event: ore.sign, how: `the vein under {settlement/${ore.hall}} had ${ore.gone ? 'run out' : 'grown thin'}` },
        { fact: `there was ore in ${sim.place(ore.goal)}, and ${B} had it` },
      ],
      text: `${A} went to war with ${B} for the vein of ${sim.place(ore.goal)}`,
    });
  return out;
} // prettier-ignore

/** The best farmland of `b` within carting distance of a hall, −1 for none. */
function near(sim: Sim, hall: number, b: LiveRealm): number {
  let best = -1;
  for (const w of sim.ground.ways[hall])
    if (!w.bySea && sim.owner[w.to] === b.id && sim.ground.capacity[w.to] > 300 && (best < 0 || sim.ground.capacity[w.to] > sim.ground.capacity[best]))
      best = w.to;
  return best;
} // prettier-ignore

/** Why a realm thinks it can take land that it has no claim to: what drives it, and what it sees. */
function boldness(sim: Sim, a: LiveRealm, b: LiveRealm, bold: number): Cause[] {
  const A = `{realm/${a.id}}`;
  const B = `{realm/${b.id}}`;
  const culture = sim.cultures[a.rec.culture].rec;
  const [n, m] = [a.regions.length, b.regions.length];
  const other = [...b.wars][0];
  const seen: Cause | null =
    other !== undefined
      ? { event: sim.wars[other].events[0], how: `${B} was already at war` }
      : lives(sim, b.ruler) && sim.age(b.ruler) < GROWN
        ? { event: b.since, how: `a child ruled ${B}` }
        : b.cohesion < 0.45
          ? { fact: `${B} was at odds with itself` }
          : n > m * 1.2
            ? {
                fact: `${A} held ${counted(n, 'district')} and ${B} ${counted(m, 'district').split(' ')[0]}`,
              }
            : null;
  const drive: Cause =
    bold > 0.6
      ? { fact: `{person/${a.ruler}} of ${A} was bold` }
      : culture.traits.martial > 0.2
        ? { fact: `the {culture/${culture.id}} were a warlike people` }
        : crowding(sim, a) > 0.85
          ? { fact: `the fields of ${A} fed no more mouths` }
          : { fact: `{person/${a.ruler}} of ${A} had a name to win` };
  return seen ? [drive, seen] : [drive];
}

export function beginWars(sim: Sim): void {
  const r = sim.rng('casus');
  for (const a of [...sim.living]) {
    if (a.rec.died >= 0 || a.wars.size > 0 || a.regions.length < 3) continue;
    if (!lives(sim, a.ruler) || a.cohesion < 0.4 || sim.age(a.ruler) < 16) continue;
    if (sim.year - a.lastWar < (conquering(sim, a) ? 1 : 6)) continue;
    if (a.overlord >= 0) {
      rebel(sim, a);
      continue;
    }
    const mood = 0.7 + 0.6 * sim.cultures[a.rec.culture].rec.traits.martial;
    const chance =
      WAR_TUNING.chance * sim.temper.strife * (conquering(sim, a) ? 7 : 1) * mood * TICK;
    // Most years nothing it could want would be reason enough, and nobody need ask what it wants.
    const roll = r.nextFloat();
    if (roll >= chance * MOST_WANTED) continue;
    const sa = strength(sim, a);
    let best: { b: LiveRealm; w: Wish; score: number } | null = null;
    for (const [id] of a.neighbors) {
      const b = sim.realms[id];
      if (b.rec.died >= 0 || b.overlord === a.id || b.wars.size > 1) continue;
      const rel = sim.relation(a.id, id);
      if (rel.truce > sim.year || inForce(sim, rel.alliance)) continue;
      const lord = b.overlord >= 0 ? strength(sim, sim.realms[b.overlord]) * 0.7 : 0;
      const sb = strength(sim, b) + lord;
      const odds = sa / (sa + sb + 1);
      const w = wish(sim, a, b, rel);
      if (!w) continue;
      const score = w.want * ramp(odds, 0.3, 0.62) * (0.65 - 0.75 * rel.opinion);
      if (!best || score > best.score) best = { b, w, score };
    }
    if (best && roll < chance * best.score) declare(sim, a, best.b, best.w);
  }
}
/** No wish weighs more than this, with the odds and the anger that go with it. */
const MOST_WANTED = 2;

/** A realm under homage throws it off when its lord is weak. */
function rebel(sim: Sim, v: LiveRealm): void {
  const lord = sim.realms[v.overlord];
  const r = sim.rng('casus');
  const odds = strength(sim, v) / (strength(sim, v) + strength(sim, lord) + 1);
  const chance = 0.02 * ramp(odds, 0.15, 0.5) + 0.06 * ramp(lord.cohesion, 0.5, 0.2);
  if (!r.chance(chance)) return;
  const homage = [...sim.treaties]
    .reverse()
    .find((t) => t.kind === 'homage' && t.parties[0] === v.id && t.end < 0);
  const e = sim.emit(
    'revolt',
    v.capitalRegion,
    `{realm/${v.id}} sent no more tribute to {realm/${lord.id}}`,
    {
      who: [
        ['rebel', `realm/${v.id}`],
        ['lord', `realm/${lord.id}`],
      ],
      because: [
        ...(homage ? [{ event: homage.startEvent, how: 'homage had been forced on it' }] : []),
        ...sim.causesOf(lord.blows, 2),
        lord.cohesion < 0.45
          ? { fact: `{realm/${lord.id}} was at odds with itself` }
          : {
              fact: `{realm/${v.id}} could call up ${Math.round(odds * 100)} fighters for every ${Math.round(100 - odds * 100)} of its lord's`,
            },
      ],
      effects: [{ what: 'lost', ref: `realm/${lord.id}`, text: 'a vassal' }],
      weight: 0.2,
    },
  );
  if (homage) endTreaty(sim, homage.id, e.id);
  setOverlord(sim, v, -1);
  sim.strikeRealm(
    lord,
    e.id,
    `{realm/${v.id}} had thrown off its homage to {realm/${lord.id}}`,
    0.3,
  );
  if (lord.wars.size === 0 && lives(sim, lord.ruler) && r.chance(0.65))
    declare(sim, lord, v, {
      kind: 'revolt',
      want: 1,
      goal: v.capitalRegion,
      because: [{ event: e.id, how: `{realm/${v.id}} had thrown off its homage` }],
      text: `{realm/${lord.id}} marched to bring {realm/${v.id}} back under it`,
    });
}

function nameWar(sim: Sim, id: number, w: Wish, a: LiveRealm, b: LiveRealm, event: number): number {
  const seat = sim.seatOf(w.goal);
  const place: NamePart = { name: seat >= 0 ? sim.settlementName(seat) : b.country };
  const goods: Record<string, string> = {
    salt: 'Salt',
    ore: 'Iron',
    marble: 'Quarry',
    amber: 'Amber',
    tolls: 'Toll',
    grain: 'Bread',
  };
  const pick = ((): [string, NamePart] => {
    switch (w.kind) {
      case 'wealth':
        return [
          `the ${w.over === 'vein' ? 'Vein' : (goods[w.good ?? 'ore'] ?? capital(w.good!.replace('the ', '')))} War of {0}`,
          place,
        ];
      case 'succession':
        return ['the War of the Throne of {0}', { name: b.country }];
      case 'holy':
        return ['the Holy War of {0}', place];
      case 'shard': {
        const shard = sim.shards.find((s) => s.rec.region === w.goal);
        return ['the War for {0}', shard ? { name: shard.rec.name } : place];
      }
      case 'revolt':
        return ['the Rising of {0}', { name: b.country }];
      case 'border':
        return ['the {0} War', place];
      case 'conquest':
        return ["{0}'s War", { name: sim.persons[a.ruler].rec.name }];
    }
  })();
  const text = 'name' in pick[1] ? sim.names.names[pick[1].name].text : '';
  const template = again(sim, pick[0], text);
  // Nobody counts past the Third: later wars are called by those who fought them.
  const plain = pick[0].startsWith('the ')
    ? /^the \d+(st|nd|rd|th) /.test(template)
    : !sim.claimText(`${text}'s War`);
  if (!plain) return sim.compose(`war/${id}`, 'war', a.rec.culture, { event }, template, [pick[1]]);
  const both = `${sim.names.names[a.country].text} and ${sim.names.names[b.country].text}`;
  return sim.compose(
    `war/${id}`,
    'war',
    a.rec.culture,
    { event },
    again(sim, 'the War of {0} and {1}', both),
    [{ name: a.country }, { name: b.country }],
  );
}

function declare(sim: Sim, a: LiveRealm, b: LiveRealm, w: Wish): void {
  const r = sim.rng('allies');
  const id = sim.wars.length;
  const rel = sim.relation(a.id, b.id);
  const attackers = [a.id];
  const defenders = [b.id];
  const free = (x: LiveRealm): boolean =>
    x.rec.died < 0 && x.wars.size === 0 && !attackers.includes(x.id) && !defenders.includes(x.id);
  const join = (x: LiveRealm, side: number[], p: number): boolean => {
    const comes = free(x) && r.chance(p);
    if (comes) side.push(x.id);
    return comes;
  };
  // Those who came for their oath, and those who had sworn and did not come.
  const oaths: Cause[] = [];
  const stayed: { id: number; rel: Relation }[] = [];
  const called = (x: LiveRealm, to: LiveRealm, bond: Relation, side: number[], p: number): void => {
    if (!free(x)) return;
    if (join(x, side, p))
      oaths.push({
        event: sim.treaties[bond.alliance].startEvent,
        how: `{realm/${x.id}} had sworn to stand by {realm/${to.id}}`,
      });
    else stayed.push({ id: x.id, rel: bond });
  };
  for (const v of a.vassals) join(sim.realms[v], attackers, 0.7);
  for (const v of b.vassals) join(sim.realms[v], defenders, 0.7);
  if (b.overlord >= 0 && b.overlord !== a.id) join(sim.realms[b.overlord], defenders, 0.9);
  for (const x of sim.living) {
    if (x === a || x === b) continue;
    const withB = sim.known(x.id, b.id);
    const withA = sim.known(x.id, a.id);
    if (withB && inForce(sim, withB.alliance) && !(withA && inForce(sim, withA.alliance)))
      called(x, b, withB, defenders, 0.7);
    else if (
      withA &&
      inForce(sim, withA.alliance) &&
      x.neighbors.has(b.id) &&
      x.overlord !== b.id &&
      !(withB && inForce(sim, withB.alliance))
    )
      called(x, a, withA, attackers, 0.45);
  }
  const rec: War = {
    id,
    name: 0,
    kind: w.kind,
    start: sim.year,
    end: -1,
    attackers,
    defenders,
    goal: w.goal,
    events: [],
    outcome: '',
    dead: 0,
    ...(w.over ? { over: w.over } : {}),
  };
  sim.wars.push(rec);
  const size = a.regions.length + b.regions.length;
  const helpers = [...attackers.slice(1), ...defenders.slice(1)];
  // What the war breaks off between those who fight it.
  const broken: Effect[] = [];
  const treaties: number[] = [];
  for (const x of attackers)
    for (const y of defenders) {
      const other = sim.known(x, y);
      for (const t of [other?.trade ?? -1, other?.alliance ?? -1]) {
        if (!inForce(sim, t)) continue;
        treaties.push(t);
        const { kind, parties, goods, startEvent } = sim.treaties[t];
        broken.push({ what: 'ended', ref: `treaty/${t}`, text: `the ${kind}` });
        if (!goods) continue;
        // Each party had what the other gave.
        broken.push(
          { what: 'lost', ref: `realm/${parties[0]}`, text: `the trade in ${goods[1]}` },
          { what: 'lost', ref: `realm/${parties[1]}`, text: `the trade in ${goods[0]}` },
        );
        if (w.kind === 'wealth' && x === a.id && y === b.id)
          oaths.push({
            event: startEvent,
            how: `{realm/${parties[0]}} and {realm/${parties[1]}} traded ${goods[0]} for ${goods[1]}, and ${w.good === 'tolls' ? 'the tolls ate up what it brought' : `${w.good} was not among it`}`,
          });
      }
    }
  const e = sim.emit(
    'war-begins',
    w.goal,
    w.text +
      (attackers.length > 1
        ? `; ${listed(attackers.slice(1).map((x) => `{realm/${x}}`))} marched with it`
        : '') +
      (defenders.length > 1
        ? `; ${listed(defenders.slice(1).map((x) => `{realm/${x}}`))} stood by {realm/${b.id}}`
        : '') +
      (stayed.length > 0
        ? `; ${listed(stayed.map((x) => `{realm/${x.id}}`))} had sworn to help and stayed at home`
        : ''),
    {
      who: [
        ...attackers.map((x) => ['attacker', `realm/${x}`] as const),
        ...defenders.map((x) => ['defender', `realm/${x}`] as const),
      ],
      because: [
        ...w.because,
        ...(sim.joined.size > 0
          ? broughtTogether(sim, a.id, b.id).filter((c) => 'how' in c && /neighbors/.test(c.how))
          : []),
        ...oaths,
        ...stolenBy(sim, a, b).map((x) => x.because),
      ],
      effects: [{ what: 'founded', ref: `war/${id}`, text: 'the war' }, ...broken],
      weight: 0.22 + Math.min(0.3, size / 200) + 0.03 * helpers.length,
      war: id,
    },
  );
  rec.events.push(e.id);
  rec.name = nameWar(sim, id, w, a, b, e.id);
  for (const x of attackers)
    for (const y of defenders) {
      const other = sim.relation(x, y);
      other.opinion = Math.min(other.opinion, -0.4);
    }
  for (const t of treaties) endTreaty(sim, t, e.id);
  for (const x of stayed) {
    x.rel.opinion -= 0.35;
    x.rel.grudge = { event: e.id, how: `{realm/${x.id}} had stayed at home when it was called` };
  }
  rel.opinion = Math.min(rel.opinion, -0.6);
  for (const x of [...attackers, ...defenders]) sim.realms[x].wars.add(id);
  const side = (realms: number[]): Side => ({
    realms: [...realms],
    spent: 0,
    lost: new Map(),
    generals: new Map(),
  });
  warsOf(sim).push({
    rec,
    begin: e.id,
    sides: [side(attackers), side(defenders)],
    turn: 0,
    toGoal: sim.ground.reach([w.goal], 900),
    surveyed: sim.ground.revision,
    held: 0,
    hall: null,
    wins: new Map(),
    burned: 0,
    over: false,
  });
}

export function listed(words: string[]): string {
  if (words.length < 2) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

// ---- Campaigns ----

/** One year of every war. */
export function campaign(sim: Sim): void {
  const list = warsOf(sim);
  for (const w of [...list]) if (!w.over && sim.year > w.rec.start) march(sim, w);
  liveWars.set(
    sim,
    list.filter((w) => !w.over),
  );
}

const standing = (sim: Sim, side: Side): LiveRealm[] =>
  side.realms.map((x) => sim.realms[x]).filter((x) => x.rec.died < 0 && x.regions.length > 0);

function march(sim: Sim, w: LiveWar): void {
  const r = sim.rng('campaigns');
  const us = w.sides[w.turn];
  const them = w.sides[1 - w.turn];
  const ours = standing(sim, us);
  const theirs = standing(sim, them);
  const last = w.rec.events[w.rec.events.length - 1];
  if (ours.length === 0 || theirs.length === 0) {
    finish(sim, w, { event: last, how: 'one side had no land left' });
    return;
  }
  const isOurs = new Set(ours.map((x) => x.id));
  if (w.surveyed !== sim.ground.revision) {
    w.toGoal = sim.ground.reach([w.rec.goal], 900);
    w.surveyed = sim.ground.revision;
  }
  if (w.hall) {
    layBefore(sim, w, w.hall);
    return;
  }
  const kept = ours.length > 0 ? stillShut(sim, ours, theirs) : null;
  if (kept && sim.rng('hall sieges').chance(0.25)) {
    encamp(sim, w, us, them, kept.lead, kept.foe, kept.seat, kept.region, true, last);
    return;
  }
  // The front: their regions beside ours, the likeliest way to the goal first.
  let at = -1;
  let from = -1;
  let score = 0;
  for (const enemy of theirs)
    for (const i of enemy.regions)
      for (const x of sim.ground.ways[i]) {
        if (!isOurs.has(sim.owner[x.to]) || (x.bySea && x.cost >= STRAIT)) continue;
        const goal = w.toGoal[i] === Infinity ? 900 : w.toGoal[i];
        const lost = us.lost.has(i) ? 2 : 1;
        const v =
          ((lost * (1 + Math.sqrt(sim.people[i]) / 40)) /
            (1 + goal / 60) /
            (1 + sim.land.ruggedness(i)) /
            (x.bySea ? 2 : 1) /
            (sim.works.length > 0 && wallBefore(sim, i, x.to) ? 1.6 : 1)) *
          (0.6 + 0.8 * r.nextFloat());
        if (v > score) [at, from, score] = [i, x.to, v];
      }
  if (at < 0) {
    finish(sim, w, {
      event: last,
      how:
        last === w.begin
          ? 'the armies never found a way to each other'
          : 'the two sides no longer met at any border',
    });
    return;
  }
  const lead = sim.realms[sim.owner[from]];
  const foe = sim.realms[sim.owner[at]];
  const barred = wallBefore(sim, at, from);
  const came = cameBy(sim, from, at, lead.id);
  const levy = (side: Side, list: LiveRealm[], first: LiveRealm): number =>
    list.reduce((s, x) => s + strength(sim, x) * (x === first ? 1 : 0.6), 0) *
    (1 - 0.6 * clamp01(side.spent));
  const ca = commander(sim, w, us, lead);
  const cb = commander(sim, w, them, foe);
  const supply = (x: LiveRealm): number => 1 - 0.4 * clamp01((x.far[from] ?? 300) / 500);
  const sa = levy(us, ours, lead) * (0.65 + 0.7 * sim.persons[ca].martial) * supply(lead);
  const seat = sim.seatOf(at);
  // What lies beneath these fields and is another's, or our own, is no matter of this foe's.
  const beneath =
    seat >= 0 && sim.settlements[seat].site.dwelling !== 'above' ? sim.below[at] : null;
  const theirsToo = !beneath || beneath.owner === foe.id || beneath.over !== foe.id;
  const town = theirsToo && seat >= 0 && sim.settlements[seat].people >= 1200;
  const hall = theirsToo && seat >= 0 && besieged(sim, seat);
  // Most armies leave a gate alone and take the fields.
  // One army at a time lies before a gate.
  const siege = (town || hall) && r.chance(hall ? 0.4 : 0.65) && !(hall && camped(sim, seat));
  if (siege && hall) {
    encamp(sim, w, us, them, lead, foe, seat, at, false, last);
    return;
  }
  const sb =
    levy(them, theirs, foe) *
    (0.65 + 0.7 * sim.persons[cb].martial) *
    (1 + 0.5 * sim.land.ruggedness(at)) *
    (siege ? 1.3 : 1) *
    (barred ? 1.5 : 1);
  const p = pow(sa, 1.7) / (pow(sa, 1.7) + pow(sb, 1.7) + 1e-9);
  if (!siege && p > 0.82 && r.chance(0.6)) {
    walkIn(sim, w, us, them, lead, foe, at, came);
    return;
  }
  const won = r.chance(p);
  const engaged = Math.min(sa, sb * 1.6) * 0.55 + Math.min(sb, sa * 1.6) * 0.55;
  const dead = engaged * r.range(0.06, 0.2);
  w.rec.dead += Math.round(dead);
  const kind = siege ? 'siege' : 'battle';
  const [victor, loser] = won ? [ca, cb] : [cb, ca];
  const slain = r.chance(0.12);
  const place = siege ? sim.settlementName(seat) : battleground(sim, at);
  const id = sim.events.length;
  let name: number | undefined;
  const template = siege ? 'the Siege of {0}' : 'the Battle of {0}';
  // Nobody counts past the Third.
  if (place >= 0 && used(sim, template, sim.names.names[place].text) < ORDINALS.length) {
    name = sim.compose(
      `event/${id}`,
      'battle',
      lead.rec.culture,
      { event: id },
      again(sim, template, sim.names.names[place].text),
      [{ name: place }],
    );
  }
  const A = `{realm/${lead.id}}`;
  const B = `{realm/${foe.id}}`;
  const said = name === undefined ? `In ${sim.place(at)}` : `At {event/${id}}`;
  const tail = slain ? `, and {person/${loser}} was slain there` : '';
  const camp = `the camp of ${A} broke up`;
  const text = siege
    ? won
      ? `{person/${ca}} of ${A} took {settlement/${seat}} from ${B} after ${r.pick(['a month', 'three months', 'a winter', 'half a year'])}${slain ? `, and {person/${cb}}, who had held it, was slain` : ''}`
      : `{person/${cb}} held {settlement/${seat}} for ${B}${slain ? `; {person/${ca}} was slain ${BEFORE[sim.settlements[seat].site.dwelling]}, and ${camp}` : `, and ${camp}`}`
    : won
      ? `${said}, ${fought(sim, `{person/${ca}} of ${A}`, `{person/${cb}} of ${B}`, slain ? WON.slice(0, 1) : WON)}${tail}`
      : `${said}, ${fought(sim, `{person/${cb}} of ${B}`, `{person/${ca}} of ${A}`, slain ? HELD_OFF.slice(0, 1) : HELD_OFF)}${tail}`;
  const e = sim.emit(kind, at, text, {
    who: [
      ['attacker', `realm/${lead.id}`],
      ['defender', `realm/${foe.id}`],
      ['victor', `person/${victor}`],
      [slain ? 'slain' : 'beaten', `person/${loser}`],
    ],
    because: [
      { event: w.begin, how: 'the war had brought them there' },
      ...(last !== w.begin ? [{ event: last, how: opened(sim, us, last, lead) }] : []),
      ...came,
      ...(barred ? [heldBehind(barred, foe.id)] : []),
    ],
    effects: [
      ...(slain ? [{ what: 'died' as const, ref: `person/${loser}` as const }] : []),
      { what: 'lost', ref: `war/${w.rec.id}`, amount: Math.round(dead), text: 'fallen' },
    ],
    weight: 0.1 + Math.min(0.35, sim.toll(dead) / 6000) + (slain ? 0.06 : 0),
    war: w.rec.id,
    ...(siege ? { settlement: seat } : {}),
    ...(name === undefined ? {} : { name }),
  });
  w.rec.events.push(e.id);
  sim.fields.set(e.id, { place, from, culture: lead.rec.culture });
  sim.people[at] = Math.max(10, sim.people[at] - dead * 0.3);
  sim.people[lead.capitalRegion] = Math.max(10, sim.people[lead.capitalRegion] - dead * 0.2);
  const waste = sim.waste[at];
  sim.waste[at] = Math.min(1, waste + 0.25);
  sim.strike(at, e.id, siege ? 'it had been besieged' : 'armies had fought over it', 0.4);
  us.spent += (won ? 0.09 : 0.2) + 0.3 * (dead / (sa + 1));
  them.spent += (won ? 0.2 : 0.09) + 0.3 * (dead / (sb + 1));
  if (slain) {
    die(sim, loser, e.id, siege ? 'slain in a siege' : 'slain in battle');
  }
  const wins = (w.wins.get(victor) ?? 0) + 1;
  w.wins.set(victor, wins);
  if (wins === 3) earn(sim, victor, 'the Victorious', e.id);
  if (won) {
    if (barred) breach(sim, barred, lead, e);
    if (siege) sack(sim, w, lead, foe, seat, e);
    harry(
      sim,
      w,
      lead,
      foe,
      at,
      e,
      siege
        ? 'the army had lain in the country round it all that time'
        : 'the battle had been won, and the road was open',
      waste,
    );
    take(sim, w, us, them, lead, foe, at, e);
    w.turn = r.chance(0.75) ? w.turn : w.turn === 0 ? 1 : 0;
  } else w.turn = w.turn === 0 ? 1 : 0;
  if (slain)
    for (const x of [lead, foe])
      if (x.rec.died < 0 && x.ruler === loser) {
        x.cohesion -= 0.08;
        sim.strikeRealm(x, e.id, `{person/${loser}} of {realm/${x.id}} had fallen in battle`, 0.5);
        succeed(sim, x, e);
      }
  if (!w.over) judge(sim, w);
}

// ---- Before the gate of a hall ----

/** Whether a settlement is a hall that an army cannot simply walk into. */
const besieged = (sim: Sim, id: number): boolean => {
  const { site, rec, people } = sim.settlements[id];
  return site.dwelling === 'hall' && rec.levels >= 3 && people >= 400;
};

const camped = (sim: Sim, id: number): boolean => {
  const x = sim.halls.get(id)?.rec.sieges.at(-1);
  return x !== undefined && x.to < 0;
};

/** A hall of theirs beneath fields that are ours already. */
function stillShut(
  sim: Sim,
  ours: LiveRealm[],
  theirs: LiveRealm[],
): { lead: LiveRealm; foe: LiveRealm; seat: number; region: number } | null {
  for (const lead of ours)
    for (const region of lead.regions) {
      const s = sim.below[region];
      const foe = s && theirs.find((x) => x.id === s.owner);
      // Until its people have been counted under the new lord, a hall that did not hold out is still written as the old one's.
      if (!foe || s.over !== lead.id) continue;
      const seat = sim.seatOf(region, (x) => x.site.dwelling === 'hall');
      if (seat >= 0 && besieged(sim, seat) && !camped(sim, seat))
        return { lead, foe, seat, region };
    }
  return null;
}

/** An army lies down before the gate of a hall. */
function encamp(
  sim: Sim,
  w: LiveWar,
  us: Side,
  them: Side,
  lead: LiveRealm,
  foe: LiveRealm,
  seat: number,
  region: number,
  beneath: boolean,
  last: number,
): void {
  const [ca, cb] = [commander(sim, w, us, lead), commander(sim, w, them, foe)];
  const { levels } = sim.settlements[seat].rec;
  const roads = roadsOf(sim, seat).filter((x) => x.regions.some((i) => i !== region && sim.owner[i] === foe.id)); // prettier-ignore
  const at = `{settlement/${seat}}`;
  const h = hallOf(sim, seat);
  const before = h.rec.sieges.length;
  const mouth = h.rec.gates.find((g) => g.kind === 'second mouth');
  // An army came in by it the last time: those within wall it up before this one finds it.
  const found = mouth?.states.at(-1)!.state === 'open';
  const turn = (ways: readonly string[]): string => ways[(seat + before) % ways.length];
  const e = sim.emit(
    'hall-besieged',
    region,
    turn([
      `{person/${ca}} of {realm/${lead.id}} lay down with an army before the gate of ${at}, and {person/${cb}} of {realm/${foe.id}} had it shut`,
      `{person/${ca}} of {realm/${lead.id}} came up to ${at}, found the gate shut and {person/${cb}} of {realm/${foe.id}} behind it, and began to dig ditches across the road`,
      `The army of {realm/${lead.id}} under {person/${ca}} built huts before the gate of ${at}, for {person/${cb}} of {realm/${foe.id}} was not coming out`,
      `{person/${cb}} of {realm/${foe.id}} drew back into ${at} with the herds and the hay, and {person/${ca}} of {realm/${lead.id}} set a watch on every path`,
      `{person/${ca}} of {realm/${lead.id}} had the road to ${at} cut and waited; {person/${cb}} of {realm/${foe.id}} hung out a side of bacon over the gate`,
    ]),
    {
      who: [
        ['attacker', `realm/${lead.id}`],
        ['defender', `realm/${foe.id}`],
        ['commander', `person/${ca}`],
        ['commander', `person/${cb}`],
        ['place', `settlement/${seat}`],
      ],
      because: [
        last === w.begin || beneath
          ? { event: w.begin, how: 'the war had brought them there' }
          : { event: last, how: opened(sim, us, last, lead) },
        beneath
          ? { fact: `{realm/${lead.id}} had the fields, and {realm/${foe.id}} still had the halls under them` } // prettier-ignore
          : roads.length > 0
            ? { fact: 'nobody outside knew of the deep road, by which grain still came in' }
            : {
                fact: turn([
                  `the gate of ${at} is ${counted(3, 'door')}, one behind the other, and rock on every other side`,
                  `there were ${counted(levels, 'level')} behind that gate, and ${mouth && !found ? 'the second mouth had been walled up' : roadsOf(sim, seat).length > 0 ? 'a deep road under the last of them' : found ? 'no second way in any more' : 'one way in that anybody knew'}`,
                  'no ladder is long enough for a mountain',
                  'the road up to the gate was wide enough for one cart',
                  ...(before > 0
                    ? ['the last army that ran at that gate had been counted from above']
                    : ['whoever ran at that gate could be counted from above']),
                ]),
              },
        ...(found
          ? [
              {
                event: mouth!.states.at(-1)!.event,
                how: 'an army had come in by the second mouth, and this time it was walled up',
              },
            ]
          : []),
      ],
      effects: [{ what: 'changed', ref: `settlement/${seat}`, text: 'was shut in' }],
      weight: 0.14 + 0.005 * levels,
      settlement: seat,
      war: w.rec.id,
    },
  );
  w.rec.events.push(e.id);
  sim.settlements[seat].rec.events.push(e.id);
  const rec: HallSiege = {
    war: w.rec.id,
    attacker: lead.id,
    defender: foe.id,
    from: sim.year,
    event: e.id,
    to: -1,
    end: -1,
    outcome: '',
  };
  h.rec.sieges.push(rec);
  // Whatever an earlier army broke had been hung again by then.
  setGate(sim, h, 'open', e.id);
  if (found) setGate(sim, h, 'sealed', e.id, { kind: 'second mouth', by: `settlement/${seat}` });
  w.hall = {
    seat,
    region,
    lead: lead.id,
    foe: foe.id,
    event: e.id,
    beneath,
    grain: 0.8 + 0.22 * levels + (roads.length > 0 ? 2.5 : 0),
    rec,
  };
}

/** The siege is over because the war is, or because one side is no longer there. */
function lift(sim: Sim, w: LiveWar, h: HallCamp, event: number): void {
  [h.rec.to, h.rec.end, h.rec.outcome] = [sim.events[event].year, event, 'lifted'];
  sim.settlements[h.seat].rec.events.push(event);
  w.hall = null;
}

/** A year before the gate: it is broken, or bread runs out behind it, or a way round it is found, or the camp breaks up. */
function layBefore(sim: Sim, w: LiveWar, h: HallCamp): void {
  const us = w.sides[w.turn];
  const them = w.sides[1 - w.turn];
  const [lead, foe] = [sim.realms[h.lead], sim.realms[h.foe]];
  const { seat, region } = h;
  const s = sim.settlements[seat];
  const holder = h.beneath ? sim.below[region]?.owner : sim.owner[region];
  const last = w.rec.events[w.rec.events.length - 1];
  if (lead.rec.died >= 0 || foe.rec.died >= 0 || holder !== foe.id || s.state === 'ruined') {
    // What took the hall, or whoever lay before it or held it, out of this war.
    const gone = [
      foe.rec.died >= 0 ? foe.rec.endEvent : -1,
      lead.rec.died >= 0 ? lead.rec.endEvent : -1,
      s.state === 'ruined' ? s.rec.states[s.rec.states.length - 1].event : -1,
      h.beneath ? sim.belowLog.owner.lastOf(region) : sim.lastOwnerEvent[region],
    ].filter((e) => e > h.event);
    lift(sim, w, h, gone.length > 0 ? Math.min(...gone) : last);
    return;
  }
  const r = sim.rng('hall sieges');
  const years = sim.year - h.rec.from;
  const [ca, cb] = [commander(sim, w, us, lead), commander(sim, w, them, foe)];
  const sa = strength(sim, lead) * (1 - 0.6 * clamp01(us.spent)) * (0.65 + 0.7 * sim.persons[ca].martial); // prettier-ignore
  const sb = strength(sim, foe) * (1 - 0.6 * clamp01(them.spent)) * (0.65 + 0.7 * sim.persons[cb].martial); // prettier-ignore
  const odds = sa / (sa + sb + 1);
  sim.under.bread[region] *= 0.35;
  const caves = sim.land.cavesIn[region].filter((c) => sim.land.caves[c].length > 300);
  // A mouth that an army came in by once is watched and walled ever after.
  const known = hallOf(sim, seat).rec.sieges.findLast((x) => x.outcome === 'second mouth');
  const ends = [
    ['gate', 0.05 + 0.24 * ramp(odds, 0.45, 0.9)],
    ['hunger', years > h.grain ? 0.4 : 0],
    ['second mouth', known ? 0.03 : caves.length > 0 ? 0.13 : 0.02],
    ['lifted', 0.1 + 0.05 * years + 0.35 * ramp(odds, 0.5, 0.15)],
  ] as const;
  const roll = r.nextFloat();
  let sum = 0;
  const end = ends.find(([, p]) => roll < (sum += p))?.[0];
  us.spent += 0.05;
  them.spent += 0.03;
  sim.waste[region] = Math.min(1, sim.waste[region] + 0.12);
  if (!end) {
    judge(sim, w);
    return;
  }
  const won = end !== 'lifted';
  const at = `{settlement/${seat}}`;
  const [A, B] = [`{realm/${lead.id}}`, `{realm/${foe.id}}`];
  const slain = r.chance(0.1);
  const [victor, loser] = won ? [ca, cb] : [cb, ca];
  const time = counted(years, 'year');
  const cave = caves.length > 0 ? caves[0] : undefined;
  const nth = ordinal(Math.max(1, years));
  const count = hallOf(sim, seat).rec.sieges.length;
  const turn = (ways: readonly string[]): string => ways[(seat + count) % ways.length];
  const home = `{person/${cb}} of ${B} had not opened the gate once`;
  const text = {
    gate: turn([
      `After ${time} {person/${ca}} of ${A} burned through the third door of ${at} and took it from {person/${cb}} of ${B}`,
      `{person/${ca}} of ${A} broke the gate of ${at} with a ram as long as four oxen, in the ${nth} year, and ${B} under {person/${cb}} lost it`,
      `Miners in the pay of ${A} brought down the arch over the gate of ${at}, and {person/${ca}} took it from {person/${cb}} of ${B} after ${time}`,
      `{person/${ca}} of ${A} lost the first door of ${at} twice and won all of them on the third day; {person/${cb}} of ${B} had held them for ${time}`,
    ]),
    hunger: turn([
      `The last bread in ${at} was eaten in the ${nth} year, and {person/${cb}} of ${B} opened the gate to {person/${ca}} of ${A}`,
      `${at} was starved out after ${time}; {person/${cb}} of ${B} gave the keys to {person/${ca}} of ${A}`,
      `In the ${nth} year they ate the ponies in ${at}, and then the harness, and then {person/${cb}} of ${B} sent for {person/${ca}} of ${A}`,
      `{person/${cb}} of ${B} came out of ${at} after ${time} with an empty flour sack on a pole, and {person/${ca}} of ${A} went in`,
    ]),
    'second mouth': known
      ? turn([
          `The wall that had closed the second mouth of ${at} was a poor one: {person/${ca}} of ${A} had it down in a night, and {person/${cb}} of ${B} was taken from behind`,
          `Someone in ${at} left the second mouth unbarred for {person/${ca}} of ${A}, and {person/${cb}} of ${B} was taken from behind`,
        ])
      : cave === undefined
        ? turn([
            `A herder showed {person/${ca}} of ${A} a second mouth of ${at}, an old air shaft under a thorn bush, and those who watched the gate for {person/${cb}} of ${B} were taken from behind`,
            `Smoke rose from a hillside where nobody lived, and {person/${ca}} of ${A} had it dug up: an air shaft of ${at}, by which {person/${cb}} of ${B} was taken from behind`,
          ])
        : turn([
            `A goatherd showed {person/${ca}} of ${A} a second mouth of ${at}, through a cave on the far side of the mountain, and those who watched the gate for {person/${cb}} of ${B} were taken from behind`,
            `Bats came out of ${at} by another way than its people did, and {person/${ca}} of ${A} followed them back through a cave and took it from {person/${cb}} of ${B}`,
          ]),
    lifted: slain
      ? `{person/${ca}} of ${A} was killed before the gate of ${at} after ${time}, and the army went home; ${home}`
      : turn([
          `{person/${ca}} of ${A} gave up before the gate of ${at} after ${time}, and {person/${cb}} held it still for ${B}`,
          `Sickness came into the camp before ${at} in the ${nth} year, and {person/${ca}} of ${A} went home; ${home}`,
          `The harvest called, and the army of {person/${ca}} of ${A} went home from ${at} by twos and threes, in the ${nth} year; ${home}`,
          `{person/${cb}} of ${B} had fresh bread thrown down to the camp before ${at}, and {person/${ca}} of ${A}, who had been there for ${time}, broke it up`,
          `Snow closed the road behind the camp before ${at}, and {person/${ca}} of ${A} took the army out over the pass while it could still walk; ${home}`,
        ]),
  }[end];
  const dead = (Math.min(sa, sb * 1.6) + Math.min(sb, sa * 1.6)) * r.range(0.02, 0.07);
  const id = sim.events.length;
  const place = sim.settlementName(seat);
  const template = 'the Siege of {0}';
  const name =
    used(sim, template, sim.names.names[place].text) < ORDINALS.length
      ? sim.compose(`event/${id}`, 'battle', lead.rec.culture, { event: id }, again(sim, template, sim.names.names[place].text), [{ name: place }]) // prettier-ignore
      : undefined;
  const e = sim.emit('siege', region, text + (slain && won ? `, and {person/${loser}} was slain there` : ''), {
    who: [
      ['attacker', `realm/${lead.id}`],
      ['defender', `realm/${foe.id}`],
      ['victor', `person/${victor}`],
      [slain ? 'slain' : 'beaten', `person/${loser}`],
    ],
    because: [
      { event: h.event, how: `${A} had lain before the gate for ${time}` },
      end === 'hunger'
        ? {
            // One to go with each of the sentences above, in their order.
            fact: turn([
              `the stores behind the gate had been filled for ${counted(Math.max(1, Math.floor(h.grain)), 'year')}`,
              'a mountain does not feed all who live in it',
              'the mill inside had stood still since the winter',
              'nothing had come up the road since the first day',
            ]),
          }
        : end === 'second mouth'
          ? known
            ? { event: known.end, how: 'an army had come in by it before, and everybody knew where it was' }
            : { fact: turn(['nobody had watched it, for nobody inside thought that it was known', 'those who had dug it were long dead, and had told nobody']) }
          : end === 'gate'
            ? { fact: turn(['oak burns, however thick it is', 'whoever has the valley has its timber, and a ram is timber', 'there are miners who dig for whoever pays', `${A} could send new people every spring, and ${B} could not`]) }
            : {
                fact: slain
                  ? 'the ground before that gate can be seen from every window over it'
                  : turn(['nobody can stand in a ditch for ever', 'the whole camp drank from one brook', 'those who stood in the ditches had fields of their own at home', 'there were stores behind the gate, and none before it', 'winter comes early where the camp stood']),
              },
    ],
    effects: [
      ...(slain ? [{ what: 'died' as const, ref: `person/${loser}` as const }] : []),
      { what: 'lost', ref: `war/${w.rec.id}`, amount: Math.round(dead), text: 'fallen' },
    ],
    weight: 0.2 + Math.min(0.3, sim.toll(dead) / 6000) + (slain ? 0.06 : 0),
    war: w.rec.id,
    settlement: seat,
    ...(name === undefined ? {} : { name }),
  }); // prettier-ignore
  w.rec.events.push(e.id);
  w.rec.dead += Math.round(dead);
  s.rec.events.push(e.id);
  sim.fields.set(e.id, { place, from: lead.capitalRegion, culture: lead.rec.culture });
  [h.rec.to, h.rec.end, h.rec.outcome] = [sim.year, e.id, end];
  w.hall = null;
  const hall = hallOf(sim, seat);
  if (end === 'gate') setGate(sim, hall, 'broken', e.id, { by: `realm/${lead.id}` });
  if (end === 'second mouth')
    setGate(sim, hall, 'open', e.id, { kind: 'second mouth', by: `realm/${lead.id}`, ...(cave === undefined ? {} : { cave }) }); // prettier-ignore
  sim.people[region] = Math.max(10, sim.people[region] - dead * 0.3);
  sim.people[lead.capitalRegion] = Math.max(10, sim.people[lead.capitalRegion] - dead * 0.2);
  sim.strike(region, e.id, end === 'hunger' ? 'it had been starved out' : 'it had been besieged', 0.4); // prettier-ignore
  us.spent += won ? 0.08 : 0.2;
  them.spent += won ? 0.2 : 0.08;
  if (slain) die(sim, loser, e.id, 'slain in a siege');
  const wins = (w.wins.get(victor) ?? 0) + 1;
  w.wins.set(victor, wins);
  if (wins === 3) earn(sim, victor, 'the Victorious', e.id);
  if (won) {
    const before = sim.events.length;
    sack(sim, w, lead, foe, seat, e);
    const plunder = sim.events.length > before ? before : -1;
    if (h.beneath) {
      hallTaken(sim, region, lead.id, e.id);
      e.effects.push({ what: 'gained', ref: `realm/${lead.id}`, text: 'the halls beneath its fields' });
      sim.strikeRealm(foe, e.id, `{realm/${foe.id}} had lost ${at} to {realm/${lead.id}}`, 0.3);
    } else take(sim, w, us, them, lead, foe, region, e);
    if (plunder >= 0) burnOut(sim, seat, plunder, lead.id, w.rec.id);
  } else w.turn = w.turn === 0 ? 1 : 0;
  if (slain)
    for (const x of [lead, foe])
      if (x.rec.died < 0 && x.ruler === loser) {
        x.cohesion -= 0.08;
        sim.strikeRealm(x, e.id, `{person/${loser}} of {realm/${x.id}} had fallen in battle`, 0.5);
        succeed(sim, x, e);
      }
  if (!w.over) judge(sim, w);
} // prettier-ignore

/** What the last campaign has to do with this one, in which `lead` marches for `us`. */
function opened(sim: Sim, us: Side, last: number, lead: LiveRealm): string {
  const e = sim.events[last];
  const by = e.who.find((x) => x.role === 'attacker');
  if (!by || e.kind === 'realm-falls') return 'the war went on';
  const took =
    e.kind === 'settlement-sacked' ||
    e.effects.some((x) => x.what === 'gained' && x.text === 'districts');
  if (us.realms.includes(Number(by.ref.slice(6))))
    return took
      ? 'the last campaign had opened the way'
      : 'they had been thrown back and came again';
  return took
    ? `{${by.ref}} had taken land, and {realm/${lead.id}} meant to have it back`
    : `{${by.ref}} had been thrown back, and {realm/${lead.id}} went after it`;
}

/** A district falls without a fight. */
function walkIn(
  sim: Sim,
  w: LiveWar,
  us: Side,
  them: Side,
  lead: LiveRealm,
  foe: LiveRealm,
  at: number,
  came: readonly Cause[],
): void {
  const last = w.rec.events[w.rec.events.length - 1];
  const e = sim.emit(
    'conquest',
    at,
    `{realm/${lead.id}} marched into ${sim.place(at)}, and nobody stood in the way`,
    {
      who: [
        ['attacker', `realm/${lead.id}`],
        ['defender', `realm/${foe.id}`],
      ],
      because: [
        { event: last, how: last === w.begin ? 'the war had begun' : opened(sim, us, last, lead) },
        ...came,
        { fact: `{realm/${foe.id}} had too few left to send` },
      ],
      effects: [],
      weight: 0.1,
      war: w.rec.id,
    },
  );
  w.rec.events.push(e.id);
  us.spent += 0.05;
  them.spent += 0.1;
  harry(sim, w, lead, foe, at, e, 'nobody had stood in the way', sim.waste[at]);
  take(sim, w, us, them, lead, foe, at, e);
  if (!w.over) judge(sim, w);
}

/** Whether a ruler goes to war in person, rather than send somebody. */
const takesField = (sim: Sim, ruler: number): boolean =>
  lives(sim, ruler) &&
  sim.age(ruler) >= 17 &&
  sim.age(ruler) <= 60 &&
  sim.persons[ruler].martial > 0.5;

/** The ruler where fit to lead, or a commander who stays with the war. */
function commander(sim: Sim, w: LiveWar, side: Side, live: LiveRealm): number {
  if (takesField(sim, live.ruler)) return live.ruler;
  const known = side.generals.get(live.id);
  if (known !== undefined && lives(sim, known)) return known;
  const r = sim.rng('generals');
  const made = makePerson(sim, {
    culture: live.rec.culture,
    age: 28 + r.int(22),
    martial: 0.35 + 0.4 * r.nextFloat(),
  }).rec;
  made.roles.push({ role: 'commander', ref: `war/${w.rec.id}`, from: sim.year, to: -1 });
  side.generals.set(live.id, made.id);
  return made.id;
}

/** What a siege stands before, and what a sack leaves, by how the people of a place live. */
const BEFORE: Readonly<Record<Dwelling, string>> = {
  above: 'before the walls',
  hall: 'before the gate',
  bank: 'on the hill over it',
};
const PLUNDERED: Readonly<Record<Dwelling, string>> = {
  above: 'was plundered and its walls thrown down',
  hall: 'was plundered, its gate broken and its halls black with smoke',
  bank: 'was plundered and its doors broken in',
};

/** Takes a share of a hall's people out of it and out of its district; returns how many. */
function takeFrom(sim: Sim, s: LiveSettlement, share: number): number {
  const { region } = s.rec;
  const all = sim.people[region];
  const within = all * sim.shareOf(region, 'hall');
  const lost = Math.min(s.people, within) * share;
  sim.people[region] -= lost;
  s.people -= lost;
  if (lodges(sim, region))
    sim.minorityShare[region] = clamp01((sim.wayIn(region) === 'hall' ? all - within : within - lost) / (all - lost)); // prettier-ignore
  return lost;
}

/** How a battle went, for `{a}`, who had the better of `{b}`: for one who had come, and one who had waited. */
const WON: readonly string[] = [
  '{a} beat {b}', '{a} beat {b}', '{a} broke the line of {b} [before noon|in the rain|at the third try]', '{a} came out of the fog behind {b} and won the day',
  '{a} caught {b} [at breakfast|crossing a stream|with the sun in the eyes] and won', '{a} drove {b} from the field [by evening|and slept in the tents]', '{a} feigned a flight and beat {b}, who had followed',
]; // prettier-ignore
const HELD_OFF: readonly string[] = [
  '{a} threw back {b}', '{a} threw back {b}', '{a} held the ridge all day, and {b} went home [in the dark|with fewer]', '{a} let {b} come up the hill three times, and down it three times',
  '{a} dug in behind stakes and stopped {b}', '{a} had the better ground and kept it against {b}', '{a} opened the sluices on {b} and stood dry to watch',
]; // prettier-ignore
const fought = (sim: Sim, a: string, b: string, how: readonly string[]): string =>
  phrase(sim, how[0], how).replace('{a}', a).replace('{b}', b);

/** How an army on the march leaves a small place, by how its people live. */
const HARRIED: Readonly<Record<Exclude<Dwelling, 'hall'>, readonly string[]>> = {
  above: [
    'The army of {foe} burned {at} on its way through',
    '{foe} had the [mill|granary|great barn] of {at} fired, and the wind did the rest',
    'Riders of {foe} came to {at} [at first light|on a feast day|in the middle of the hay], and by evening there was no {at}',
    '{at} shut its gate on the army of {foe}, which had no time for a siege and shot fire over the wall',
    'Soldiers of {foe} wintered at {at}, ate the seed corn and burned the houses when they left',
    '{at} was burned so that {own} should find no roof there; the soldiers of {foe} let the people take [what they could carry|their animals|nothing]',
    'The people of {at} [hid in the reeds|stood in the woods|went up the hill] and counted their roofs as {foe} burned them',
    '{foe} wanted oxen of {at}; it had none left to give, and was burned for a liar',
  ],
  bank: ['The army of {foe} set straw alight in the doors of {at}, and those who came out did not go back', 'Soldiers of {foe} dug {at} open for its silver, found turnips, and broke the roof in', 'The horses of {foe} went through the roofs of {at}, and what they left standing was burned'],
}; // prettier-ignore
const WHY_BURNED: readonly string[] = [
  'an army eats a village a day', '{own} was to have nothing to come back to', 'the riders had not been paid', 'somebody there had shot at a messenger',
  'its people had fed the other side', 'smoke is the cheapest way to say that an army is near', 'the captain had been told to hurry, and took hostages nowhere',
]; // prettier-ignore

/**
 * An army that has come through burns a village or a small town of the district, though never the last
 * of its kind there. Most are never built again: they are the black ruins of the countryside (WP-3.13).
 * `before` is how waste the district lay when the army came.
 */
function harry(sim: Sim, w: LiveWar, lead: LiveRealm, foe: LiveRealm, at: number, e: HistoryEvent, how: string, before: number): void {
  const r = sim.rng('harrying');
  const [waste, whole] = WAR_TUNING.burns;
  const warned = 1 + WAR_TUNING.warned * w.burned;
  if (!r.chance(lerp(whole, waste, ramp(before, 0.1, 0.45)) / warned)) return;
  const seat = sim.seatOf(at);
  const can = sim.standing[at].filter((id) => {
    const { site, people } = sim.settlements[id];
    if (id === seat || id === foe.capital || people < 20 || site.dwelling === 'hall') return false;
    return sim.standing[at].filter((x) => sim.settlements[x].site.dwelling === site.dwelling).length > 1;
  });
  if (can.length === 0) return;
  w.burned++;
  // The larger places have more to eat in them.
  const id = can[draw(r, can.map((x) => Math.sqrt(sim.settlements[x].people)))];
  const s = sim.settlements[id];
  const { dwelling } = s.site;
  const lost = Math.min(s.people, sim.people[at] * 0.5) * r.range(0.3, 0.8);
  const words: Record<string, string> = { foe: `{realm/${lead.id}}`, own: `{realm/${foe.id}}`, at: `{settlement/${id}}` };
  const put = (line: string): string => line.replace(/\{([a-z]+)\}/g, (_, key: string) => words[key]);
  const said = put(phrase(sim, `harried ${dwelling}`, HARRIED[dwelling === 'bank' ? 'bank' : 'above']));
  const x = sim.emit('settlement-sacked', at, `${said.charAt(0).toUpperCase()}${said.slice(1)}`, {
    who: [
      ['attacker', `realm/${lead.id}`],
      ['defender', `realm/${foe.id}`],
      ['place', `settlement/${id}`],
    ],
    because: [{ event: e.id, how }, { fact: put(phrase(sim, 'why burned', WHY_BURNED)) }],
    effects: [{ what: 'ruined', ref: `settlement/${id}`, amount: Math.round(lost) }],
    weight: 0.08 + Math.min(0.2, sim.toll(lost) / 30_000),
    settlement: id,
    war: w.rec.id,
  });
  w.rec.events.push(x.id);
  w.rec.dead += Math.round(lost * 0.3);
  sim.people[at] = Math.max(10, sim.people[at] - lost);
  sim.waste[at] = Math.min(1, sim.waste[at] + 0.1);
  sim.strike(at, x.id, `{settlement/${id}} had been burned by {realm/${lead.id}}`, 0.35);
  if (r.chance(WAR_TUNING.forGood)) s.spent = 'burned';
  ruin(sim, id, x.id);
} // prettier-ignore

function sack(
  sim: Sim,
  w: LiveWar,
  lead: LiveRealm,
  foe: LiveRealm,
  seat: number,
  siege: HistoryEvent,
): void {
  const r = sim.rng('sacks');
  const t = sim.cultures[lead.rec.culture].rec.traits;
  if (!r.chance(0.28 + 0.2 * Math.max(0, t.martial) + 0.2 * Math.max(0, t.zeal))) return;
  const s = sim.settlements[seat];
  const region = s.rec.region;
  const share = r.range(0.25, 0.55);
  // Of a hall it is those within who are lost, and not the farmers over them.
  const hall = s.site.dwelling === 'hall';
  const lost = hall ? takeFrom(sim, s, share) : sim.people[region] * share;
  // What becomes of a hall after it `halls.ts` tells.
  const gone =
    !besieged(sim, seat) &&
    r.chance(s.people < 700 ? 0.45 : 0.12) &&
    sim.standing[region].length > 1;
  const e = sim.emit(
    'settlement-sacked',
    region,
    `{settlement/${seat}} ${PLUNDERED[s.site.dwelling]}; ${lostWords(lost)} fled or died` +
      (gone ? ', and it was left empty' : ''),
    {
      who: [
        ['attacker', `realm/${lead.id}`],
        ['defender', `realm/${foe.id}`],
        ['place', `settlement/${seat}`],
      ],
      because: [{ event: siege.id, how: 'it had held out and was taken' }],
      effects: [
        { what: gone ? 'ruined' : 'lost', ref: `settlement/${seat}`, amount: Math.round(lost) },
      ],
      weight: 0.2 + Math.min(0.3, sim.toll(lost) / 30_000) + (gone ? 0.1 : 0),
      settlement: seat,
      war: w.rec.id,
    },
  );
  w.rec.events.push(e.id);
  w.rec.dead += Math.round(lost * 0.3);
  if (hall) setGate(sim, hallOf(sim, seat), 'broken', e.id, { by: `realm/${lead.id}` });
  else sim.people[region] -= lost;
  sim.waste[region] = Math.min(1, sim.waste[region] + 0.35);
  sim.strike(region, e.id, `{settlement/${seat}} had been sacked`, 0.8);
  sim.strikeRealm(foe, e.id, `{settlement/${seat}} had been sacked`, 0.5);
  if (gone) ruin(sim, seat, e.id);
  else s.rec.events.push(e.id);
}

/** The district and some of the land beside it change hands. */
function take(
  sim: Sim,
  w: LiveWar,
  us: Side,
  them: Side,
  lead: LiveRealm,
  foe: LiveRealm,
  at: number,
  e: HistoryEvent,
): void {
  const r = sim.rng('campaigns');
  const more =
    2 + r.int(4) + Math.floor(lead.regions.length / 15) + (conquering(sim, lead) ? 5 : 0);
  const taken = [at];
  for (const x of sim.ground.ways[at])
    if (
      taken.length <= more &&
      !x.bySea &&
      sim.owner[x.to] === foe.id &&
      x.to !== foe.capitalRegion
    )
      taken.push(x.to);
  const capital = taken.includes(foe.capitalRegion);
  // Without its seat and any other town a realm is gone: the wilds round it have nobody to answer to.
  const rest = foe.regions.filter((i) => !taken.includes(i));
  if (capital && rest.every((i) => sim.seatOf(i) < 0)) taken.push(...rest);
  // A realm that goes on elsewhere may still hold the halls beneath what it lost.
  const goesOn = taken.length < foe.regions.length;
  for (const i of taken) {
    if (goesOn && i !== foe.capitalRegion) fieldsLost(sim, i, foe, lead, e.id);
    sim.setOwner(i, lead.id, e.id);
    if (!us.lost.delete(i)) them.lost.set(i, foe.id);
  }
  e.effects.push(
    { what: 'gained', ref: `realm/${lead.id}`, amount: taken.length, text: 'districts' },
    { what: 'lost', ref: `realm/${foe.id}`, amount: taken.length, text: 'districts' },
  );
  conquer(lead, foe, taken.length, e.id);
  if (conquering(sim, lead) && wonBy(lead) >= 25) earn(sim, lead.ruler, 'the Conqueror', e.id);
  sim.strikeRealm(
    foe,
    e.id,
    `{realm/${foe.id}} had lost ${capital ? `{settlement/${foe.capital}}` : 'land'} to {realm/${lead.id}}`,
    capital ? 0.9 : 0.35,
  );
  if (capital) foe.cohesion -= 0.3;
  if (foe.regions.length === 0) {
    fall(sim, w, foe, lead, e);
    return;
  }
  if (capital) flee(sim, foe, e);
}

function conquer(by: LiveRealm, from: LiveRealm, n: number, event: number): void {
  by.conquered.set(from.id, { n: (by.conquered.get(from.id)?.n ?? 0) + n, event });
}

/** The town a district is known by, or the district where nobody is left in one. */
const lostPlace = (sim: Sim, region: number): string =>
  sim.seatOf(region) >= 0 ? `{settlement/${sim.seatOf(region)}}` : `{region/${region}}`;

/** A court that lost its capital goes to the greatest town it has left. */
function flee(sim: Sim, foe: LiveRealm, e: HistoryEvent): void {
  const best = greatestTown(sim, foe);
  if (best < 0) return;
  const old = foe.capital;
  foe.capital = best;
  foe.capitalRegion = sim.settlements[best].rec.region;
  foe.rec.capitals.push({ year: sim.year, settlement: best });
  sim.emit(
    'capital-moved',
    foe.capitalRegion,
    `The court of {realm/${foe.id}} fled from {settlement/${old}} to {settlement/${best}}`,
    {
      who: [['realm', `realm/${foe.id}`]],
      because: [{ event: e.id, how: `{settlement/${old}} had fallen` }],
      effects: [{ what: 'gained', ref: `settlement/${best}`, text: 'became the capital' }],
      weight: 0.2,
      settlement: best,
    },
  );
  surveyRealm(sim, foe);
}

/** A realm's last district is taken. */
function fall(
  sim: Sim,
  w: LiveWar,
  foe: LiveRealm,
  by: LiveRealm,
  e: HistoryEvent,
  whole = false,
): void {
  const rest = foe.regions.length;
  const x = sim.emit(
    'realm-falls',
    foe.capitalRegion,
    whole
      ? `{realm/${foe.id}} opened its gates to {person/${by.ruler}}, and ${rest === 1 ? 'its last district' : rest === 2 ? 'the two districts it had left' : `all ${counted(rest, 'district')} it had left`} passed to {realm/${by.id}}`
      : `{realm/${by.id}} took the last of {realm/${foe.id}}, which had stood ${counted(sim.year - foe.rec.born, 'year')}`,
    {
      who: [
        ['fallen', `realm/${foe.id}`],
        ['victor', `realm/${by.id}`],
      ],
      because: [
        {
          event: e.id,
          how: whole
            ? `${lostPlace(sim, by.id === sim.owner[w.rec.goal] ? w.rec.goal : foe.capitalRegion)} was lost`
            : 'its last district was taken',
        },
        ...sim.causesOf(foe.blows, 2).filter((c) => 'event' in c && c.event !== e.id),
      ],
      effects: [{ what: 'ended', ref: `realm/${foe.id}` }],
      weight: 0.25 + Math.min(0.5, foe.rec.peakRegions / 130),
      war: w.rec.id,
    },
  );
  w.rec.events.push(x.id);
  if (whole) {
    for (const i of [...foe.regions]) {
      sim.setOwner(i, by.id, x.id);
      w.sides[1].lost.set(i, foe.id);
    }
    x.effects.push({ what: 'gained', ref: `realm/${by.id}`, amount: rest, text: 'districts' });
    conquer(by, foe, rest, x.id);
  }
  if (foe.ruler >= 0 && lives(sim, foe.ruler)) earn(sim, foe.ruler, 'the Last', x.id);
  endRealm(sim, foe, x.id);
}

// ---- Peace ----

function judge(sim: Sim, w: LiveWar): void {
  const r = sim.rng('peace');
  const [att, def] = w.sides;
  const a = standing(sim, att);
  const d = standing(sim, def);
  const last = w.rec.events[w.rec.events.length - 1];
  if (a.length === 0 || d.length === 0)
    return finish(sim, w, { event: last, how: 'one side had no land left' });
  const holder = sim.owner[w.rec.goal];
  const got = att.realms.includes(holder);
  if (got) w.held++;
  // Before a conqueror, a realm whose seat has fallen gives up the rest.
  const lead = sim.realms[w.rec.attackers[0]];
  const foe = sim.realms[w.rec.defenders[0]];
  if (
    holder === lead.id &&
    conquering(sim, lead) &&
    foe.regions.length > 0 &&
    foe.regions.length < lead.regions.length * 1.3
  ) {
    // Its end ends the war.
    return fall(sim, w, foe, lead, sim.events[last], true);
  }
  const years = sim.year - w.rec.start;
  const eager = conquering(sim, sim.realms[w.rec.attackers[0]])
    ? 0.12
    : w.rec.kind === 'conquest' || w.rec.kind === 'succession'
      ? 0.35
      : 0.65;
  const [A, B] = [`{realm/${lead.id}}`, `{realm/${foe.id}}`];
  const levy = w.rec.dead < 1000 ? 'could not raise another levy' : 'had nobody left to send';
  const over = (how: string): void => finish(sim, w, { event: last, how });
  if (got && r.chance(eager)) over(`${A} had won what it went to war for`);
  else if (att.spent > 1) over(`${A} ${levy}`);
  else if (def.spent > 1.25) over(`${B} ${levy}`);
  else if (years >= WAR_TUNING.longest) over('both sides were tired of it');
  else if (years > 3 && !got && att.lost.size > 2 && r.chance(0.4))
    over(`it had cost ${A} more than it was worth`);
}

/** When a realm ends for another reason, the wars it was the heart of end with it. */
export function closeWars(sim: Sim, live: LiveRealm): void {
  for (const w of warsOf(sim)) {
    if (w.over || !live.wars.has(w.rec.id)) continue;
    const main = w.rec.attackers[0] === live.id || w.rec.defenders[0] === live.id;
    if (main) finish(sim, w, { event: live.rec.endEvent, how: `{realm/${live.id}} was gone` });
  }
}

/** Makes the peace; `why` is what ended the fighting. */
function finish(sim: Sim, w: LiveWar, why: Cause): void {
  if (w.over) return;
  w.over = true;
  const { rec } = w;
  const [att, def] = w.sides;
  const a = sim.realms[rec.attackers[0]];
  const b = sim.realms[rec.defenders[0]];
  const A = `{realm/${a.id}}`;
  const B = `{realm/${b.id}}`;
  const aLives = a.rec.died < 0;
  const bLives = b.rec.died < 0;
  // What each side took and holds on the day of the peace: land that has since passed to a third
  // realm, or to nobody, is no part of it.
  const kept = (from: Side, by: Side): [region: number, from: number, by: number][] =>
    [...from.lost]
      .map(([i, x]): [number, number, number] => [i, x, sim.owner[i]])
      .filter((x) => by.realms.includes(x[2]));
  const won = kept(def, att);
  const given = kept(att, def);
  const gained = won.length;
  const lost = given.length;
  const got = att.realms.includes(sim.owner[rec.goal]);
  const last = rec.events[rec.events.length - 1];
  /** "{A} kept three districts of {B}", and with whom, where allies hold or lost some of them. */
  const holds = (x: LiveRealm, y: LiveRealm, list: typeof won): string =>
    `{realm/${x.id}}${list.some((k) => k[2] !== x.id) ? ' and those with it' : ''} kept ${counted(list.length, 'district')} of {realm/${y.id}}${list.some((k) => k[1] !== y.id) ? ' and its allies' : ''}`;
  let outcome: string;
  let winner: LiveRealm | null = null;
  let homage = false;
  if (!aLives || !bLives) {
    // Whoever brought the other down has won; a realm that fell for its own reasons beat nobody.
    const gone = bLives ? a : b;
    const felled = sim.events[gone.rec.endEvent].war === rec.id;
    if (aLives !== bLives && felled) winner = gone === a ? b : a;
    outcome =
      !aLives && !bLives
        ? 'nobody was left to make peace'
        : `{realm/${gone.id}} was ${winner ? 'no more' : 'gone, and there was nobody left to fight'}`;
  } else if (gained > lost || (got && gained > 0 && gained === lost)) {
    winner = a;
    homage =
      b.regions.length > 0 &&
      b.regions.length < a.regions.length * 0.55 &&
      b.overlord < 0 &&
      a.overlord < 0 &&
      (rec.kind === 'revolt' || sim.rng('peace').chance(0.45));
    outcome =
      (homage ? `${B} knelt to ${A}, and ` : '') +
      holds(a, b, won) +
      (lost > 0 ? ` and lost ${counted(lost, 'other')}` : '');
  } else if (lost > gained) {
    winner = b;
    outcome =
      holds(b, a, given) +
      (gained > 0
        ? ` and lost ${counted(gained, 'other')}`
        : given.some((k) => k[1] !== a.id)
          ? ''
          : ', which had begun the war');
  } else if (gained > 0) outcome = `each kept what it had taken, ${counted(gained, 'district')}`;
  else {
    winner = rec.kind === 'border' || rec.events.length < 2 ? null : b;
    outcome = winner ? `${A} went home with nothing` : 'the border stayed where it had been';
  }
  const e = sim.emit(
    'war-ends',
    rec.goal,
    `{war/${rec.id}} ended after ${counted(Math.max(1, sim.year - rec.start), 'year')}: ${outcome}`,
    {
      who: [
        ...[...att.realms, ...def.realms]
          .filter((x) => sim.isAlive(x))
          .map((x) => ['party', `realm/${x}`] as const),
        ...(winner ? ([['victor', `realm/${winner.id}`]] as const) : []),
      ],
      because: [
        why,
        ...(last === rec.events[0] ? [] : [{ event: last, how: 'nobody fought on after it' }]),
      ],
      effects: [
        { what: 'lost', ref: `war/${rec.id}`, amount: rec.dead, text: 'dead in all' },
        ...(homage
          ? [{ what: 'gained' as const, ref: `realm/${a.id}` as const, text: 'a vassal' }]
          : []),
      ],
      weight: 0.15 + Math.min(0.6, (gained + lost) / 70 + sim.toll(rec.dead) / 12_000),
      war: rec.id,
    },
  );
  rec.events.push(e.id);
  if (w.hall) lift(sim, w, w.hall, e.id);
  rec.end = sim.year;
  rec.outcome = outcome;
  for (const g of [...att.generals.values(), ...def.generals.values()])
    for (const x of sim.persons[g].rec.roles)
      if (x.to < 0) x.to = Math.min(sim.year, sim.persons[g].ends);
  for (const x of [...att.realms, ...def.realms]) {
    const live = sim.realms[x];
    live.wars.delete(rec.id);
    live.lastWar = sim.year;
    if (live.rec.died < 0) {
      live.stress = clamp01(
        live.stress + 0.03 + 0.05 * w.sides[att.realms.includes(x) ? 0 : 1].spent,
      );
      surveyRealm(sim, live);
    }
  }
  for (const x of att.realms)
    for (const y of def.realms) {
      if (!sim.isAlive(x) || !sim.isAlive(y)) continue;
      const rel = sim.relation(x, y);
      rel.truce = sim.year + 14 + sim.rng('peace').int(22);
    }
  if (winner) {
    winner.cohesion = Math.min(1, winner.cohesion + 0.06);
    const loser = winner === a ? b : a;
    if (loser.rec.died < 0) loser.cohesion = Math.max(0, loser.cohesion - 0.1);
    // The name goes to whoever won it: not to an heir who came in for the end.
    const spoils = (winner === a ? won : given).filter((k) => k[2] === winner.id).length;
    const reign = winner.rec.rulers[winner.rec.rulers.length - 1].from;
    if (spoils >= 10 && lives(sim, winner.ruler) && reign * 2 <= rec.start + rec.end)
      earn(sim, winner.ruler, 'the Conqueror', e.id);
    sim.strikeRealm(loser, e.id, `{realm/${loser.id}} had lost {war/${rec.id}}`, 0.5);
  }
  if (aLives && bLives) {
    // Whoever lost land remembers it, and when.
    const rel = sim.relation(a.id, b.id);
    for (const [taken, loser] of [
      [won, b],
      [given, a],
    ] as const) {
      const region = taken
        .filter((k) => k[1] === loser.id)
        .map((k) => k[0])
        .sort((x, y) => sim.people[y] - sim.people[x] || x - y)[0];
      if (region === undefined) continue;
      const holder = sim.owner[region];
      const with_ = holder === a.id || holder === b.id ? rel : sim.relation(loser.id, holder);
      with_.claims.push({
        by: loser.id,
        region,
        event: sim.lastOwnerEvent[region],
        how: `{realm/${holder}} had taken ${sim.place(region)} in {war/${rec.id}}`,
        kind: 'land',
      });
      if (with_.claims.length > 4) with_.claims.shift();
    }
    // The claim that was fought for and won is settled.
    if (got) rel.claims = rel.claims.filter((c) => c.by !== a.id || c.kind !== 'land');
    if (homage) {
      setOverlord(sim, b, a.id);
      sim.treaties.push({
        id: sim.treaties.length,
        kind: 'homage',
        parties: [b.id, a.id],
        start: sim.year,
        end: -1,
        startEvent: e.id,
        endEvent: -1,
      });
    }
  }
}
