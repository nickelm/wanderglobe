/** The people whose names are remembered: rulers, their heirs and spouses, commanders, prophets. */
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
  rec.name = sim.names.coin({
    entity: `person/${id}`,
    type: 'person',
    language: sim.tongue(o.culture),
    year: born,
    reason: { fact: `the name ${sex === 'f' ? 'she' : 'he'} was given as a child` },
    sex,
  }).id;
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
    knownChildren: false,
    ends: born + span,
  };
  sim.persons.push(live);
  for (const p of rec.parents) sim.persons[p].children.push(id);
  return live;
}

/** Still alive this year, by the span they were given and by no event that cut it short. */
export const lives = (sim: Sim, person: number): boolean =>
  person >= 0 && sim.persons[person].rec.died < 0 && sim.persons[person].ends > sim.year;

/** Their children who grew up; who they are is settled the first time it matters, two at most. */
export function childrenOf(sim: Sim, person: number): number[] {
  const p = sim.persons[person];
  const age = sim.year - p.rec.born;
  if (!p.knownChildren && age >= 18) {
    p.knownChildren = true;
    const r = sim.rng('children');
    const fertile = Math.min(age, 44) - 18;
    const count = r.chance(Math.min(0.86, fertile / 14)) ? (r.chance(0.45) ? 2 : 1) : 0;
    const ages = Array.from(
      { length: count },
      () => r.int(Math.max(1, fertile + 1)) + age - 18 - fertile,
    )
      .map((a) => Math.max(0, a))
      .sort((a, b) => b - a);
    const spouse = p.rec.spouse;
    for (const a of ages) {
      const both = spouse >= 0 && sim.year - a - sim.persons[spouse].rec.born >= 17;
      makePerson(sim, {
        culture: p.rec.culture,
        age: a,
        dynasty: p.rec.dynasty,
        parents: both ? [person, spouse] : [person],
      });
    }
  }
  return p.children.filter((c) => lives(sim, c));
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

/** Closes the lives of those who are not remembered to have died of anything but age. */
export function closePersons(sim: Sim): void {
  for (const p of sim.persons) {
    if (p.rec.died >= 0 || p.ends > sim.year) continue;
    p.rec.died = p.ends;
    p.rec.death = 'of age';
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
