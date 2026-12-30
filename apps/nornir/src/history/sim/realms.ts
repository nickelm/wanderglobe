/**
 * Realms: how chiefs come to rule, how realms grow over empty land, crown themselves, pass from
 * parent to child, trade, marry and swear to each other, and how they tire, split and fall.
 */
import { joinedWords, nobodyWords, rememberedWords, tradeWords } from './wording';
import type { NameId } from '../../naming/types';
import { countBelow, lordGone } from './below';
import { clamp, clamp01, ramp } from '../maths';
import type { Cause, Government, HistoryEvent, TreatyKind } from '../record/types';
import { counted } from '../chronicle/prose';
import { apart, bentBy, bentCause } from './culture';
import { broughtTogether, joinBy, joining } from './greatWorks';
import { closeWars } from './wars';
import {
  beginRegency,
  childrenOf,
  deathOf,
  die,
  earn,
  endRegency,
  GROWN,
  kinOf,
  leaveOffice,
  lives,
  makeDynasty,
  makePerson,
  settleChildren,
  takeOffice,
  title,
} from './persons';
import { draw, SAMPLE_YEARS, STRAIT, TICK } from './state';
import type { Claim, LiveRealm, Relation, Sim } from './state';
import { DWELLS } from './under';

export const REALM_TUNING = {
  /** Fewest people of a district that raises a chief. */
  people: 260,
  /** How far a capital can rule (km of travel), by government. */
  reach: { chiefdom: 110, kingdom: 300, league: 250, theocracy: 280, empire: 560 } as Record<
    Government,
    number
  >,
  /** Regions a chiefdom needs to take a crown, and a kingdom to call itself an empire. */
  crown: 5,
  empire: 42,
  colors: 24,
} as const;

export const reachOf = (sim: Sim, r: LiveRealm): number =>
  REALM_TUNING.reach[r.rec.government] *
  (1 + (0.25 * sim.year) / 3000) *
  (conquering(sim, r) ? 1.9 : 1);

/** Whether a conqueror rules it. */
export const conquering = (sim: Sim, r: LiveRealm): boolean =>
  r.ruler >= 0 && sim.persons[r.ruler].conqueror;

// ---- Founding ----

export interface NewRealm {
  regions: number[];
  because: Cause[];
  government?: Government;
  /** Realm it leaves or follows. */
  from?: number;
  /** Someone who already lives, or a new person. */
  founder?: number;
  text?: (realm: string, founder: string, capital: string) => string;
  kind?: 'realm-founded' | 'realm-secedes';
  weight?: number;
}

export function foundRealm(sim: Sim, o: NewRealm): LiveRealm | null {
  let capital = -1;
  for (const i of o.regions) {
    // The people of the land found it, not those who live beneath them.
    const seat = sim.courtIn(i);
    if (
      seat >= 0 &&
      (capital < 0 || sim.settlements[seat].people > sim.settlements[capital].people)
    )
      capital = seat;
  }
  if (capital < 0) return null;
  const r = sim.rng('realms');
  const region = sim.settlements[capital].rec.region;
  const culture = sim.culture[region];
  const id = sim.realms.length;
  const founder =
    o.founder ?? makePerson(sim, { culture, age: 24 + r.int(26), martial: 0.4 }).rec.id;
  const government = o.government ?? 'chiefdom';
  const live: LiveRealm = {
    id,
    rec: {
      id,
      names: [],
      culture,
      faith: sim.faith[region],
      government,
      born: sim.year,
      died: -1,
      bornEvent: 0,
      endEvent: -1,
      capitals: [{ year: sim.year, settlement: capital }],
      rulers: [],
      dynasties: [],
      overlords: [],
      samples: [],
      peakRegions: 0,
      color: colorFor(sim, o.regions),
    },
    regions: [],
    capital,
    capitalRegion: region,
    far: new Float64Array(0),
    ruler: -1,
    dynasty: -1,
    since: -1,
    stress: 0.05,
    cohesion: 0.75,
    people: 0,
    overlord: -1,
    vassals: new Set(),
    wars: new Set(),
    blows: [],
    lastWar: sim.year,
    lastWork: sim.year,
    lastGreat: sim.year - 40,
    hands: 0,
    neighbors: new Map(),
    conquered: new Map(),
    goods: [],
    surveyed: 0,
    regent: -1,
    country: 0,
  };
  sim.realms.push(live);
  sim.living.push(live);
  // The first realm of a people says who they are.
  const first = !sim.realms.some((x) => x !== live && x.rec.culture === culture);
  const of = `of the {culture/${culture}}, who are ${sim.raceOf(culture)},`;
  const say =
    o.text ??
    ((realm, who, place) =>
      `${who}${first ? ` ${of}` : ''} gathered the villages round ${place} and founded ${realm}`);
  const e = sim.emit(
    o.kind ?? 'realm-founded',
    region,
    say(`{realm/${id}}`, `{person/${founder}}`, `{settlement/${capital}}`),
    {
      who: [
        ['founder', `person/${founder}`],
        ['realm', `realm/${id}`],
        ...(o.from !== undefined && sim.isAlive(o.from)
          ? ([['parent', `realm/${o.from}`]] as const)
          : []),
      ],
      because: o.because,
      effects: [{ what: 'founded', ref: `realm/${id}`, amount: o.regions.length }],
      weight: o.weight ?? 0.25,
      settlement: capital,
    },
  );
  live.rec.bornEvent = e.id;
  for (const i of o.regions) sim.setOwner(i, id, e.id);
  if (government === 'chiefdom' || government === 'kingdom' || government === 'empire')
    makeDynasty(sim, founder, e.id);
  takeOffice(sim, live, founder);
  live.since = e.id;
  nameRealm(sim, live, e.id);
  // A country called for its first town says itself where it was founded.
  if (live.country === sim.settlementName(capital))
    e.text = e.text.replace(/ at \{settlement\/\d+\}$/, '');
  surveyRealm(sim, live);
  return live;
}

/** The palette index least seen among the realms nearby. */
function colorFor(sim: Sim, regions: readonly number[]): number {
  const cost = sim.ground.reach(regions.slice(0, 1), 700);
  const seen = new Float64Array(REALM_TUNING.colors);
  for (const x of sim.living) {
    const d = cost[x.capitalRegion];
    seen[x.rec.color] += d === Infinity ? 0.01 : 1 + 700 / (d + 20);
  }
  let best = 0;
  const start = sim.rng('colors').int(REALM_TUNING.colors);
  for (let k = 0; k < REALM_TUNING.colors; k++) {
    const c = (start + k) % REALM_TUNING.colors;
    if (k === 0 || seen[c] < seen[best]) best = c;
  }
  return best;
}

/** All singular: a realm is one thing in every sentence it stands in. */
const TITLES: Record<Government, readonly string[]> = {
  chiefdom: ['the Hold of {0}', 'the Chiefdom of {0}', 'the Clanhold of {0}'],
  kingdom: ['the Kingdom of {0}', 'the Kingdom of {0}', 'the Realm of {0}'],
  league: ['the League of {0}', 'the Concord of {0}'],
  theocracy: ['the Sanctuary of {0}', 'the Vigil of {0}'],
  empire: ['the Empire of {0}', 'the {0} Empire'],
};

/** Gives a realm its country's name, or a new title to the country it has. */
export function nameRealm(sim: Sim, live: LiveRealm, event: number): void {
  const r = sim.rng('realm names');
  if (live.rec.names.length === 0) {
    const town = sim.settlementName(live.capital);
    if (r.chance(0.45) && sim.claimText(sim.names.names[town].text)) live.country = town;
    else {
      const land = sim.names.coin({
        entity: `realm/${live.id}`,
        type: 'land',
        language: sim.tongue(live.rec.culture),
        year: sim.year,
        reason: { event },
        licensed: [
          ...sim.ground.concepts(live.capitalRegion),
          ['land', 3],
          ['king', 0.7],
          ['free', 0.5],
          ['people', 0.7],
        ],
      });
      live.country = land.id;
    }
  }
  const base: NameId = live.country;
  const name = sim.compose(
    `realm/${live.id}`,
    'realm',
    live.rec.culture,
    { event },
    r.pick(TITLES[live.rec.government]),
    [{ name: base }],
  );
  live.rec.names.push({ year: sim.year, name });
}

/** The travel cost from the capital over its own and unclaimed land, and the goods it holds. */
export function surveyRealm(sim: Sim, live: LiveRealm): void {
  live.far = sim.ground.reach(
    [live.capitalRegion],
    reachOf(sim, live) * 1.7,
    (i) => sim.owner[i] === live.id || sim.owner[i] < 0,
    1.2,
  );
  live.surveyed = sim.ground.revision;
  const goods = new Map<string, number>();
  for (const i of live.regions)
    sim.ground
      .goods(i)
      .slice(0, 2)
      .forEach((g, k) => goods.set(g, (goods.get(g) ?? 0) + (k === 0 ? 2 : 1)));
  live.goods = [...goods]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 4)
    .map((x) => x[0]);
}

/** Chiefs come up where people live close and nobody rules, sooner beside another realm. */
export function raiseChiefs(sim: Sim): void {
  const r = sim.rng('chiefs');
  const late = ramp(sim.year, sim.end - GATHER.from, sim.end - GATHER.full);
  for (let i = 0; i < sim.land.count; i++) {
    if (sim.owner[i] >= 0 || sim.people[i] < REALM_TUNING.people || sim.culture[i] < 0) continue;
    const seat = sim.courtIn(i);
    if (seat < 0) continue;
    const beside = sim.ground.ways[i].find((w) => !w.bySea && sim.owner[w.to] >= 0);
    const chance =
      (TICK / 900) *
      ramp(sim.people[i], 200, 1200) *
      (beside ? 0.7 : 1) *
      ramp(sim.year, 0, 250) *
      (1 + (sim.baseIn(i) ? GATHER.chiefs * late : 0)) *
      (1 - sim.corruption[i]);
    if (!r.chance(chance)) continue;
    const regions = [i];
    for (const w of sim.ground.ways[i])
      if (
        !w.bySea &&
        regions.length < 3 &&
        sim.owner[w.to] < 0 &&
        sim.culture[w.to] === sim.culture[i] &&
        sim.people[w.to] > 60
      )
        regions.push(w.to);
    const because = sim.causesOf(sim.blows[i], 2, 0.2);
    if (beside && because.length === 0)
      because.push({
        event: sim.lastOwnerEvent[beside.to],
        how: `{realm/${sim.owner[beside.to]}} had come up to their fields`,
      });
    if (because.length === 0)
      because.push({
        fact: `the villages round {settlement/${seat}} had grown too many to live without a judge`,
      });
    foundRealm(sim, { regions, because });
  }
}

// ---- Year by year: rulers ----

export function passYears(sim: Sim): void {
  for (const live of [...sim.living]) {
    if (live.regent >= 0 && (!lives(sim, live.regent) || sim.age(live.ruler) >= GROWN)) {
      const gone = live.regent;
      endRegency(sim, live);
      if (lives(sim, live.ruler) && sim.age(live.ruler) < GROWN) nextRegent(sim, live, gone);
    }
    if (live.rec.died >= 0 || lives(sim, live.ruler)) continue;
    succeed(sim, live, null);
  }
}

const hereditary = (g: Government): boolean => g !== 'league' && g !== 'theocracy';

/**
 * Someone follows a ruler who died: of age (`slain` null; the accession tells of the death) or by
 * an event that already told it.
 */
export function succeed(sim: Sim, live: LiveRealm, slain: HistoryEvent | null): void {
  const r = sim.rng('succession');
  const old = live.ruler;
  const was = sim.persons[old];
  const { rec } = live;
  const gone = `{person/${old}}`;
  const age = sim.year - was.rec.born;
  const years = reign(sim, live);
  const end = slain
    ? { how: '', why: '' }
    : deathOf(sim, old, sim.ground.harbor[live.capitalRegion]);
  const because: Cause[] = slain
    ? [{ event: slain.id, how: `${gone} was dead` }]
    : [
        { fact: end.why },
        {
          event: live.since,
          how: `${gone} had ruled ${years < 1 ? 'less than a year' : counted(years, 'year')}`,
        },
      ];
  const won = was.conqueror ? wonBy(live) : 0;
  settleChildren(sim, old);
  leaveOffice(sim, live);
  // The death of age is told by the event that says who came next.
  const told = (e: HistoryEvent): void => {
    if (won >= 12) {
      live.stress = Math.min(1, live.stress + 0.32);
      live.cohesion -= 0.22;
      sim.strikeRealm(
        live,
        slain?.id ?? e.id,
        `${gone} of {realm/${live.id}} was dead, and nobody else could hold what ${was.rec.sex === 'f' ? 'she' : 'he'} ${HELD}`,
        0.9,
      );
    }
    if (slain) return;
    die(sim, old, e.id, end.how);
    e.effects.push({ what: 'died', ref: `person/${old}` });
  };
  const known = slain ? '' : rememberedWords(sim, was, years, age);
  const ended = `${gone}${known} died ${end.how === 'of age' ? '' : `${end.how} `}at ${age}`;
  const died = slain ? '' : `${ended}, and `;

  if (!hereditary(rec.government)) {
    const next = makePerson(sim, {
      culture: rec.culture,
      age: 42 + r.int(18),
      beside: [old],
    }).rec;
    const how = rec.government === 'league' ? 'the towns chose' : 'the keepers of the temple chose';
    const e = accession(
      sim,
      live,
      next.id,
      old,
      because,
      `${died}${how} {person/${next.id}} to lead {realm/${live.id}}`,
      slain !== null,
    );
    told(e);
    return;
  }

  // The eldest child, or else the nearest of the house who has no realm of their own.
  const children = childrenOf(sim, old);
  let heir = children.find((c) => !rulesElsewhere(sim, c)) ?? -1;
  let kin = heir >= 0 ? (sim.persons[heir].rec.sex === 'f' ? 'daughter' : 'son') : '';
  let house: { person: number; word: string }[] = [];
  if (heir < 0) {
    const near = was.rec.parents.flatMap((p) => sim.persons[p].children);
    for (const x of new Set([...was.children, ...near])) settleChildren(sim, x);
    house = kinOf(sim, old);
    const next = house.find((k) => !rulesElsewhere(sim, k.person));
    if (next) [heir, kin] = [next.person, next.word];
  }
  const child = heir >= 0 && sim.age(heir) < GROWN;
  const crisis = clamp01(
    0.015 + 0.22 * live.stress + 0.3 * Math.max(0, 0.5 - live.cohesion) + (child ? 0.12 : 0),
  );
  if (heir >= 0 && !r.chance(crisis)) {
    const p = sim.persons[heir].rec;
    const their = was.rec.sex === 'f' ? 'her' : 'his';
    const regent = child ? regentFor(sim, live, old, heir) : null;
    const after =
      (child
        ? `, ${childWords(sim.age(heir))}, with ${regent!.word} to rule for ${p.sex === 'f' ? 'her' : 'him'}`
        : '') +
      (p.dynasty >= 0 && p.dynasty !== was.rec.dynasty
        ? `; with ${p.sex === 'f' ? 'her' : 'him'} the throne went to the house of {dynasty/${p.dynasty}}`
        : '');
    const e = accession(
      sim,
      live,
      heir,
      old,
      because,
      slain
        ? `{person/${heir}}, ${kin} of ${gone}, became ${title(rec.government, p.sex)} of {realm/${live.id}}${after}`
        : `${died}${their} ${kin} {person/${heir}} became ${title(rec.government, p.sex)} of {realm/${live.id}}${after}`,
      slain !== null,
    );
    told(e);
    if (regent) {
      live.cohesion -= 0.1;
      beginRegency(sim, live, regent.person);
      e.who.push({ role: 'regent', ref: `person/${regent.person}` });
    }
    return;
  }
  if (heir < 0 && inherit(sim, live, old, because, told, died)) return;
  // No cousin turns up for a house whose end was told earlier this year, in another realm.
  if (heir < 0 && sim.dynasties[was.rec.dynasty].died < 0 && r.chance(0.45)) {
    const next = makePerson(sim, {
      culture: rec.culture,
      age: 20 + r.int(30),
      dynasty: was.rec.dynasty,
      beside: [old, ...children],
    }).rec;
    const e = accession(
      sim,
      live,
      next.id,
      old,
      because,
      `${
        children.length > 0
          ? `${slain ? '' : `${ended}; `}the heir, {person/${children[0]}}, had a realm of their own, and `
          : slain
            ? `${gone} left no child, and `
            : `${ended} and left no child, and `
      }a cousin, {person/${next.id}}, became ${title(rec.government, next.sex)} of {realm/${live.id}}`,
      slain !== null,
    );
    told(e);
    live.cohesion -= 0.05;
    return;
  }
  // Nobody of the house is left, or the heir is pushed aside.
  const taker = makePerson(sim, {
    culture: rec.culture,
    age: 28 + r.int(22),
    martial: 0.55,
    beside: heir < 0 ? [old] : [old, heir],
  }).rec;
  if (heir < 0) {
    // The house goes on where one of it rules another realm.
    const line = house.length > 0 ? 'the line' : 'the house';
    const here = house.length > 0 ? ` in {realm/${live.id}}` : '';
    const e = sim.emit(
      'dynasty-ends',
      live.capitalRegion,
      `${slain ? `T${line.slice(1)} of {dynasty/${was.rec.dynasty}}${here} died with ${gone}` : `${ended}, the last of ${line} of {dynasty/${was.rec.dynasty}}${here}`}, and {person/${taker.id}} took ${here ? 'the throne' : `{realm/${live.id}}`}`,
      {
        who: [
          ['predecessor', `person/${old}`],
          ['ruler', `person/${taker.id}`],
          ['realm', `realm/${live.id}`],
        ],
        because: [
          ...because,
          house.length > 0
            ? {
                fact: `the last of the house, {person/${house[0].person}}, had a realm of their own`,
              }
            : { fact: `${gone} had no child who lived` },
        ],
        effects: [
          house.length > 0
            ? { what: 'lost', ref: `dynasty/${was.rec.dynasty}`, text: 'the throne' }
            : { what: 'ended', ref: `dynasty/${was.rec.dynasty}` },
        ],
        weight: 0.3,
      },
    );
    if (house.length === 0) sim.dynasties[was.rec.dynasty].died = sim.year;
    told(e);
    makeDynasty(sim, taker.id, e.id);
    takeOffice(sim, live, taker.id);
    live.since = e.id;
    live.cohesion -= 0.15;
    live.stress += 0.08;
    sim.strikeRealm(live, e.id, `the old house of {realm/${live.id}} had died out`, 0.45);
  } else {
    if (!slain && sim.rng('deaths').chance(0.3)) {
      end.how = 'of poison';
      because[0] = {
        fact: `there was poison in the cup, and {person/${taker.id}} had friends in the kitchen`,
      };
    }
    const e = sim.emit(
      'usurpation',
      live.capitalRegion,
      `${end.how === 'of poison' ? `${gone} died of poison at ${age}, and ` : died}{person/${taker.id}} seized {realm/${live.id}} from the heir, {person/${heir}}`,
      {
        who: [
          ['predecessor', `person/${old}`],
          ['usurper', `person/${taker.id}`],
          ['heir', `person/${heir}`],
          ['realm', `realm/${live.id}`],
        ],
        because: [
          ...because,
          ...sim.causesOf(live.blows, 2),
          child
            ? {
                fact: `the heir was ${sim.age(heir) === 0 ? 'still in the cradle' : `${counted(sim.age(heir), 'year')} old`}`,
              }
            : live.cohesion < 0.5
              ? { fact: `{realm/${live.id}} was no longer of one mind` }
              : { fact: `{person/${taker.id}} had the guard, and {person/${heir}} had not` },
        ],
        effects: [{ what: 'lost', ref: `person/${heir}`, text: 'the throne' }],
        weight: 0.35,
      },
    );
    told(e);
    makeDynasty(sim, taker.id, e.id);
    takeOffice(sim, live, taker.id);
    live.since = e.id;
    earn(sim, taker.id, 'the Usurper', e.id);
    if (!child) live.pretender = { person: heir, event: e.id };
    live.cohesion -= 0.2;
    live.stress += 0.05;
    sim.strikeRealm(
      live,
      e.id,
      `{person/${taker.id}} had taken the throne of {realm/${live.id}} by force`,
      0.6,
    );
  }
}

/** Regions a realm has won in war since it was founded, or since its conqueror rose. */
export const wonBy = (live: LiveRealm): number => {
  let s = 0;
  for (const x of live.conquered.values()) s += x.n;
  return s;
};

/** Who rules for a child: the parent who is left, a grown one of the house, or one of the court. */
function regentFor(
  sim: Sim,
  live: LiveRealm,
  old: number,
  heir: number,
): { person: number; word: string } {
  const fit = (p: number): boolean =>
    p !== heir && p !== old && lives(sim, p) && sim.age(p) >= 20 && !rulesElsewhere(sim, p);
  const their = sim.persons[heir].rec.sex === 'f' ? 'her' : 'his';
  const parent = sim.persons[heir].rec.parents.find(fit);
  if (parent !== undefined)
    return {
      person: parent,
      word: `${their} ${sim.persons[parent].rec.sex === 'f' ? 'mother' : 'father'} {person/${parent}}`,
    };
  const kin = kinOf(sim, heir).find((k) => fit(k.person));
  if (kin) return { person: kin.person, word: `${their} ${kin.word} {person/${kin.person}}` };
  const r = sim.rng('deaths');
  const made = makePerson(sim, { culture: live.rec.culture, age: 34 + r.int(24) }).rec;
  return { person: made.id, word: `{person/${made.id}} of the court` };
}

/** The regent has died and the ruler is still a child: somebody else rules for them. */
function nextRegent(sim: Sim, live: LiveRealm, gone: number): void {
  const child = live.ruler;
  const next = regentFor(sim, live, gone, child);
  const { rec } = sim.persons[gone];
  const told = rec.died >= 0;
  const end = told
    ? { how: '', why: '' }
    : deathOf(sim, gone, sim.ground.harbor[live.capitalRegion]);
  const died = told ? 'was dead' : `died ${end.how === 'of age' ? '' : `${end.how} `}`;
  const e = sim.emit(
    'death',
    live.capitalRegion,
    `{person/${gone}}, regent of {realm/${live.id}} for {person/${child}}, ${died}${told ? '' : `at ${sim.age(gone)}`}; after that ${next.word} ruled for ${sim.persons[child].rec.sex === 'f' ? 'her' : 'him'}`,
    {
      who: [
        ['predecessor', `person/${gone}`],
        ['regent', `person/${next.person}`],
        ['ruler', `person/${child}`],
        ['realm', `realm/${live.id}`],
      ],
      because: [
        told ? { event: rec.deathEvent, how: `{person/${gone}} had died` } : { fact: end.why },
        { event: live.since, how: `{person/${child}} had come to the throne as a child` },
      ],
      effects: [
        ...(told ? [] : [{ what: 'died' as const, ref: `person/${gone}` as const }]),
        { what: 'gained', ref: `person/${next.person}`, text: 'the regency' },
      ],
      weight: 0.08,
    },
  );
  if (!told) die(sim, gone, e.id, end.how);
  beginRegency(sim, live, next.person);
}

const childWords = (age: number): string =>
  age === 0
    ? 'still in the cradle'
    : age < 13
      ? `a child of ${counted(age, 'year').split(' ')[0]}`
      : `at ${age}`;

const reign = (sim: Sim, live: LiveRealm): number =>
  sim.year - (live.rec.rulers[live.rec.rulers.length - 1]?.from ?? sim.year);

function rulesElsewhere(sim: Sim, person: number): boolean {
  return sim.persons[person].rec.roles.some((x) => x.to < 0);
}

function accession(
  sim: Sim,
  live: LiveRealm,
  next: number,
  old: number,
  because: Cause[],
  text: string,
  slain: boolean,
): HistoryEvent {
  const years = reign(sim, live);
  const e = sim.emit('accession', live.capitalRegion, text, {
    who: [
      ['ruler', `person/${next}`],
      ['predecessor', `person/${old}`],
      ['realm', `realm/${live.id}`],
    ],
    because,
    effects: [{ what: 'gained', ref: `person/${next}`, text: 'the rule' }],
    weight: 0.04 + (slain ? 0.04 : 0) + Math.min(0.12, live.regions.length / 400),
  });
  if (!slain && years >= 45) earn(sim, old, 'the Old', e.id);
  takeOffice(sim, live, next);
  live.since = e.id;
  return e;
}

/** A claim by marriage of `by` on a throne the house `of` held: while the house that wed still rules. */
export function throneClaim(sim: Sim, rel: Relation, by: LiveRealm, of: number): Claim | undefined {
  return rel.claims.find(
    (c) =>
      c.kind === 'throne' &&
      c.by === by.id &&
      c.houses !== undefined &&
      c.houses[0] === by.dynasty &&
      c.houses[1] === of &&
      sim.year - sim.events[c.event].year <= 90,
  );
}

/** How long two heirs of one realm fight over which of them it was. */
const HEIRS = 100;
/** The claims to land that still count between two realms. */
export const landClaims = (sim: Sim, rel: Relation): Claim[] =>
  rel.claims.filter(
    (c) =>
      c.kind === 'land' && (c.heirOf === undefined || sim.year - sim.events[c.event].year <= HEIRS),
  );

/** A realm whose house has died out passes to a realm that married into it, if they are friends. */
function inherit(
  sim: Sim,
  live: LiveRealm,
  old: number,
  because: Cause[],
  told: (e: HistoryEvent) => void,
  died: string,
): boolean {
  for (const other of sim.living) {
    if (other === live || live.wars.size > 0 || other.wars.has(live.id)) continue;
    const rel = sim.known(live.id, other.id);
    const claim = rel && throneClaim(sim, rel, other, sim.persons[old].rec.dynasty);
    if (!rel || !claim || rel.opinion < 0.15 || !lives(sim, other.ruler)) continue;
    if (!live.neighbors.has(other.id) || other.regions.length < live.regions.length * 0.6) continue;
    const e = sim.emit(
      'realm-joins',
      live.capitalRegion,
      `${died || `{person/${old}} had left no heir, and `}{realm/${live.id}} passed to {person/${other.ruler}} of {realm/${other.id}}`,
      {
        who: [
          ['predecessor', `person/${old}`],
          ['heir', `person/${other.ruler}`],
          ['joined', `realm/${live.id}`],
          ['realm', `realm/${other.id}`],
        ],
        because: [...because, { event: claim.event, how: claim.how }],
        effects: [
          { what: 'ended', ref: `realm/${live.id}` },
          {
            what: 'gained',
            ref: `realm/${other.id}`,
            amount: live.regions.length,
            text: 'districts',
          },
        ],
        weight: 0.4,
      },
    );
    told(e);
    mergeInto(sim, live, other, e.id);
    return true;
  }
  return false;
}

// ---- Joining, leaving, ending ----

export function mergeInto(sim: Sim, live: LiveRealm, other: LiveRealm, event: number): void {
  for (const i of [...live.regions]) sim.setOwner(i, other.id, event);
  for (const v of [...live.vassals]) {
    setOverlord(sim, sim.realms[v], other.id);
  }
  endRealm(sim, live, event);
  surveyRealm(sim, other);
  other.cohesion -= 0.05;
}

export function setOverlord(sim: Sim, vassal: LiveRealm, lord: number): void {
  if (vassal.overlord >= 0) sim.realms[vassal.overlord].vassals.delete(vassal.id);
  vassal.overlord = lord;
  vassal.rec.overlords.push({ year: sim.year, realm: lord });
  if (lord >= 0) sim.realms[lord].vassals.add(vassal.id);
}

/** Takes a realm out of the living. Its regions must have gone before, or go to nobody. */
export function endRealm(sim: Sim, live: LiveRealm, event: number): void {
  for (const i of [...live.regions]) sim.setOwner(i, -1, event);
  leaveOffice(sim, live);
  live.rec.died = sim.year;
  live.rec.endEvent = event;
  lordGone(sim, live.id, event);
  sim.living = sim.living.filter((x) => x !== live);
  closeWars(sim, live);
  if (live.overlord >= 0) setOverlord(sim, live, -1);
  for (const v of [...live.vassals]) setOverlord(sim, sim.realms[v], -1);
  for (const t of sim.treaties)
    if (t.end < 0 && t.parties.includes(live.id)) {
      t.end = sim.year;
      t.endEvent = event;
    }
  for (const other of sim.living) other.neighbors.delete(live.id);
}

// ---- Every few years: borders, strength, unity ----

export function surveyBorders(sim: Sim): void {
  for (const live of sim.living) {
    live.neighbors.clear();
    live.people = 0;
  }
  sim.joined.clear();
  for (let i = 0; i < sim.land.count; i++) {
    const a = sim.owner[i];
    if (a < 0) continue;
    const live = sim.realms[a];
    live.people += sim.people[i];
    const ways = sim.ground.ways[i];
    for (const w of ways) {
      const b = sim.owner[w.to];
      if (b < 0 || b === a || (w.bySea && w.cost >= STRAIT)) continue;
      if (w.work >= 0) joinBy(sim, a, b, w.work);
      // Two districts that a work joins beside the land's own way touch once.
      if (w.work < 0 || ways.find((x) => x.to === w.to && (!x.bySea || x.cost < STRAIT)) === w)
        live.neighbors.set(b, (live.neighbors.get(b) ?? 0) + 1);
    }
  }
  countBelow(sim);
}

/**
 * With three realms at each other's throats, no free land between them is left alone for long: in the
 * last centuries states take in what is left of their own peoples, sooner and farther out than before
 * (P-073). Years before the present in which it begins, and is at its height;
 * how much farther; and how much sooner such lands find a chief of their own.
 */
const GATHER = { from: 450, full: 200, reach: 0.7, chiefs: 5 } as const;

/** Unclaimed land beside a realm comes under it, as far as its capital can rule. */
export function spreadRealms(sim: Sim): void {
  const r = sim.rng('spreading');
  const late = ramp(sim.year, sim.end - GATHER.from, sim.end - GATHER.full);
  for (const live of sim.living) {
    if (sim.year % 50 === (live.id % 10) * TICK || live.surveyed !== sim.ground.revision)
      surveyRealm(sim, live);
    const reach = reachOf(sim, live);
    const tries = Math.round((1 + Math.floor(live.regions.length / 10)) * (1 + 2 * late));
    const eager = 0.4 * clamp01(live.cohesion + 0.1) * (live.wars.size > 0 ? 0.4 + 0.6 * late : 1);
    const taken: number[] = [];
    const event = sim.events.length;
    for (let k = 0; k < tries; k++) {
      if (!r.chance(eager)) continue;
      const from = live.regions[r.int(live.regions.length)];
      let to = -1;
      let score = 0;
      for (const w of sim.ground.ways[from]) {
        if (sim.owner[w.to] >= 0 || sim.people[w.to] < 30 || taken.includes(w.to)) continue;
        const far = live.far[from] + w.cost * (w.bySea ? 1.2 : 1);
        const ours = kin(sim, live, w.to) && sim.baseIn(w.to) !== null;
        if (!(far < reach * (ours ? 1 + GATHER.reach * late : 1))) continue;
        const v =
          Math.sqrt(sim.people[w.to]) *
            (sim.culture[w.to] === live.rec.culture ? 1.5 : kin(sim, live, w.to) ? 0.7 : 0.3) +
          sim.land.s.regions.ore[w.to] * 10;
        if (v > score) [to, score] = [w.to, v];
      }
      if (to < 0) continue;
      taken.push(to);
    }
    if (taken.length === 0) continue;
    const at = taken[0];
    const more = taken.length > 1 ? ` and ${counted(taken.length - 1, 'more district')}` : '';
    sim.emit('realm-joins', at, joinedWords(sim, `${sim.place(at)}${more}`, `{realm/${live.id}}`), {
      who: [['realm', `realm/${live.id}`]],
      because: [
        { event: live.rec.bornEvent, how: `{realm/${live.id}} had grown up beside it` },
        { fact: nobodyWords(sim) },
      ],
      effects: [
        { what: 'gained', ref: `realm/${live.id}`, amount: taken.length, text: 'districts' },
      ],
      weight: 0.03,
    });
    for (const i of taken) {
      sim.setOwner(i, live.id, event);
      for (const w of sim.ground.ways[i])
        live.far[i] = Math.min(live.far[i], live.far[w.to] + w.cost);
    }
  }
}

/** Unity and strain: what the land, the distance, the peoples and the ruler make of a realm. */
export function weighRealms(sim: Sim): void {
  const born = sim.rng('conquerors');
  const bends = sim.cultures.map((c) => (c.rec.died < 0 ? bentBy(sim, c.rec.id) : null));
  for (const live of sim.living) {
    const n = live.regions.length;
    if (n === 0) continue;
    // Once in a few generations, somewhere, a ruler is born whom no neighbor can stop.
    if (n >= 8 && n <= 70 && live.overlord < 0 && lives(sim, live.ruler)) {
      const age = sim.age(live.ruler);
      const p = sim.persons[live.ruler];
      if (
        age >= 18 &&
        age <= 40 &&
        !p.conqueror &&
        born.chance(0.0007 * TICK * sim.temper.strife)
      ) {
        p.conqueror = true;
        p.martial = Math.max(p.martial, 0.95);
        p.craft = Math.max(p.craft, 0.8);
        live.conquered.clear();
      }
    }
    let carry = 0;
    let far = 0;
    let foreign = 0;
    let other = 0;
    const own = sim.cultures[live.rec.culture].rec.traits;
    // The more unlike two peoples are, the worse one bears the other's rule.
    const strange = sim.cultures.map(
      (c) =>
        0.6 +
        1.2 * Math.min(1, c.rec.id === live.rec.culture ? 0 : apart(own, c.rec.traits)) +
        (c.rec.base === sim.cultures[live.rec.culture].rec.base ? 0 : 0.6),
    );
    for (const i of live.regions) {
      carry += sim.carries(i);
      const d = live.far[i];
      far += Math.min(2, (d === Infinity ? 1e4 : d) / reachOf(sim, live)) * sim.people[i];
      if (sim.culture[i] !== live.rec.culture && sim.culture[i] >= 0)
        foreign += sim.people[i] * strange[sim.culture[i]];
      if (sim.faith[i] !== live.rec.faith) other += sim.people[i];
    }
    const p = Math.max(1, live.people);
    const crowd = p / Math.max(1, carry);
    const old = ramp(sim.year - live.rec.born, 120, 500);
    const zeal = 0.5 + 0.5 * Math.max(0, sim.cultures[live.rec.culture].rec.traits.zeal);
    live.stress = clamp(
      live.stress +
        TICK * (0.0021 * ramp(crowd, 0.7, 1.02) + 0.0013 * old + 0.0007 * ramp(n, 25, 90)) -
        TICK * 0.0045 * live.stress -
        TICK * 0.0025 * ramp(crowd, 0.65, 0.35),
      0,
      1,
    );
    const ruler = live.ruler >= 0 ? sim.persons[live.ruler].craft : 0.3;
    const government = { chiefdom: 0, kingdom: 0.04, league: 0.05, theocracy: 0.06, empire: 0.02 };
    const target =
      0.86 -
      0.24 * (far / p) -
      0.34 * (foreign / p) -
      0.22 * zeal * (other / p) -
      0.62 * live.stress -
      // A people a shard has changed no longer keeps the ways its realm was built on (D-206).
      0.15 * Math.min(1, Math.max(0, Math.abs(bends[live.rec.culture]?.by ?? 0) - 0.3)) +
      0.26 * (ruler - 0.5) +
      government[live.rec.government] +
      sim.temper.grip +
      (conquering(sim, live) ? 0.2 : 0);
    live.cohesion += (target - live.cohesion) * 0.16;
    live.cohesion = clamp(live.cohesion, 0, 1);
  }
}

const CAPITAL_EMPTY = 'its capital stood empty';

/** Strain breaks a realm: a far part leaves, or the whole comes apart. */
export function strainRealms(sim: Sim): void {
  const r = sim.rng('strain');
  for (const live of [...sim.living]) {
    if (live.rec.died >= 0) continue;
    if (sim.settlements[live.capital].state === 'ruined' && !newCapital(sim, live)) {
      const because = sim.causesOf(live.blows, 2);
      const last = sim.settlements[live.capital].rec.states;
      because.push({ event: last[last.length - 1].event, how: CAPITAL_EMPTY });
      collapse(sim, live, because);
      continue;
    }
    const n = live.regions.length;
    if (sim.year - live.rec.born < 25) continue;
    if (n <= 9) joinGreater(sim, live);
    if (n <= 4 || live.rec.died >= 0) continue;
    const c = live.cohesion;
    if (c < 0.27 && r.chance(0.18 + (0.27 - c) * 1.5)) collapse(sim, live, unrest(sim, live));
    else if (c < 0.5 && n >= 9 && r.chance(0.01 + (0.5 - c) * 0.12)) secede(sim, live);
  }
}

/** Whether a region's people are of the same realm's peoples as those who lead a state (P-073). */
const kin = (sim: Sim, live: LiveRealm, region: number): boolean =>
  sim.baseIn(region) === sim.cultures[live.rec.culture].rec.base;

/** A count in words, up to ten. */
const few = (n: number): string => counted(n, 'x').split(' ')[0];

/** What to say of a realm that comes apart: its blows, and what wore it down if they are few. */
function unrest(sim: Sim, live: LiveRealm): Cause[] {
  const out = sim.causesOf(live.blows, 3, 0.05);
  const conqueror = conquerorGone(sim, live);
  if (conqueror && !out.some((c) => 'event' in c && c.event === conqueror.event))
    out.unshift(conqueror);
  const n = live.regions.length;
  out.push(...drifted(sim, live));
  let foreign = 0;
  for (const i of live.regions) if (sim.culture[i] !== live.rec.culture) foreign++;
  if (foreign > n * 0.35)
    out.push({
      fact: `${foreign === n ? `none of its ${few(n)} districts were` : `${few(foreign)} of its ${few(n)} districts were not`} of the {culture/${live.rec.culture}}`,
    });
  // What it had most of, among the three things that strain a realm in `weighRealms`.
  const age = sim.year - live.rec.born;
  if (live.stress > 0.3) {
    const wear: [number, string][] = [
      [ramp(crowding(sim, live), 0.7, 1.02), 'its land was full and its dues were heavy'],
      [
        ramp(age, 120, 500),
        `in ${age} years its great families had grown many, and each wanted a share`,
      ],
      [ramp(n, 25, 90), `${n} districts were more than one court could watch over`],
    ];
    wear.sort((a, b) => b[0] - a[0]);
    if (wear[0][0] > 0.4) out.push({ fact: wear[0][1] });
  }
  if (out.length === 0) {
    const far = live.regions.filter((i) => !(live.far[i] < 0.6 * reachOf(sim, live))).length;
    out.push({
      fact:
        far > n * 0.4
          ? `${far === n ? `all its ${few(n)}` : `${few(far)} of its ${few(n)}`} districts lay too far from the capital to be ruled`
          : live.ruler >= 0 && sim.persons[live.ruler].craft < 0.4
            ? `{person/${live.ruler}} had no gift for rule`
            : 'its great families would no longer sit at one table',
    });
  }
  return out;
}

/** How the blow of a conqueror's death ends, to be found among a realm's blows. */
const HELD = 'had won';
function conquerorGone(sim: Sim, live: LiveRealm): { event: number; how: string } | undefined {
  const b = live.blows.find((x) => x.how.endsWith(HELD) && sim.felt(x) >= 0.05);
  return b && { event: b.event, how: b.how };
}

/** How full a realm's land is, 1 where it can carry nobody more. */
export function crowding(sim: Sim, live: LiveRealm): number {
  let carry = 0;
  for (const i of live.regions) carry += sim.carries(i);
  return live.people / Math.max(1, carry);
}

/** What the shards have made of the ruling people, or of the largest other one, as a cause (D-206). */
function drifted(sim: Sim, live: LiveRealm): Cause[] {
  const own = bentBy(sim, live.rec.culture);
  if (own && Math.abs(own.by) > 0.4)
    return [
      bentCause(
        own,
        sim.events[own.cause.event].year > live.rec.born
          ? ', and the old laws of the realm did not fit them'
          : ', and few of the old ways that hold a realm together were left',
      ),
    ];
  const by = new Map<number, number>();
  for (const i of live.regions)
    if (sim.culture[i] >= 0 && sim.culture[i] !== live.rec.culture)
      by.set(sim.culture[i], (by.get(sim.culture[i]) ?? 0) + sim.people[i]);
  const most = [...by].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  if (!most || most[1] < 0.15 * live.people) return [];
  const bent = bentBy(sim, most[0]);
  const [mine, theirs] = [live.rec.culture, most[0]].map((c) => sim.cultures[c].rec.traits);
  if (!bent || apart(mine, theirs) < 0.3) return [];
  return [bentCause(bent, `, and strange to the {culture/${live.rec.culture}} over them`)];
}

/** The greatest town of a realm, one of its own people's before a larger one of others; −1 for none. */
export function greatestTown(sim: Sim, live: LiveRealm): number {
  const kind = sim.cultures[live.rec.culture].rec.people;
  const worth = (id: number): number => {
    const { people, site } = sim.settlements[id];
    return people * (site.dwelling === DWELLS[kind] ? 1 : 0.3);
  };
  let best = -1;
  for (const i of live.regions) {
    const seat = sim.courtIn(i, kind);
    if (seat >= 0 && (best < 0 || worth(seat) > worth(best))) best = seat;
  }
  return best;
}

export function newCapital(sim: Sim, live: LiveRealm): boolean {
  const best = greatestTown(sim, live);
  if (best < 0 || sim.settlements[best].people < 60) return false;
  const from = live.capital;
  moveCapital(sim, live, best, [
    {
      event: sim.settlements[from].rec.states[sim.settlements[from].rec.states.length - 1].event,
      how:
        sim.settlements[from].state === 'ruined'
          ? `nobody lived in {settlement/${from}} any more`
          : `{settlement/${from}} was lost`,
    },
  ]);
  return true;
}

export function moveCapital(sim: Sim, live: LiveRealm, to: number, because: Cause[]): void {
  live.capital = to;
  live.capitalRegion = sim.settlements[to].rec.region;
  live.rec.capitals.push({ year: sim.year, settlement: to });
  sim.emit(
    'capital-moved',
    live.capitalRegion,
    `{realm/${live.id}} made {settlement/${to}} its capital`,
    {
      who: [['realm', `realm/${live.id}`]],
      because,
      effects: [{ what: 'gained', ref: `settlement/${to}`, text: 'became the capital' }],
      weight: 0.2,
      settlement: to,
    },
  );
  surveyRealm(sim, live);
}

/** A small realm goes over to a great neighbor of its own people. */
function joinGreater(sim: Sim, live: LiveRealm): void {
  const r = sim.rng('joining');
  if (live.wars.size > 0) return;
  for (const [id] of live.neighbors) {
    const other = sim.realms[id];
    if (other.rec.died >= 0 || other.people < live.people * 2.5) continue;
    const kin = other.rec.culture === live.rec.culture;
    const rel = sim.relation(live.id, id);
    const lord = live.overlord === id;
    if (rel.opinion < (lord ? -0.3 : 0) || other.regions.length < 6) continue;
    if (!r.chance((kin ? 0.07 : 0.015) * (lord ? 2 : 1) * (1 + rel.opinion))) continue;
    const e = sim.emit(
      'realm-joins',
      live.capitalRegion,
      `{realm/${live.id}} gave itself over to {realm/${id}}`,
      {
        who: [
          ['joined', `realm/${live.id}`],
          ['realm', `realm/${id}`],
        ],
        because: [
          ...sim.causesOf(live.blows, 1),
          kin
            ? {
                fact: `both were {culture/${live.rec.culture}}, and {realm/${id}} was the stronger`,
              }
            : { fact: `{realm/${id}} was by far the greater` },
        ],
        effects: [
          { what: 'ended', ref: `realm/${live.id}` },
          { what: 'gained', ref: `realm/${id}`, amount: live.regions.length, text: 'districts' },
        ],
        weight: 0.12,
      },
    );
    mergeInto(sim, live, other, e.id);
    return;
  }
}

/** Regions of a realm in one piece round a seed that answer to it sooner than to the capital. */
function part(sim: Sim, live: LiveRealm, seed: number): number[] {
  const mine = (i: number): boolean => sim.owner[i] === live.id;
  const here = sim.ground.reach([seed], reachOf(sim, live), mine);
  const home = sim.ground.reach([live.capitalRegion], Infinity, mine);
  const culture = sim.culture[seed];
  return live.regions.filter((i) => {
    const pull = sim.culture[i] === culture && culture !== live.rec.culture ? 1.6 : 1;
    return i !== live.capitalRegion && here[i] < home[i] * pull * 0.85;
  });
}

function secede(sim: Sim, live: LiveRealm): void {
  const r = sim.rng('secession');
  const seed =
    live.regions[
      draw(
        r,
        live.regions.map((i) => {
          if (i === live.capitalRegion || sim.people[i] < 250) return 0;
          const d = live.far[i] === Infinity ? 600 : live.far[i];
          return d * (sim.culture[i] === live.rec.culture ? 1 : 3) * Math.sqrt(sim.people[i]);
        }),
      )
    ];
  if (seed === undefined) return;
  const leaving = part(sim, live, seed);
  if (leaving.length < 3 || leaving.length > live.regions.length * 0.6) return;
  const old = live.id;
  const because = sim.causesOf(live.blows, 2);
  const conqueror = conquerorGone(sim, live);
  if (conqueror && !because.some((c) => 'event' in c && c.event === conqueror.event))
    because.unshift(conqueror);
  if (sim.culture[seed] !== live.rec.culture)
    because.push({
      fact: `the {culture/${sim.culture[seed]}} there had never taken the {culture/${live.rec.culture}} for their own`,
    });
  because.push(...drifted(sim, live));
  if (!(live.far[seed] < 0.6 * reachOf(sim, live)))
    because.push({
      event: live.rec.bornEvent,
      how: `{realm/${old}} ruled there from too far away`,
    });
  const heir = pretender(sim, live);
  if (heir) because.unshift(heir.cause);
  if (because.length === 0)
    because.push({
      event: sim.lastOwnerEvent[seed],
      how: `${sim.place(seed)} had come under {realm/${old}} and kept its own lords`,
    });
  const born = foundRealm(sim, {
    regions: leaving,
    because,
    from: old,
    ...(heir ? { founder: heir.person } : {}),
    government: leaving.length >= REALM_TUNING.crown ? 'kingdom' : 'chiefdom',
    kind: 'realm-secedes',
    text: (realm, who, place) =>
      `${who} led ${place} and ${counted(leaving.length - 1, 'more district')} out of {realm/${old}} and founded ${realm}`,
    weight: 0.25 + Math.min(0.25, leaving.length / 80),
  });
  if (!born) return;
  const e = born.rec.bornEvent;
  live.cohesion += 0.12;
  sim.strikeRealm(live, e, `{realm/${born.id}} had broken away from {realm/${old}}`, 0.5);
  const rel = sim.relation(old, born.id);
  rel.opinion = -0.5;
  rel.claims.push({
    by: old,
    region: born.capitalRegion,
    event: e,
    how: `{realm/${old}} had never given up {settlement/${born.capital}}`,
    kind: 'land',
  });
  surveyRealm(sim, live);
}

/** The heir a usurper put aside not long ago, if they live and rule nowhere: they come back for a part. */
function pretender(sim: Sim, live: LiveRealm): { person: number; cause: Cause } | null {
  const p = live.pretender;
  if (!p || sim.year - sim.events[p.event].year > 30) return null;
  if (!lives(sim, p.person) || rulesElsewhere(sim, p.person) || sim.age(p.person) > 65) return null;
  delete live.pretender;
  return {
    person: p.person,
    cause: { event: p.event, how: `{person/${p.person}}, the heir, had been put aside` },
  };
}

/** How a realm came apart: what is told follows the first of its causes that says it. */
function fallWords(sim: Sim, live: LiveRealm, because: readonly Cause[]): string {
  const R = `{realm/${live.id}}`;
  const age = counted(sim.year - live.rec.born, 'year');
  const since = `${age} after its founding`;
  const how = (c: Cause): string => ('fact' in c ? c.fact : c.how);
  if (because.some((c) => how(c) === CAPITAL_EMPTY))
    return `${R} did not outlive its capital; it had stood ${age}`;
  for (const c of because) {
    const said = how(c);
    if ('fact' in c) {
      if (/great families/.test(said))
        return `The great families of ${R} fell out, and it came apart after ${age}`;
      if (/districts were/.test(said))
        return /one court/.test(said)
          ? `${R} had grown too large for one court, and came apart after ${age}`
          : `The peoples of ${R} went their own ways after ${age}`;
      continue;
    }
    const e = sim.events[c.event];
    const ref = /\{\w+\/\d+\}/.exec(said)?.[0] ?? '';
    if (said.endsWith(HELD))
      return `${R} fell to pieces after the death of ${ref}; it had stood ${age}`;
    if (/did not fit them$/.test(said))
      return `The {culture/${live.rec.culture}} were no longer the people who had founded ${R}, and it came apart after ${age}`;
    if (e.kind === 'usurpation' && e.id === live.since) {
      const taker = `{person/${live.ruler}}`;
      const held = sim.year - e.year;
      return held < 2
        ? `${taker} had hardly seized ${R} when it broke up; it had stood ${age}`
        : held < 8
          ? `${R} broke up under ${taker}, who had held it for ${counted(held, 'year')}; it had stood ${age}`
          : `${R} broke up in the hands of ${taker}, ${since}`;
    }
    if (e.kind === 'dynasty-ends')
      return `${R} did not long outlive its old house; it had stood ${age}`;
    if (e.kind === 'realm-secedes' && ref !== R)
      return `The rest of ${R} went the way of ${ref}; it had stood ${age}`;
    if (['famine', 'drought', 'cold-years', 'eruption'].includes(e.kind))
      return `${R} did not outlive its bad years; it had stood ${age}`;
    if (e.kind === 'plague')
      return `${R} never recovered from {event/${e.id}}, and came apart ${since}`;
    if (e.kind === 'corruption' && ref.startsWith('{shard/'))
      return `${R} never recovered from the stirring of ${ref}, and came apart ${since}`;
    if (e.war !== undefined) {
      const war = sim.wars[e.war];
      if (war.end < 0) return `${R} came apart in the middle of {war/${war.id}}, ${since}`;
      const peace = sim.events[war.events[war.events.length - 1]];
      if (peace.who.some((w) => w.role === 'victor' && w.ref === `realm/${live.id}`)) continue;
      return `${R} never recovered from {war/${war.id}}, and came apart ${since}`;
    }
  }
  return `${R} came apart after ${age}`;
}

/** A realm falls: its parts go on under others, or under nobody. */
export function collapse(sim: Sim, live: LiveRealm, because: Cause[]): void {
  const r = sim.rng('collapse');
  const n = live.regions.length;
  const grand = live.rec.peakRegions >= REALM_TUNING.empire;
  const e = sim.emit('realm-falls', live.capitalRegion, fallWords(sim, live, because), {
    who: [
      ['fallen', `realm/${live.id}`],
      ...(lives(sim, live.ruler) ? ([['ruler', `person/${live.ruler}`]] as const) : []),
    ],
    because,
    effects: [{ what: 'ended', ref: `realm/${live.id}`, amount: n }],
    weight: 0.3 + Math.min(0.55, live.rec.peakRegions / 130),
  });
  if (live.ruler >= 0) earn(sim, live.ruler, 'the Last', e.id);
  const regions = [...live.regions];
  const parts: number[][] = [];
  // The parts: round the capital and round the greatest towns away from it.
  const seeds = [live.capitalRegion];
  const wanted = Math.min(5, 1 + Math.floor(n / 18));
  const ranked = regions
    .filter((i) => sim.people[i] > 250)
    .sort((a, b) => sim.people[b] - sim.people[a] || a - b);
  for (const i of ranked) {
    if (seeds.length >= wanted) break;
    const d = sim.ground.reach([i], 75);
    if (seeds.every((s) => d[s] === Infinity)) seeds.push(i);
  }
  const mine = new Set(regions);
  const costs = seeds.map((s) => sim.ground.reach([s], 260, (i) => mine.has(i)));
  seeds.forEach(() => parts.push([]));
  for (const i of regions) {
    let to = -1;
    costs.forEach((c, k) => {
      if (c[i] < Infinity && (to < 0 || c[i] < costs[to][i])) to = k;
    });
    if (to >= 0 && r.chance(0.86)) parts[to].push(i);
  }
  endRealm(sim, live, e.id);
  for (const i of regions) {
    sim.waste[i] = Math.min(1, sim.waste[i] + 0.12 + 0.2 * r.nextFloat());
    sim.people[i] *= 0.95;
    sim.strike(i, e.id, `{realm/${live.id}} had fallen`, grand ? 0.7 : 0.4);
  }
  const heirs: LiveRealm[] = [];
  parts.forEach((list, k) => {
    if (list.length === 0 || !r.chance(k === 0 ? 0.6 : 0.65)) return;
    const heir = list.some((i) => sim.seatOf(i) >= 0) ? pretender(sim, live) : null;
    const born = foundRealm(sim, {
      regions: list,
      from: live.id,
      government: list.length >= REALM_TUNING.crown && r.chance(0.6) ? 'kingdom' : 'chiefdom',
      because: [{ event: e.id, how: `{realm/${live.id}} was gone` }, ...(heir ? [heir.cause] : [])],
      ...(heir ? { founder: heir.person } : {}),
      text: (realm, who, place) => `Out of what was left, ${who} founded ${realm} at ${place}`,
      weight: 0.2,
    });
    if (born) heirs.push(born);
  });
  for (const a of heirs)
    for (const b of heirs)
      if (a.id < b.id) {
        const rel = sim.relation(a.id, b.id);
        rel.opinion = -0.15 - 0.3 * r.nextFloat();
        const first = r.chance(0.5);
        rel.claims.push({
          by: first ? a.id : b.id,
          region: first ? b.capitalRegion : a.capitalRegion,
          event: e.id,
          how: `{realm/${a.id}} and {realm/${b.id}} both claimed to follow {realm/${live.id}}`,
          kind: 'land',
          heirOf: live.id,
        });
      }
  // Neighbors feel a great fall: its people and its quarrels come over the border.
  if (grand)
    for (const id of live.neighbors.keys()) {
      if (!sim.isAlive(id)) continue;
      sim.realms[id].stress = Math.min(1, sim.realms[id].stress + 0.03);
      const how = `{realm/${live.id}}, the neighbor of {realm/${id}}, had fallen`;
      sim.strikeRealm(sim.realms[id], e.id, how, 0.15);
    }
}

// ---- Crowns ----

export function raiseCrowns(sim: Sim): void {
  const r = sim.rng('crowns');
  for (const live of sim.living) {
    const n = live.regions.length;
    const g = live.rec.government;
    const age = sim.year - live.rec.born;
    if (!lives(sim, live.ruler)) continue;
    const t = sim.cultures[live.rec.culture].rec.traits;
    if (g === 'chiefdom' && n >= REALM_TUNING.crown && age >= 25 && r.chance(0.14)) {
      const holy = sim.faiths.find(
        (f) =>
          f.rec.died < 0 && f.rec.id === live.rec.faith && sim.owner[f.rec.holySite] === live.id,
      );
      let to: Government = 'kingdom';
      if (holy && t.piety + t.zeal > 0.2) to = 'theocracy';
      else if (t.trade > 0.3 && sim.ground.isPort(sim.settlements[live.capital].site))
        to = 'league';
      crown(sim, live, to, holy ? holy.rec.id : -1);
    } else if (g !== 'empire' && n >= REALM_TUNING.empire && live.cohesion > 0.42 && r.chance(0.12))
      crown(sim, live, 'empire', -1);
  }
}

/** How a realm came to be great without a great victory. */
function grownFrom(sim: Sim, live: LiveRealm): string {
  const first = sim.events[live.rec.bornEvent].effects[0].amount ?? 1;
  let next = 0;
  for (const id of live.neighbors.keys()) next = Math.max(next, sim.realms[id].regions.length);
  return (
    (first < live.regions.length
      ? `it had grown from ${counted(first, 'district')}`
      : 'it had been great from its founding') +
    (next * 2 < live.regions.length ? ', and no neighbor was half its size' : '')
  );
}

function crown(sim: Sim, live: LiveRealm, to: Government, faith: number): void {
  const { rec } = live;
  const ruler = live.ruler;
  const t = title(to, sim.persons[ruler].rec.sex);
  // A victory makes an empire where it was a great one and people remember it.
  const last = [...live.conquered]
    .filter(([, x]) => x.n >= 8 && sim.year - sim.events[x.event].year <= 60)
    .sort((a, b) => b[1].n - a[1].n || a[0] - b[0])[0];
  const because: Cause[] =
    to === 'empire' && last
      ? [
          {
            event: last[1].event,
            how: `it had won ${counted(last[1].n, 'district')} from {realm/${last[0]}}`,
          },
        ]
      : to === 'theocracy'
        ? [
            {
              event: sim.faiths[faith].rec.bornEvent,
              how: `the holy place of the {faith/${faith}} lay in it`,
            },
          ]
        : to === 'league'
          ? [
              {
                fact: 'its towns lived by the harbor and wanted no chief between them and their trade',
              },
            ]
          : [
              {
                event: rec.bornEvent,
                how:
                  to === 'empire'
                    ? grownFrom(sim, live)
                    : `{realm/${live.id}} had grown to ${counted(live.regions.length, 'district')}`,
              },
            ];
  const text =
    to === 'league'
      ? `The towns of {realm/${live.id}} put away their chief and swore a league`
      : to === 'theocracy'
        ? `The temple took the rule of {realm/${live.id}}, with {person/${ruler}} as its first ${t}`
        : to === 'empire'
          ? `{person/${ruler}} was proclaimed ${t} of {realm/${live.id}}, over ${counted(live.regions.length, 'district')}`
          : `{person/${ruler}} was crowned the first ${t} of {realm/${live.id}}`;
  rec.government = to;
  const e = sim.emit(
    to === 'empire' ? 'empire-proclaimed' : 'crown-taken',
    live.capitalRegion,
    text,
    {
      who: [
        ['ruler', `person/${ruler}`],
        ['realm', `realm/${live.id}`],
      ],
      because,
      effects: [{ what: 'changed', ref: `realm/${live.id}`, text: to }],
      weight: to === 'empire' ? 0.7 : 0.18,
    },
  );
  nameRealm(sim, live, e.id);
  if (hereditary(to) && sim.persons[ruler].rec.dynasty < 0) {
    // An elected leader who takes a crown keeps it in the family.
    live.dynasty = makeDynasty(sim, ruler, e.id);
    for (const c of sim.persons[ruler].children) sim.persons[c].rec.dynasty = live.dynasty;
    rec.dynasties.push(live.dynasty);
    sim.dynasties[live.dynasty].realms.push(live.id);
  }
  const role = sim.persons[ruler].rec.roles.find((x) => x.to < 0 && x.ref === `realm/${live.id}`);
  if (role) {
    role.to = sim.year;
    sim.persons[ruler].rec.roles.push({ role: t, ref: `realm/${live.id}`, from: sim.year, to: -1 });
  }
  if (to === 'empire') earn(sim, ruler, 'the Great', e.id);
  live.cohesion += 0.08;
  surveyRealm(sim, live);
}

// ---- Neighbors: opinion, trade, marriage, alliance, homage ----

function sign(sim: Sim, kind: TreatyKind, a: number, b: number, event: number): number {
  const id = sim.treaties.length;
  sim.treaties.push({
    id,
    kind,
    parties: [a, b],
    start: sim.year,
    end: -1,
    startEvent: event,
    endEvent: -1,
  });
  return id;
}

export function endTreaty(sim: Sim, id: number, event: number): void {
  if (id < 0 || sim.treaties[id].end >= 0) return;
  sim.treaties[id].end = sim.year;
  sim.treaties[id].endEvent = event;
}

export const inForce = (sim: Sim, id: number): boolean => id >= 0 && sim.treaties[id].end < 0;

export function dealWithNeighbors(sim: Sim): void {
  const r = sim.rng('dealings');
  for (const a of [...sim.living])
    for (const [id] of a.neighbors) {
      const b = sim.realms[id];
      if (a.id > id || b.rec.died >= 0 || a.rec.died >= 0) continue;
      const rel = sim.relation(a.id, id);
      const atWar = [...a.wars].some((w) => b.wars.has(w) && opposed(sim, w, a.id, id));
      const kin = a.rec.culture === b.rec.culture;
      const faith = a.rec.faith === b.rec.faith;
      const ta = sim.cultures[a.rec.culture].rec.traits;
      const tb = sim.cultures[b.rec.culture].rec.traits;
      const base =
        (kin ? 0.2 : -0.08) +
        (faith ? 0.12 : -0.18 * (1 + Math.max(ta.zeal, tb.zeal))) +
        (inForce(sim, rel.trade) ? 0.22 : 0) +
        (inForce(sim, rel.alliance) ? 0.25 : 0) -
        0.22 * Math.min(2, landClaims(sim, rel).length) +
        (wedded(sim, a, b, rel) ? 0.12 : 0) -
        0.12 * Math.max(0, ta.martial, tb.martial) -
        0.12 * Math.max(0, ta.insularity + tb.insularity) +
        (a.overlord === id || b.overlord === a.id ? 0.05 : 0);
      rel.opinion = clamp(rel.opinion + (base - rel.opinion) * 0.1 + r.range(-0.07, 0.07), -1, 1);
      if (atWar) continue;
      if (!inForce(sim, rel.trade)) trade(sim, a, b, rel, r.nextFloat());
      if (inForce(sim, rel.alliance)) {
        // An oath that was not kept wears on the friendship until one side has had enough.
        const kept = !rel.grudge || rel.grudge.event < sim.treaties[rel.alliance].startEvent;
        if (rel.opinion < (kept ? -0.1 : 0.15)) breakAlliance(sim, a, b, rel);
      } else if (rel.opinion > 0.32 && r.chance(0.05)) ally(sim, a, b, rel);
      if (rel.opinion > 0.15 && r.chance(0.018)) marry(sim, a, b, rel);
    }
}

export function opposed(sim: Sim, war: number, a: number, b: number): boolean {
  const w = sim.wars[war];
  return (
    (w.attackers.includes(a) && w.defenders.includes(b)) ||
    (w.attackers.includes(b) && w.defenders.includes(a))
  );
}

/** What one realm sells another: what the other has not. Halls always want grain, and have none to give. */
function offer(sim: Sim, from: LiveRealm, to: LiveRealm): string | undefined {
  const halls = (x: LiveRealm): boolean =>
    DWELLS[sim.cultures[x.rec.culture].rec.people] === 'hall';
  const goods = halls(from) ? from.goods.filter((g) => g !== 'grain') : from.goods;
  if (halls(to) && goods.includes('grain')) return 'grain';
  return goods.find((g) => !to.goods.includes(g));
}

function trade(sim: Sim, a: LiveRealm, b: LiveRealm, rel: Relation, u: number): void {
  if (rel.opinion < -0.12) return;
  const gives = offer(sim, a, b);
  const takes = offer(sim, b, a);
  if (!gives || !takes) return;
  const ta = sim.cultures[a.rec.culture].rec.traits.trade;
  const tb = sim.cultures[b.rec.culture].rec.traits.trade;
  // Those whose ships or carts a work has brought to each other find a bargain sooner.
  const joined = sim.joined.size > 0 && joining(sim, a.id, b.id) !== null;
  if (u > 0.06 * (1 + 0.8 * (ta + tb)) * (joined ? 2 : 1)) return;
  const e = sim.emit(
    'trade',
    a.capitalRegion,
    tradeWords(sim, { a: `{realm/${a.id}}`, b: `{realm/${b.id}}`, gives, takes }),
    {
      who: [
        ['party', `realm/${a.id}`],
        ['party', `realm/${b.id}`],
      ],
      because: [
        ...broughtTogether(sim, a.id, b.id),
        {
          fact: `{realm/${a.id}} was rich in ${gives} and {realm/${b.id}} in ${takes}`,
        },
      ],
      effects: [],
      weight: 0.06,
    },
  );
  rel.trade = sign(sim, 'trade', a.id, b.id, e.id);
  sim.treaties[rel.trade].goods = [gives, takes];
  e.effects.push({ what: 'founded', ref: `treaty/${rel.trade}`, text: `${gives} for ${takes}` });
  a.stress = Math.max(0, a.stress - 0.02);
  b.stress = Math.max(0, b.stress - 0.02);
}

function ally(sim: Sim, a: LiveRealm, b: LiveRealm, rel: Relation): void {
  // Friends ally against someone both fear.
  let enemy = -1;
  const distrusts = (x: LiveRealm, id: number): boolean => {
    const known = sim.known(x.id, id);
    return (
      known !== undefined &&
      known.opinion < -0.05 &&
      !inForce(sim, known.alliance) &&
      x.overlord !== id &&
      !x.vassals.has(id)
    );
  };
  for (const [id] of a.neighbors)
    if (
      id !== b.id &&
      b.neighbors.has(id) &&
      sim.isAlive(id) &&
      distrusts(a, id) &&
      distrusts(b, id) &&
      (enemy < 0 || sim.realms[id].people > sim.realms[enemy].people)
    )
      enemy = id;
  const wed = wedded(sim, a, b, rel);
  if (enemy < 0 && !wed) return;
  const e = sim.emit(
    'alliance',
    a.capitalRegion,
    `{realm/${a.id}} and {realm/${b.id}} swore to stand together` +
      (enemy >= 0 ? ` against {realm/${enemy}}` : ''),
    {
      who: [
        ['party', `realm/${a.id}`],
        ['party', `realm/${b.id}`],
        ...(enemy >= 0 ? ([['feared', `realm/${enemy}`]] as const) : []),
      ],
      because: [
        ...(wed ? [{ event: wed.event, how: 'their houses were joined by marriage' }] : []),
        ...(enemy >= 0
          ? [{ fact: `both had {realm/${enemy}} on their borders and trusted it little` }]
          : []),
      ],
      effects: [],
      weight: 0.12,
    },
  );
  rel.alliance = sign(sim, 'alliance', a.id, b.id, e.id);
  e.effects.push({ what: 'founded', ref: `treaty/${rel.alliance}`, text: 'an alliance' });
}

/** The marriage that joins the houses of two realms, while both still rule. */
const wedded = (sim: Sim, a: LiveRealm, b: LiveRealm, rel: Relation): Claim | undefined =>
  a.dynasty >= 0 && b.dynasty >= 0 ? throneClaim(sim, rel, a, b.dynasty) : undefined;

function breakAlliance(sim: Sim, a: LiveRealm, b: LiveRealm, rel: Relation): void {
  const claim = landClaims(sim, rel).pop();
  const begun = sim.treaties[rel.alliance].startEvent;
  const grudge = rel.grudge && rel.grudge.event > begun ? rel.grudge : claim;
  const sworn = (x: LiveRealm): boolean => x.since < begun;
  const e = sim.emit(
    'alliance-ends',
    b.capitalRegion,
    `The alliance of {realm/${a.id}} and {realm/${b.id}} came to an end`,
    {
      who: [
        ['party', `realm/${a.id}`],
        ['party', `realm/${b.id}`],
      ],
      because: [
        ...(grudge ? [{ event: grudge.event, how: grudge.how }] : []),
        a.rec.faith !== b.rec.faith
          ? { event: begun, how: 'the two that had sworn did not pray alike' }
          : sworn(a) || sworn(b)
            ? { event: begun, how: `{realm/${a.id}} and {realm/${b.id}} had fallen out since` }
            : { event: begun, how: 'those who had sworn it were gone' },
      ],
      effects: [{ what: 'ended', ref: `treaty/${rel.alliance}`, text: 'the alliance' }],
      weight: 0.1,
    },
  );
  endTreaty(sim, rel.alliance, e.id);
}

function marry(sim: Sim, a: LiveRealm, b: LiveRealm, rel: Relation): void {
  if (!hereditary(a.rec.government) || !hereditary(b.rec.government)) return;
  if (!lives(sim, a.ruler) || !lives(sim, b.ruler) || a.dynasty === b.dynasty) return;
  const free = (p: number): boolean => {
    const x = sim.persons[p].rec;
    return x.spouse < 0 && sim.age(p) >= 17 && sim.age(p) <= 40;
  };
  const of = (live: LiveRealm): number[] =>
    [live.ruler, ...childrenOf(sim, live.ruler)].filter(free);
  for (const x of of(a))
    for (const y of of(b)) {
      const p = sim.persons[x].rec;
      const q = sim.persons[y].rec;
      if (p.sex === q.sex || akin(sim, x, y)) continue;
      const e = sim.emit(
        'marriage',
        b.capitalRegion,
        `{person/${x}} of {realm/${a.id}} married {person/${y}} of {realm/${b.id}}`,
        {
          who: [
            ['spouse', `person/${x}`],
            ['spouse', `person/${y}`],
            ['party', `realm/${a.id}`],
            ['party', `realm/${b.id}`],
          ],
          because: inForce(sim, rel.trade)
            ? [
                {
                  event: sim.treaties[rel.trade].startEvent,
                  how: 'the two realms had come to know each other by trade',
                },
              ]
            : [{ fact: 'both courts wished for quiet on that border' }],
          effects: [
            { what: 'changed', ref: `person/${x}`, text: 'married' },
            { what: 'changed', ref: `person/${y}`, text: 'married' },
          ],
          weight: 0.09,
        },
      );
      settleChildren(sim, x);
      settleChildren(sim, y);
      p.spouse = y;
      q.spouse = x;
      sim.persons[x].wed = sim.persons[y].wed = sim.year;
      rel.opinion = Math.min(1, rel.opinion + 0.25);
      rel.claims = rel.claims.filter((c) => c.kind !== 'throne');
      for (const [by, whose] of [
        [a, b],
        [b, a],
      ])
        rel.claims.push({
          by: by.id,
          region: whose.capitalRegion,
          event: e.id,
          how: `{person/${x}} and {person/${y}} had joined the two houses`,
          kind: 'throne',
          houses: [by.dynasty, whose.dynasty],
        });
      return;
    }
}

/** Whether two people share a parent or a grandparent, or one is the other's. */
function akin(sim: Sim, x: number, y: number): boolean {
  const line = (p: number): number[] => {
    const { parents } = sim.persons[p].rec;
    return [p, ...parents, ...parents.flatMap((q) => sim.persons[q].rec.parents)];
  };
  const of = line(y);
  return line(x).some((p) => of.includes(p));
}

/** Writes the samples of every living realm. */
export function sampleRealms(sim: Sim): void {
  if (sim.year % SAMPLE_YEARS !== 0) return;
  for (const live of sim.living)
    live.rec.samples.push({
      year: sim.year,
      regions: live.regions.length,
      people: Math.round(live.people),
      stress: Math.round(live.stress * 100) / 100,
      cohesion: Math.round(live.cohesion * 100) / 100,
    });
}
