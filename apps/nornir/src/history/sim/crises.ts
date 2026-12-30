/**
 * What befalls the world without anyone's doing: eruptions and the cold years after them, drought,
 * famine where the harvest no longer feeds the people, and plagues that travel the trade ways.
 */
import type { ConceptId } from '../../naming/types';
import { sicken } from './halls';
import { counted } from '../chronicle/prose';
import { clamp01, ramp } from '../maths';
import type { Effect, HistoryEvent } from '../record/types';
import { lostTo, water } from './greatWorks';
import { die, lives } from './persons';
import { succeed } from './realms';
import { losses, lostWords } from './shards';
import type { Sim } from './state';
import { draw } from './state';
import { phrase } from './wording';

export const CRISIS_TUNING = {
  /** Chances a year over the whole world. */
  eruption: 1 / 240,
  cold: 1 / 900,
  drought: 1 / 75,
  plague: 1 / 190,
} as const;

interface Weather {
  event: number;
  until: number;
  /** What is left of the harvest, per region. */
  left: Float32Array;
  how: string;
  /** Realms that have starved by it already. */
  starved: Set<number>;
}
interface Plague {
  event: number;
  /** Regions by the year the plague reaches them, with the share it kills. */
  visits: { year: number; region: number; share: number }[];
  next: number;
  struck: Map<number, number>;
  told: Set<number>;
  /** The dead it has taken, and what the event says of each realm. */
  dead: number;
  tolls: Map<number, Effect>;
  /** The sentence, by the number of the dead. */
  text: (dead: number) => string;
}
interface Crises {
  weather: Weather[];
  plagues: Plague[];
}
const crisesOf = new WeakMap<Sim, Crises>();
const state = (sim: Sim): Crises => {
  let c = crisesOf.get(sim);
  if (!c) crisesOf.set(sim, (c = { weather: [], plagues: [] }));
  return c;
};

/** Year by year: what begins, and the plagues on their way. */
export function befall(sim: Sim): void {
  const r = sim.rng('crises');
  if (sim.year > 60) {
    if (r.chance(CRISIS_TUNING.eruption)) erupt(sim);
    if (r.chance(CRISIS_TUNING.cold * sim.temper.weather)) coldYears(sim, -1);
    if (r.chance(CRISIS_TUNING.drought * sim.temper.weather)) drought(sim);
    if (r.chance(CRISIS_TUNING.plague * sim.temper.sickness)) breakOut(sim);
  }
  const s = state(sim);
  for (const p of s.plagues) {
    visit(sim, p);
    if (p.next >= p.visits.length) sim.events[p.event].text = p.text(p.dead);
  }
  s.plagues = s.plagues.filter((p) => p.next < p.visits.length);
}

function erupt(sim: Sim): void {
  const { land, ground } = sim;
  const r = sim.rng('eruptions');
  const s = land.s.regions;
  const at = draw(
    r,
    Array.from({ length: land.count }, (_, i) =>
      land.province[i] === 'volcanic arc' || land.province[i] === 'hotspot'
        ? 0.2 + ramp(s.top[i], 100, 900)
        : 0,
    ),
  );
  if (at < 0) return;
  const near = ground.reach([at], 75);
  let lost = 0;
  const hit: number[] = [];
  const deadOf: [region: number, dead: number][] = [];
  for (let i = 0; i < land.count; i++) {
    if (near[i] === Infinity) continue;
    const share = 0.65 * (1 - near[i] / 90);
    const dead = sim.people[i] * share;
    sim.people[i] -= dead;
    lost += dead;
    sim.waste[i] = Math.min(1, sim.waste[i] + share);
    hit.push(i);
    deadOf.push([i, dead]);
  }
  const peak = land.features[at].find((f) => ['peak', 'range'].includes(land.s.features[f].kind));
  const what =
    peak !== undefined && sim.features.some((f) => f.feature === peak)
      ? `{feature/${peak}}`
      : 'the mountain';
  const e = sim.emit(
    'eruption',
    at,
    `Fire broke out of ${what} ${sim.seatOf(at) >= 0 ? 'by' : 'in'} ${sim.place(at)}` +
      (lost > 5 ? `; the ash buried the fields and ${lostWords(lost)} died or fled` : ''),
    {
      because: [
        {
          fact: `the ground there is a ${land.province[at] === 'hotspot' ? 'hot spot' : land.province[at]}`,
        },
      ],
      effects: [
        { what: 'changed', ref: `region/${at}`, text: 'lay under ash' },
        ...losses(sim, deadOf),
      ],
      weight: 0.3 + Math.min(0.3, sim.toll(lost) / 30_000),
    },
  );
  for (const i of hit) sim.strike(i, e.id, 'ash had buried the fields', 0.8);
  for (const realm of new Set(hit.map((i) => sim.owner[i])))
    if (realm >= 0)
      sim.strikeRealm(
        sim.realms[realm],
        e.id,
        `ash had buried the fields of {realm/${realm}}`,
        0.5,
      );
  if (r.chance(0.6)) coldYears(sim, e.id);
}

/** The realms a bad run of weather struck, by the share of their harvests it took. */
function hungry(sim: Sim, left: Float32Array): Effect[] {
  const out: { realm: number; lost: number }[] = [];
  for (const live of sim.living) {
    let people = 0;
    let lost = 0;
    for (const i of live.regions) {
      people += sim.people[i];
      lost += sim.people[i] * (1 - left[i]);
    }
    const share = people > 0 ? lost / people : 0;
    if (share >= 0.1) out.push({ realm: live.id, lost: Math.round(share * 100) / 100 });
  }
  return out
    .sort((a, b) => b.lost - a.lost || a.realm - b.realm)
    .map((x) => ({
      what: 'lost',
      ref: `realm/${x.realm}`,
      amount: x.lost,
      text: `${Math.round(x.lost * 100)}% of its harvests`,
    }));
}

function coldYears(sim: Sim, eruption: number): void {
  const r = sim.rng('weather');
  const years = Math.min(3 + r.int(7), sim.end - sim.year);
  const hard = r.range(0.2, 0.5);
  const s = sim.land.s.regions;
  const left = Float32Array.from(s.temperature, (t) => 1 - hard * (0.35 + 0.65 * ramp(t, 14, 0)));
  if (years < 2) return;
  const struck = hungry(sim, left);
  const e = sim.emit(
    'cold-years',
    -1,
    `For ${counted(years, 'year')} the summers stayed cold, and the grain did not ripen in the cold lands and the hills`,
    {
      because:
        eruption >= 0
          ? [{ event: eruption, how: 'its ash hung in the high air' }]
          : [{ fact: 'the sun stood pale, and nobody knew why' }],
      effects:
        struck.length > 0
          ? struck
          : [{ what: 'changed', ref: `region/${coldest(sim)}`, text: 'had no harvest' }],
      weight: 0.4 + 0.3 * hard,
    },
  );
  state(sim).weather.push({
    event: e.id,
    until: sim.year + years,
    left,
    how: 'the summers had failed',
    starved: new Set(),
  });
}

/** The coldest district anyone lives in. */
function coldest(sim: Sim): number {
  const t = sim.land.s.regions.temperature;
  let at = -1;
  sim.people.forEach((p, i) => {
    if (p > 0 && (at < 0 || t[i] < t[at])) at = i;
  });
  return Math.max(0, at);
}

function drought(sim: Sim): void {
  const { land, ground } = sim;
  const r = sim.rng('weather');
  const s = land.s.regions;
  const at = draw(
    r,
    Array.from(sim.people, (p, i) =>
      p > 200 ? ramp(s.moisture[i], 0.75, 0.25) * Math.sqrt(p) * ramp(s.temperature[i], 0, 12) : 0,
    ),
  );
  if (at < 0) return;
  const years = Math.min(3 + r.int(8), sim.end - sim.year);
  const hard = r.range(0.25, 0.6);
  const size = r.range(120, 330);
  const near = ground.reach([at], size);
  const left = Float32Array.from(near, (d, i) =>
    d === Infinity ? 1 : 1 - hard * (1 - d / size / 1.3) * ramp(s.moisture[i], 1, 0.4),
  );
  if (years < 2) return;
  const e = sim.emit(
    'drought',
    at,
    `For ${counted(years, 'year')} the rain stayed away from ${sim.place(at)} and the land round it`,
    {
      because: [
        {
          fact:
            s.moisture[at] < 0.4
              ? 'the rains fail there now and then: the land is dry as it is'
              : 'the winds that bring the rain there had turned',
        },
      ],
      effects: [
        {
          what: 'lost',
          ref: `region/${at}`,
          amount: Math.round((1 - left[at]) * 100) / 100,
          text: `${Math.round((1 - left[at]) * 100)}% of its harvests`,
        },
        ...hungry(sim, left),
      ],
      weight: 0.18 + 0.2 * hard,
    },
  );
  state(sim).weather.push({
    event: e.id,
    until: sim.year + years,
    left,
    how: 'the rain had failed',
    starved: new Set(),
  });
}

const FAMINE: readonly string[] = [
  'There was hunger in {realm}, worst in {land}', 'The harvest failed in {realm}, and in {land} there was [no spring sowing|not a dog left]', 'Bread was [weighed like silver|baked with bark] in {realm}, and {land} had none',
  'The granaries of {realm} were opened and were found empty, and {land} fared worst', 'People walked out of {land} looking for food, and met others of {realm} coming the other way',
  'In {realm} they ate the [seed corn|horses|thatch] that year, in {land} first',
]; // prettier-ignore

/** Every few years: this year's harvest, and hunger where it does not feed the people. */
export function harvests(sim: Sim): void {
  const s = state(sim);
  s.weather = s.weather.filter((w) => w.until > sim.year);
  sim.harvest.fill(1);
  for (const w of s.weather)
    for (let i = 0; i < sim.harvest.length; i++) sim.harvest[i] *= w.left[i];
  water(sim);
  for (const w of s.weather)
    for (const live of [...sim.living]) {
      if (w.starved.has(live.id)) continue;
      let hungry = 0;
      let worst = -1;
      let most = 0;
      for (const i of live.regions) {
        if (w.left[i] > 0.92) continue;
        const over = sim.people[i] - sim.carries(i) * 1.12;
        if (over <= 0) continue;
        hungry += over;
        if (over > most) [worst, most] = [i, over];
      }
      const share = hungry / Math.max(1, live.people);
      if (worst < 0 || share < 0.07) continue;
      w.starved.add(live.id);
      const lost = hungry * 0.45;
      const e = sim.emit(
        'famine',
        worst,
        `${phrase(sim, 'famine', FAMINE).replace('{realm}', `{realm/${live.id}}`).replace('{land}', sim.place(worst))}; ${lostWords(lost)} died`, // prettier-ignore
        {
          who: [['sufferer', `realm/${live.id}`]],
          because: [
            { event: w.event, how: w.how },
            ...lostTo(sim, worst),
            { fact: 'the land had been as full as it could be' },
          ],
          effects: [
            { what: 'lost', ref: `realm/${live.id}`, amount: Math.round(lost), text: 'people' },
          ],
          weight: 0.12 + Math.min(0.35, sim.toll(lost) / 25_000),
        },
      );
      for (const i of live.regions)
        if (w.left[i] < 0.92) sim.strike(i, e.id, 'the harvests had failed', 0.5);
      sim.strikeRealm(live, e.id, `the people of {realm/${live.id}} had starved`, 0.3 + share);
      live.stress = clamp01(live.stress + 0.08 + 0.5 * share);
    }
}

/** No word and no kind that would give a sickness of Earth its name: no black death, no scarlet fever. */
const PLAGUE_WORDS: ConceptId[] = [
  'gray',
  'dust',
  'shadow',
  'quiet',
  'golden',
  'ash',
  'thorn',
  'misty',
  'rain',
  'salt',
  'amber',
];
const PLAGUE_KINDS = [
  'the {0} Fever',
  'the {0} Wasting',
  'the {0} Sickness',
  'the {0} Cough',
  'the {0} Plague',
  'the {0} Sleep',
  'the {0} Rash',
  'the {0} Ague',
];

/** Breaks out where many live and many pass, and travels from there year by year. */
function breakOut(sim: Sim): void {
  const { land, ground } = sim;
  const r = sim.rng('plagues');
  const s = land.s.regions;
  const at = draw(
    r,
    Array.from(sim.people, (p, i) =>
      p > 500 ? p * (1 + 2 * sim.ground.harbor[i]) * (1 + ramp(s.temperature[i], 5, 22)) : 0,
    ),
  );
  if (at < 0) return;
  const deadly = r.range(0.12, 0.48);
  const catching = r.range(0.35, 0.8);
  const reached = new Int32Array(land.count).fill(-1);
  reached[at] = sim.year;
  let wave = [at];
  const visits = [{ year: sim.year, region: at, share: deadly }];
  let lost = sim.people[at] * deadly;
  /** Works whose ways it took, and that it reached new land by. */
  const carried = new Set<number>();
  for (let y = 1; y < 25 && sim.year + y <= sim.end && wave.length > 0; y++) {
    const next: number[] = [];
    for (const i of wave)
      for (const w of ground.ways[i]) {
        if (reached[w.to] >= 0 || sim.people[w.to] < 60) continue;
        const crowd = ramp(sim.people[w.to], 80, 1600);
        const owner = sim.owner[w.to];
        const open =
          owner >= 0 ? 0.12 * sim.cultures[sim.realms[owner].rec.culture].rec.traits.trade : -0.1;
        const p = catching * (0.35 + 0.75 * crowd + open) * Math.min(1, 45 / w.cost + 0.25);
        if (!r.chance(p)) continue;
        reached[w.to] = sim.year + y;
        // Only where it had no other way there does a work answer for it.
        if (w.work >= 0 && !ground.ways[w.to].some((x) => x.work < 0 && reached[x.to] >= 0))
          carried.add(w.work);
        next.push(w.to);
        const share = deadly * r.range(0.6, 1.25);
        visits.push({ year: sim.year + y, region: w.to, share });
        lost += sim.people[w.to] * share;
      }
    wave = next;
  }
  if (visits.length < 12) return;
  const port = sim.ground.harbor[at] > 0.4 ? sim.portIn(at) : -1;
  const seat = port >= 0 ? port : sim.seatOf(at);
  const id = sim.events.length;
  const fresh = PLAGUE_KINDS.filter((k) => !sim.usedPlagues.has(k));
  const template = r.pick(fresh.length > 0 ? fresh : PLAGUE_KINDS);
  sim.usedPlagues.add(template);
  const free = PLAGUE_WORDS.filter((w) => !sim.usedPlagues.has(w));
  const word = r.pick(free.length > 0 ? free : PLAGUE_WORDS);
  sim.usedPlagues.add(word);
  const name = sim.compose(
    `event/${id}`,
    'plague',
    Math.max(0, sim.culture[at]),
    { event: id },
    template,
    [{ concept: word, as: 'modifier' }],
  );
  const years = visits[visits.length - 1].year - sim.year;
  const where = seat >= 0 ? `at {settlement/${seat}}` : `in ${sim.place(at)}`;
  const text = (dead: number): string =>
    `{event/${id}} broke out ${where} and in ${counted(Math.max(1, years), 'year')} killed ${lostWords(dead)}`;
  const e = sim.emit('plague', at, text(lost), {
    who: seat >= 0 ? [['place', `settlement/${seat}`]] : [],
    because: [
      port >= 0
        ? { fact: 'it came with a ship, and ships went on from there' }
        : { fact: 'many lived close there, and the roads met' },
      ...[...carried].slice(0, 2).map((id) => ({
        event: sim.works[id].rec.finishedEvent,
        how: `it was carried ${sim.works[id].rec.kind === 'canal' ? 'through' : 'over'} {work/${id}}`,
      })),
    ],
    weight: 0.35 + Math.min(0.55, sim.toll(lost) / 220_000),
    name,
    ...(seat >= 0 ? { settlement: seat } : {}),
  });
  state(sim).plagues.push({
    event: e.id,
    visits,
    next: 0,
    struck: new Map(),
    told: new Set(),
    dead: 0,
    tolls: new Map(),
    text,
  });
}

/** Writes a plague's dead of one district into its event: for the realm, and for the district. */
function count(sim: Sim, p: Plague, e: HistoryEvent, region: number, dead: number): void {
  p.dead += dead;
  const amount = Math.round(dead);
  if (amount < 1) return;
  const at = {
    what: 'lost',
    text: 'people',
    ...(sim.year > e.year ? { year: sim.year } : {}),
  } as const;
  e.effects.push({ ...at, ref: `region/${region}`, amount });
  const realm = sim.owner[region];
  // A realm born while it raged is told of by its districts.
  if (realm < 0 || sim.realms[realm].rec.bornEvent > p.event) return;
  const toll = p.tolls.get(realm);
  if (toll) toll.amount! += amount;
  else {
    const first: Effect = { ...at, ref: `realm/${realm}`, amount };
    e.effects.splice(p.tolls.size, 0, first);
    p.tolls.set(realm, first);
  }
}

function visit(sim: Sim, p: Plague): void {
  const r = sim.rng('plagues');
  for (; p.next < p.visits.length && p.visits[p.next].year <= sim.year; p.next++) {
    const { region, share } = p.visits[p.next];
    count(sim, p, sim.events[p.event], region, sim.people[region] * share);
    sim.people[region] *= 1 - share;
    sim.strike(region, p.event, `{event/${p.event}} had emptied house after house`, 0.35 + share);
    sicken(sim, region, p.event, share);
    const realm = sim.owner[region];
    if (realm < 0) continue;
    p.struck.set(realm, (p.struck.get(realm) ?? 0) + 1);
    const live = sim.realms[realm];
    if (p.told.has(realm) || p.struck.get(realm)! < live.regions.length * 0.3) continue;
    p.told.add(realm);
    sim.strikeRealm(
      live,
      p.event,
      `{event/${p.event}} had come through {realm/${live.id}}`,
      0.35 + share,
    );
    live.stress = clamp01(live.stress + 0.25 * share);
    live.cohesion = clamp01(live.cohesion - 0.2 * share);
    if (!lives(sim, live.ruler) || !r.chance(0.35 * share + 0.05)) continue;
    const ruler = live.ruler;
    const e = sim.emit(
      'death',
      live.capitalRegion,
      `{person/${ruler}} of {realm/${live.id}} died of {event/${p.event}}`,
      {
        who: [
          ['dead', `person/${ruler}`],
          ['realm', `realm/${live.id}`],
        ],
        because: [{ event: p.event, how: 'the sickness spared no house' }],
        effects: [{ what: 'died', ref: `person/${ruler}` }],
        weight: 0.15,
      },
    );
    die(sim, ruler, e.id, 'of the plague');
    succeed(sim, live, e);
  }
}
