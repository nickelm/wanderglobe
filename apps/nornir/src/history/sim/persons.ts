/** The people whose names are remembered: rulers, their heirs and spouses, commanders, prophets. */
import type { Name } from '../../naming/types';
import type { Government, Person } from '../record/types';
import type { LivePerson, LiveRealm, Sim } from './state';

export interface NewPerson {
  culture: number;
  age: number;
  sex?: 'f' | 'm';
  dynasty?: number;
  parents?: number[];
  /** Least gift for war, for a commander. */
  martial?: number;
  /** People told of beside them, whose names they do not share. */
  beside?: number[];
}

export function makePerson(sim: Sim, o: NewPerson): LivePerson {
  const r = sim.rng('persons');
  const id = sim.persons.length;
  const sex = o.sex ?? (r.chance(0.5) ? 'f' : 'm');
  const born = sim.year - o.age;
  // How long they have to live is settled at birth: most who grow up reach sixty or so.
  const span = Math.max(o.age + 1 + r.int(12), Math.round(22 + 60 * Math.sqrt(r.nextFloat())));
  const rec: Person = {
    id,
    name: 0,
    sex,
    culture: o.culture,
    born,
    died: -1,
    deathEvent: -1,
    death: '',
    dynasty: o.dynasty ?? -1,
    parents: o.parents ?? [],
    spouse: -1,
    roles: [],
  };
  const people = sim.cultures[o.culture].rec;
  const coin = (): Name =>
    sim.names.coin({
      entity: `person/${id}`,
      type: 'person',
      language: sim.tongue(o.culture),
      year: born,
      reason: { fact: `the name ${sex === 'f' ? 'she' : 'he'} was given as a child` },
      sex,
    });
  let name = coin();
  // No child is called what a parent is, and nobody what the ruler they follow was: a reader could
  // not tell the two apart.
  const near = [...rec.parents, ...(o.beside ?? [])];
  const same = (p: number): boolean => sim.names.names[sim.persons[p].rec.name].text === name.text;
  for (let k = 0; k < 4 && near.some(same); k++) name = coin();
  rec.name = name.id;
  // A person is called by the name they were given, however speech changes round them.
  sim.names.freeze(rec.name, born);
  const live: LivePerson = {
    rec,
    conqueror: false,
    martial: Math.max(
      o.martial ?? 0,
      Math.min(1, Math.max(0, r.nextFloat() + people.traits.martial * 0.2)),
    ),
    craft: r.nextFloat(),
    piety: Math.min(1, Math.max(0, r.nextFloat() + people.traits.piety * 0.25)),
    children: [],
    wanted: -1,
    settled: born + 17,
    wed: -1,
    ends: born + span,
  };
  sim.persons.push(live);
  for (const p of rec.parents) sim.persons[p].children.push(id);
  return live;
}

/** Still alive this year, by the span they were given and by no event that cut it short. */
export const lives = (sim: Sim, person: number): boolean =>
  person >= 0 && sim.persons[person].rec.died < 0 && sim.persons[person].ends > sim.year;

/** The last year someone lived, or will. */
const lastYear = (p: LivePerson): number => (p.rec.died >= 0 ? p.rec.died : p.ends);

/**
 * Settles whose children were born up to this year, or to their death: year by year from where it
 * was last settled, so that a match made late still has its children. A couple's are settled for
 * both at once.
 */
export function settleChildren(sim: Sim, person: number): void {
  const r = sim.rng('children');
  const p = sim.persons[person];
  const want = (x: LivePerson): number =>
    x.wanted >= 0 ? x.wanted : (x.wanted = r.chance(0.12) ? 0 : r.chance(0.45) ? 2 : 1);
  const until = Math.min(sim.year, lastYear(p));
  for (let y = p.settled + 1; y <= until; y++) {
    const s =
      p.rec.spouse >= 0 && y > p.wed && y <= lastYear(sim.persons[p.rec.spouse])
        ? sim.persons[p.rec.spouse]
        : null;
    if (p.children.length >= Math.max(want(p), s ? want(s) : 0)) continue;
    const fertile = (x: LivePerson): boolean => {
      const age = y - x.rec.born;
      return age >= 18 && age <= (s && x.rec.sex === 'm' ? 58 : 44);
    };
    if (!fertile(p) || (s && !fertile(s)) || !r.chance(0.13)) continue;
    // The child is of the house that rules, where one parent does.
    const rules = (x: LivePerson): boolean => sim.living.some((l) => l.ruler === x.rec.id);
    const house = s && rules(s) && !rules(p) ? s : p;
    // A house told as ended had nobody left: what was not yet settled then did not happen.
    if (house.rec.dynasty >= 0 && sim.dynasties[house.rec.dynasty].died >= 0) continue;
    makePerson(sim, {
      culture: house.rec.culture,
      age: sim.year - y,
      dynasty: house.rec.dynasty,
      parents: s ? [person, s.rec.id] : [person],
    });
  }
  p.settled = Math.max(p.settled, until);
  if (p.rec.spouse >= 0) {
    const s = sim.persons[p.rec.spouse];
    s.settled = Math.max(s.settled, Math.min(until, lastYear(s)));
  }
}

/** Their children who live, the eldest first; two at most for most. */
export function childrenOf(sim: Sim, person: number): number[] {
  settleChildren(sim, person);
  return sim.persons[person].children
    .filter((c) => lives(sim, c))
    .sort((a, b) => sim.persons[a].rec.born - sim.persons[b].rec.born || a - b);
}

const alive = new WeakMap<Sim, { ids: number[]; seen: number; year: number }>();
/** Whoever may still be alive, in the order they were made: the dead are dropped once a generation. */
function livingOf(sim: Sim): readonly number[] {
  let x = alive.get(sim);
  if (!x) alive.set(sim, (x = { ids: [], seen: 0, year: 0 }));
  for (; x.seen < sim.persons.length; x.seen++) x.ids.push(x.seen);
  if (sim.year - x.year >= 20) {
    x.ids = x.ids.filter((id) => lives(sim, id));
    x.year = sim.year;
  }
  return x.ids;
}

/** Living kin of the same house, the nearest first, and what each is to them. */
export function kinOf(sim: Sim, person: number): { person: number; word: string }[] {
  const of = sim.persons[person].rec;
  if (of.dynasty < 0) return [];
  const parents = (x: number): number[] => sim.persons[x].rec.parents;
  const meet = (a: readonly number[], b: readonly number[]): boolean =>
    a.some((x) => b.includes(x));
  const found: { person: number; word: string; near: number }[] = [];
  for (const x of livingOf(sim)) {
    const { rec } = sim.persons[x];
    if (rec.dynasty !== of.dynasty || rec.id === person || !lives(sim, rec.id)) continue;
    const f = rec.sex === 'f';
    const above = rec.parents.flatMap(parents);
    const [near, word] = rec.parents.includes(person)
      ? [0, f ? 'daughter' : 'son']
      : above.includes(person)
        ? [1, f ? 'granddaughter' : 'grandson']
        : meet(rec.parents, of.parents)
          ? [2, f ? 'sister' : 'brother']
          : meet(above, of.parents)
            ? [3, f ? 'niece' : 'nephew']
            : meet(rec.parents, of.parents.flatMap(parents))
              ? [4, f ? 'aunt' : 'uncle']
              : [5, f ? 'kinswoman' : 'kinsman'];
    found.push({ person: rec.id, word, near });
  }
  return found.sort(
    (a, b) =>
      a.near - b.near ||
      sim.persons[a.person].rec.born - sim.persons[b.person].rec.born ||
      a.person - b.person,
  );
}

export function title(government: Government, sex: 'f' | 'm'): string {
  switch (government) {
    case 'chiefdom':
      return 'chief';
    case 'kingdom':
      return sex === 'f' ? 'queen' : 'king';
    case 'league':
      return 'speaker';
    case 'theocracy':
      return sex === 'f' ? 'high priestess' : 'high priest';
    case 'empire':
      return sex === 'f' ? 'empress' : 'emperor';
  }
}

/** Ends a life by an event. Whoever rules next is the caller's business. */
export function die(sim: Sim, person: number, event: number, death: string): void {
  const p = sim.persons[person].rec;
  p.died = sim.year;
  p.deathEvent = event;
  p.death = death;
  for (const r of p.roles) if (r.to < 0) r.to = sim.year;
}

/** An epithet is earned once, by a deed the record holds. */
export function earn(sim: Sim, person: number, text: string, event: number): void {
  const p = sim.persons[person].rec;
  if (!p.epithet) p.epithet = { text, event };
}

export function takeOffice(sim: Sim, realm: LiveRealm, person: number): void {
  realm.ruler = person;
  realm.dynasty = sim.persons[person].rec.dynasty;
  realm.rec.rulers.push({ person, from: sim.year, to: -1 });
  const p = sim.persons[person].rec;
  p.roles.push({
    role: title(realm.rec.government, p.sex),
    ref: `realm/${realm.id}`,
    from: sim.year,
    to: -1,
  });
  if (realm.dynasty >= 0) {
    if (!realm.rec.dynasties.includes(realm.dynasty)) realm.rec.dynasties.push(realm.dynasty);
    const d = sim.dynasties[realm.dynasty];
    if (!d.realms.includes(realm.id)) d.realms.push(realm.id);
  }
}

export function leaveOffice(sim: Sim, realm: LiveRealm): void {
  const last = realm.rec.rulers[realm.rec.rulers.length - 1];
  if (last && last.to < 0) last.to = sim.year;
  if (realm.ruler >= 0)
    for (const r of sim.persons[realm.ruler].rec.roles)
      if (r.to < 0 && r.ref === `realm/${realm.id}`) r.to = sim.year;
  realm.ruler = -1;
  endRegency(sim, realm);
}

/** Someone grown rules for a child until the child is `GROWN`. */
export const GROWN = 16;
export function beginRegency(sim: Sim, realm: LiveRealm, regent: number): void {
  realm.regent = regent;
  sim.persons[regent].rec.roles.push({
    role: 'regent',
    ref: `realm/${realm.id}`,
    from: sim.year,
    to: -1,
  });
}

export function endRegency(sim: Sim, realm: LiveRealm): void {
  if (realm.regent < 0) return;
  for (const r of sim.persons[realm.regent].rec.roles)
    if (r.to < 0 && r.role === 'regent' && r.ref === `realm/${realm.id}`)
      r.to = Math.min(sim.year, lastYear(sim.persons[realm.regent]));
  realm.regent = -1;
}

export function makeDynasty(sim: Sim, founder: number, event: number): number {
  const p = sim.persons[founder].rec;
  if (p.dynasty >= 0) return p.dynasty;
  const id = sim.dynasties.length;
  sim.dynasties.push({
    id,
    name: sim.names.coin({
      entity: `dynasty/${id}`,
      type: 'dynasty',
      language: sim.tongue(p.culture),
      year: sim.year,
      reason: { event },
      after: p.name,
    }).id,
    founder,
    realms: [],
    born: sim.year,
    died: -1,
  });
  p.dynasty = id;
  return id;
}

/**
 * What took someone nobody killed: age from `OLD` on, before that one of the common deaths. `how`
 * follows "died", `why` completes "because …".
 */
export const OLD = 58;
export function deathOf(sim: Sim, person: number, harbor: number): { how: string; why: string } {
  const p = sim.persons[person].rec;
  const age = sim.year - p.born;
  const x = `{person/${person}}`;
  if (age >= OLD) return { how: 'of age', why: `${x} was old` };
  const r = sim.rng('deaths');
  const ways: { how: string; why: string }[] = [
    { how: 'of a fever', why: `a fever had come over ${x} and did not break` },
    { how: 'of a wasting sickness', why: `no healer could name what ailed ${x}` },
    { how: 'in a fire', why: `the hall had caught fire while ${x} slept` },
  ];
  if (age >= 12)
    ways.push(
      { how: 'of a fall from a horse', why: `the horse of ${x} had stumbled` },
      { how: 'on a hunt', why: `the quarry had turned on ${x}` },
    );
  if (age >= 12 && harbor > 0.3)
    ways.push({ how: 'at sea', why: `a squall had caught the boat ${x} was in` });
  if (p.sex === 'f' && age >= 18 && age < 44) {
    const birth = { how: 'in childbirth', why: `the birth had gone badly, and the child died too` };
    ways.push(birth, birth);
  }
  return r.pick(ways);
}

/** Closes the lives of those who are not remembered to have died of anything but age. */
export function closePersons(sim: Sim): void {
  for (const p of sim.persons) {
    if (p.rec.died >= 0 || p.ends > sim.year) continue;
    p.rec.died = p.ends;
    p.rec.death = p.ends - p.rec.born >= OLD ? 'of age' : '';
    for (const r of p.rec.roles) if (r.to < 0) r.to = p.ends;
  }
  const rules = new Set(sim.living.map((r) => r.dynasty));
  for (const d of sim.dynasties) {
    if (d.died >= 0 || rules.has(d.id)) continue;
    let last = d.born;
    for (const realm of d.realms)
      for (const x of sim.realms[realm].rec.rulers)
        if (sim.persons[x.person].rec.dynasty === d.id) last = Math.max(last, x.to);
    d.died = last;
  }
}
