/**
 * What must hold of every record, whatever happened in it: nobody acts after death, no realm after
 * its fall, every event has its causes and every ruin one that leads back to the land or the
 * sundering, every name means something, and no reference points nowhere. `checkRecord` returns
 * what is wrong, in words; an empty list is a sound record.
 */
import { wayOf } from '../record/kinds';
import type { Way } from '../record/kinds';
import { Chronicle } from '../chronicle/chronicle';
import { splitRef } from '../chronicle/prose';
import { burialForm } from '../sim/burials';
import { DAM_MOST } from '../sim/workSites';
import { UNDER_KINDS } from '../snapshot/format';
import type { Name } from '../../naming/types';
import type { EntityRef, HistoryEvent, HistoryRecord } from '../record/types';
import { RegionMap, settlementStateAt } from '../record/timeline';
import { checkDepths } from './depths';

/** Roles that speak of someone who is already dead or something already gone. */
const PAST_PERSON = new Set(['predecessor', 'buried']);
/** Kinds that need no cause but the sundering itself. */
const LEAST_CAUSES = 1;

export function checkRecord(record: HistoryRecord, most = 50): string[] {
  const wrong: string[] = [];
  const say = (text: string): void => {
    if (wrong.length < most) wrong.push(text);
  };
  const chronicle = new Chronicle(record);
  const { events, persons, realms, settlements, cultures, faiths, names } = record;

  // ---- Events ----
  /** The state of each settlement as the events pass. */
  const stateAt = settlements.map((s) => new Map(s.states.map((x) => [x.event, x.state])));
  const ruined = new Uint8Array(settlements.length);
  let last = record.startYear;
  events.forEach((e, i) => {
    const at = `event ${i} (${e.kind}, ${e.year})`;
    if (e.id !== i) say(`${at} has id ${e.id}`);
    if (e.year < last || e.year > record.endYear) say(`${at} is out of order after ${last}`);
    last = e.year;
    if (e.because.length < LEAST_CAUSES) say(`${at} has no cause`);
    for (const c of e.because) {
      if ('fact' in c) {
        if (!c.fact) say(`${at} has an empty fact for a cause`);
        refs(c.fact).forEach((r) => chronicle.exists(r) || say(`${at}: cause names ${r}`));
      } else {
        if (!(c.event >= 0 && c.event < i)) say(`${at} is caused by event ${c.event}`);
        else if (!events[c.event].led.includes(i))
          say(`event ${c.event} does not know it led to ${i}`);
        if (!c.how) say(`${at} does not say how event ${c.event} caused it`);
        refs(c.how).forEach((r) => chronicle.exists(r) || say(`${at}: cause names ${r}`));
      }
    }
    for (const l of e.led)
      if (!(l > i && l < events.length)) say(`${at} led to event ${l}`);
      else if (!events[l].because.some((c) => 'event' in c && c.event === i))
        say(`event ${l} does not name ${i} as its cause`);
    if (!e.text || /undefined|NaN|\{\D+\/-/.test(e.text)) say(`${at} reads "${e.text}"`);
    for (const r of [...refs(e.text), ...e.effects.map((x) => x.ref)])
      if (!chronicle.exists(r)) say(`${at} names ${r}, which is not there`);
    for (const w of e.who) checkRole(e, w.role, w.ref, at);
    if (e.settlement !== undefined && settlements[e.settlement].region !== e.region)
      say(`${at} is not where settlement ${e.settlement} is`);
    e.effects.forEach((x) => {
      const [kind, id] = splitRef(x.ref);
      if (kind === 'settlement') {
        const state = stateAt[id].get(i);
        if (state) ruined[id] = state === 'ruined' ? 1 : 0;
      }
    });
  });

  function checkRole(e: HistoryEvent, role: string, ref: EntityRef, at: string): void {
    if (!chronicle.exists(ref)) return say(`${at}: ${role} is ${ref}, which is not there`);
    const [kind, id] = splitRef(ref);
    if (kind === 'person') {
      const p = persons[id];
      if (p.born > e.year) say(`${at}: ${role} ${ref} is born in ${p.born}`);
      const dead =
        p.died >= 0 &&
        (p.died < e.year || (p.died === e.year && p.deathEvent >= 0 && p.deathEvent < e.id));
      if (dead && !PAST_PERSON.has(role)) say(`${at}: ${role} ${ref} died in ${p.died}`);
    } else if (kind === 'realm') {
      const r = realms[id];
      if (r.born > e.year) say(`${at}: ${role} ${ref} is founded in ${r.born}`);
      if (r.died >= 0 && (r.died < e.year || r.endEvent < e.id))
        say(`${at}: ${role} ${ref} ended in ${r.died}`);
    } else if (kind === 'culture' || kind === 'faith') {
      const x = kind === 'culture' ? cultures[id] : faiths[id];
      if (x.born > e.year || (x.died >= 0 && x.died < e.year))
        say(`${at}: ${role} ${ref} lived ${x.born} to ${x.died}`);
    } else if (kind === 'settlement') {
      if (settlements[id].founded > e.year)
        say(`${at}: ${ref} is founded in ${settlements[id].founded}`);
      if (ruined[id] && !stateAt[id].has(e.id)) say(`${at}: ${role} ${ref} is a ruin`);
    }
  }

  // ---- Lives, reigns and wars ----
  for (const p of persons) {
    const at = `person ${p.id}`;
    if (p.died >= 0 && p.died < p.born) say(`${at} dies before birth`);
    if (p.died < 0 && record.endYear - p.born > 100) say(`${at} is ${record.endYear - p.born}`);
    for (const x of p.parents)
      if (persons[x].born > p.born - 14)
        say(`${at} is a child of ${x}, who was ${p.born - persons[x].born}`);
    for (const r of p.roles)
      if (p.died >= 0 && r.to > p.died) say(`${at} is ${r.role} after death`);
  }
  for (const r of realms) {
    const at = `realm ${r.id}`;
    if (r.rulers.length === 0) say(`${at} never had a ruler`);
    r.rulers.forEach((x, k) => {
      const p = persons[x.person];
      if (p.died >= 0 && (x.to < 0 || x.to > p.died)) say(`${at}: ruler ${x.person} rules dead`);
      if (k > 0 && r.rulers[k - 1].to !== x.from) say(`${at} has a gap or overlap at ruler ${k}`);
    });
    if (r.died >= 0 && r.rulers[r.rulers.length - 1].to !== r.died)
      say(`${at} is outlived by its rule or outlives it`);
    if (r.died >= 0 !== r.endEvent >= 0) say(`${at} has an end without an event`);
  }
  for (const w of record.wars) {
    const at = `war ${w.id}`;
    if (w.events.length < 1) say(`${at} has no events`);
    if (w.end >= 0 && (w.end < w.start || !w.outcome)) say(`${at} has no proper end`);
    for (const x of [...w.attackers, ...w.defenders])
      if (realms[x].born > w.start || (realms[x].died >= 0 && realms[x].died < w.start))
        say(`${at} is fought by realm ${x}, which was not there`);
    if (w.attackers.some((x) => w.defenders.includes(x))) say(`${at} has a realm on both sides`);
  }
  for (const s of settlements) {
    const at = `settlement ${s.id}`;
    if (s.states[0]?.year !== s.founded) say(`${at} has no founding`);
    s.states.forEach((x) => {
      if (events[x.event].region !== s.region && events[x.event].region >= 0)
        say(`${at} changes by event ${x.event}, which is elsewhere`);
    });
  }

  // ---- The maps ----
  const maps = { owner: realms, culture: cultures, faith: faiths } as const;
  const { below } = record.regions;
  for (const [key, log] of (['owner', 'culture', 'faith'] as const).flatMap(
    (k) => [[k, record.regions[k]], [k, below[k]]] as const, // prettier-ignore
  )) {
    const now = new Int16Array(record.regions.capacity.length).fill(-1);
    for (let i = 0; i < log.year.length; i++) {
      const v = log.value[i];
      if (events[log.event[i]]?.year > log.year[i])
        say(`${key} change ${i} comes before its event`);
      if (v >= 0) {
        const x: { born: number; died: number } = maps[key][v];
        if (x.born > log.year[i] || (x.died >= 0 && x.died < log.year[i]))
          say(`${key} change ${i} in ${log.year[i]} goes to ${v}, gone in ${x.died}`);
      }
      now[log.region[i]] = v;
    }
    now.forEach((v, r) => {
      if (v >= 0 && maps[key][v].died >= 0)
        say(`region ${r} is still under ${key} ${v}, which is gone`);
    });
  }

  // ---- Traces ----
  const cause: Partial<Record<string, readonly string[]>> = {
    ruin: ['settlement-abandoned', 'settlement-sacked', 'hall-falls'],
    battlefield: ['battle'],
    villa: ['estate-built', 'estate-left', 'realm-falls'],
    aqueduct: [
      'aqueduct-built',
      'aqueduct-lost',
      'aqueduct-mended',
      'settlement-abandoned',
      'settlement-sacked',
    ],
    scar: ['shard-fall', 'corruption'],
  };
  for (const t of record.traces) {
    const at = `trace ${t.id} (${t.kind})`;
    const e = events[t.cause];
    if (!e || !events[t.origin]) {
      say(`${at} has no cause`);
      continue;
    }
    if (cause[t.kind] && !cause[t.kind]!.includes(e.kind)) say(`${at} is caused by a ${e.kind}`);
    if (!chronicle.isRooted(t.cause)) say(`${at} has a cause without a root`);
    if (t.left >= 0 && t.left < t.made) say(`${at} is left before it is made`);
    if (t.left < 0 && t.state !== 'standing') say(`${at} is kept, and ${t.state}`);
    if (t.age < 0 || t.age > record.endYear) say(`${at} is ${t.age} years old`);
    const size = t.dir[0] * t.dir[0] + t.dir[1] * t.dir[1] + t.dir[2] * t.dir[2];
    if (Math.abs(size - 1) > 1e-3) say(`${at} is not on the ground`);
    refs(t.text).forEach((r) => chronicle.exists(r) || say(`${at} names ${r}`));
  }
  for (const s of settlements)
    if (s.states[s.states.length - 1].state === 'ruined') {
      const c = s.states[s.states.length - 1].event;
      if (!chronicle.isRooted(c)) say(`the ruin of settlement ${s.id} has no root`);
    }

  // ---- Names ----
  names.forEach((n, i) => {
    if (n.id !== i) say(`name ${i} has id ${n.id}`);
    for (const why of nameFaults(n)) say(`name ${i} "${n.text}" of ${n.entity} ${why}`);
    if ('event' in n.reason && !events[n.reason.event]) say(`name ${i} is given by no event`);
  });
  const need = (what: string, id: number): void => {
    if (!names[id]) say(`${what} has no name`);
  };
  need('the god', record.god);
  for (const s of settlements) s.names.forEach((n) => need(`settlement ${s.id}`, n.name));
  for (const r of realms) {
    if (r.names.length === 0) say(`realm ${r.id} has no name`);
    r.names.forEach((n) => need(`realm ${r.id}`, n.name));
  }
  for (const [what, list] of Object.entries({
    shard: record.shards,
    culture: cultures,
    faith: faiths,
    dynasty: record.dynasties,
    person: persons,
    war: record.wars,
    faction: record.factions,
    trace: record.traces,
    age: record.ages,
  }))
    list.forEach((x: { name: number }, i: number) => need(`${what} ${i}`, x.name));
  for (const c of record.caves) c.names.forEach((n) => need(`cave ${c.cave}`, n.name));
  for (const f of record.features) f.names.forEach((n) => need(`feature ${f.feature}`, n.name));

  // ---- Deeds and factions ----
  for (const d of record.deeds) {
    const e = events[d.event];
    if (e?.kind !== 'deed' || e.year !== d.year || e.region !== d.region)
      say(`deed ${d.id} is no deed`);
    if (d.company < 1 || d.levels[0] < 1 || d.levels[1] < d.levels[0])
      say(`deed ${d.id} fits nobody`);
    refs(d.what).forEach((r) => chronicle.exists(r) || say(`deed ${d.id} names ${r}`));
  }
  const held = new Set<number>();
  for (const f of record.factions)
    for (const r of f.regions) {
      if (held.has(r)) say(`region ${r} is in two factions`);
      held.add(r);
    }
  for (const f of record.factions) {
    if (f.base && cultures[f.culture].base !== f.base)
      say(`faction ${f.id} is of the ${f.base} realm and led by another people`);
    if (f.base && record.factions.some((x) => x !== f && x.base === f.base))
      say(`there are two ${f.base} realms`);
    for (const a of f.attitudes)
      if (
        (a.stance === 'hostile') !==
        (f.base !== null && record.factions[a.faction].base !== null)
      )
        say(`factions ${f.id} and ${a.faction} are ${a.stance}`);
  }
  // ---- Schools, sanctuaries and starts ----
  const standing = (id: number): boolean =>
    settlements[id]?.states[settlements[id].states.length - 1].state !== 'ruined';
  if (record.schools.length !== record.shards.length) say('a shard has no school');
  const homes = new Set<number>();
  record.schools.forEach((x, k) => {
    if (x.shard !== k) say(`school ${k} is of shard ${x.shard}`);
    if (x.strength[record.shards[k].region] !== 255) say(`school ${k} is not whole at its shard`);
    for (const i of x.home) {
      if (homes.has(i)) say(`region ${i} is the home of two schools`);
      homes.add(i);
      if (record.schools.some((y) => y !== x && y.strength[i] > x.strength[i] + 1))
        say(`another school is stronger than ${k} in its home, region ${i}`);
    }
  });
  for (const h of record.hybrids) {
    const [a, b] = h.parents.map((k) => record.schools[k]);
    if (h.regions.some((i) => a.strength[i] < 127 || b.strength[i] < 127))
      say(`hybrid ${h.id} grows where a parent is weak`);
    need(`hybrid ${h.id}`, h.name);
  }
  for (const f of record.factions) {
    if (f.sanctuary) {
      const s = settlements[f.sanctuary.settlement];
      if (!s || !standing(s.id) || !f.regions.includes(s.region))
        say(`the sanctuary of faction ${f.id} is no town of theirs`);
      refs(f.sanctuary.because).forEach(
        (r) => chronicle.exists(r) || say(`the sanctuary of faction ${f.id} names ${r}`),
      );
    }
    for (const c of f.starts) {
      const s = settlements[c.settlement];
      if (!s || !standing(s.id) || s.region !== c.region || !f.regions.includes(c.region))
        say(`a start of faction ${f.id} is no village of theirs`);
    }
  }
  // ---- Heirlooms ----
  for (const h of record.heirlooms) {
    const at = `heirloom ${h.id}`;
    need(at, h.name);
    const e = events[h.event];
    const p = record.persons[h.bearer];
    if (!e?.who.some((w) => w.ref === `person/${h.bearer}`))
      say(`${at} was at no event of its bearer`);
    else if (e.year < p.born || (p.died >= 0 && e.year > p.died))
      say(`${at} was borne in ${e.year}, outside the life of person ${h.bearer}`);
    if (p?.culture !== h.culture) say(`${at} is of another people than its bearer`);
    if (names[h.name]?.year !== e?.year) say(`${at} was not named in the year of its event`);
    refs(h.because).forEach((r) => chronicle.exists(r) || say(`${at} names ${r}`));
  }
  // ---- Roads of today ----
  for (const t of record.traces)
    if (t.edit.call === 'addRoad' && t.left < 0)
      for (const id of t.edit.ends)
        if (settlements[id].states[settlements[id].states.length - 1].state === 'ruined')
          say(`road ${t.id} is walked to this day and leads to ruined settlement ${id}`);
  // ---- Faiths, crafts, factions' reasons and deeds that went badly ----
  for (const f of faiths) {
    const at = `faith ${f.id}`;
    if (f.parent >= 0 && faiths[f.parent].tenets[0] === f.tenets[0])
      say(`${at} teaches what its parent taught`);
    if (
      f.died >= 0 &&
      !events.some(
        (e) =>
          e.year === f.died &&
          e.effects.some((x) => x.what === 'ended' && x.ref === `faith/${f.id}`),
      )
    )
      say(`${at} ends in ${f.died} without an event`);
  }
  for (const c of cultures)
    c.crafts.forEach((x, k) => {
      if (events[x.event]?.kind !== 'craft' || events[x.event].year !== x.year)
        say(`culture ${c.id} learned ${x.craft} by no event`);
      if (c.crafts.findIndex((y) => y.craft === x.craft) !== k)
        say(`culture ${c.id} learned ${x.craft} twice`);
    });
  const patrons = new Set(record.factions.map((f) => f.shard));
  if (patrons.size < Math.min(record.factions.length, record.shards.length))
    say('two factions share a patron while a shard has none');
  for (const f of record.factions)
    for (const a of f.attitudes)
      if ((Math.abs(a.score) > 0.05 || a.stance === 'hostile') && /know little/.test(a.because))
        say(`factions ${f.id} and ${a.faction} are ${a.stance} at ${a.score} for no reason`);
  for (const d of record.deeds)
    if (!(d.fallen >= 0 && d.fallen <= d.company)) say(`deed ${d.id} lost ${d.fallen}`);
  for (const e of events)
    if ((e.kind === 'deed' || e.kind === 'cult' || e.kind === 'craft') && e.effects.length === 0)
      say(`event ${e.id} (${e.kind}) changed nothing`);
  checkHouses(record, say);
  checkRealms(record, say);
  checkLand(record, say);
  checkUnder(record, say);
  checkBelow(record, say);
  checkHalls(record, say);
  checkDepths(record, say);
  checkCrowns(record, say);

  checkReasons(record, say);
  checkWorks(record, say);
  checkChanges(record, say);
  checkTreasures(record, say);
  checkRiddles(record, say);
  return wrong;
}

/** Kin and houses: who can be whose child or spouse, and when a house is gone. */
function checkHouses(record: HistoryRecord, say: (text: string) => void): void {
  const { events, persons, dynasties } = record;
  const goneBy = (p: number, year: number): boolean =>
    persons[p].died >= 0 && persons[p].died < year;
  for (const p of persons) {
    for (const x of p.parents)
      if (goneBy(x, p.born)) say(`person ${p.id} is born after the death of ${x}`);
    if (p.spouse >= 0 && persons[p.spouse].spouse !== p.id) say(`person ${p.id} is wed alone`);
    if (p.spouse >= 0 && p.parents.some((x) => persons[p.spouse].parents.includes(x)))
      say(`person ${p.id} is wed to a child of the same parent`);
    if (p.death === 'of age' && p.died - p.born < 58)
      say(`person ${p.id} died of age at ${p.died - p.born}`);
  }
  // A house has ended when nobody of it lives.
  const ended = new Map<number, number>();
  for (const e of events)
    if (e.kind === 'dynasty-ends')
      for (const x of e.effects)
        if (x.what === 'ended') ended.set(Number(x.ref.slice('dynasty/'.length)), e.year);
  for (const p of persons) {
    const year = ended.get(p.dynasty);
    if (year !== undefined && !(p.died >= 0 && p.died <= year))
      say(`person ${p.id} outlives dynasty ${p.dynasty}, which ended in ${year}`);
  }
  for (const [d, year] of ended)
    if (dynasties[d].died !== year) say(`dynasty ${d} ended in ${year} and died otherwise`);
}

/** Wars and treaties say what the maps say, and change something. */
function checkRealms(record: HistoryRecord, say: (text: string) => void): void {
  const { events, wars, regions } = record;
  const CHANGES = new Set([
    'war-begins',
    'war-ends',
    'trade',
    'alliance',
    'alliance-ends',
    'marriage',
  ]);
  /** Every realm that has held each region, and since when. */
  const held = new Map<number, number>();
  regions.owner.region.forEach((r, i) => {
    const key = r * 32768 + regions.owner.value[i];
    if (regions.owner.value[i] >= 0 && !held.has(key)) held.set(key, regions.owner.year[i]);
  });
  const names = (e: HistoryEvent, role: string, ref: EntityRef): boolean =>
    e.who.some((w) => w.role === role && w.ref === ref);
  for (const e of events) {
    const at = `event ${e.id} (${e.kind}, ${e.year})`;
    if (CHANGES.has(e.kind) && e.effects.length === 0) say(`${at} changes nothing`);
    for (const c of e.because) {
      if (!('event' in c)) continue;
      const cause = events[c.event];
      const near = /^(\{realm\/\d+\}), the neighbor of/.exec(c.how);
      if (near && cause.kind !== 'realm-falls') say(`${at} cites a fall that was none`);
      if (e.kind === 'empire-proclaimed' && c.how.startsWith('it had won')) {
        const own = e.who.find((w) => w.role === 'realm')!.ref;
        if (!names(cause, 'attacker', own) && !names(cause, 'victor', own))
          say(`${at} cites the victory of another`);
      }
    }
  }
  for (const w of wars) {
    const begin = events[w.events[0]];
    if (begin.text.includes(' marched to take back ')) {
      const since = held.get(w.goal * 32768 + w.attackers[0]);
      if (since === undefined || since > w.start) say(`war ${w.id} takes back what was never held`);
    }
    const end = events[w.events[w.events.length - 1]];
    if (w.end >= 0 && (end.kind !== 'war-ends' || end.year !== w.end))
      say(`war ${w.id} has no last word`);
  }
}

/** Kinds of event that always change something, and say what. */
const CHANGES = new Set<HistoryEvent['kind']>([
  'shard-fall',
  'eruption',
  'cold-years',
  'drought',
  'famine',
  'plague',
  'corruption',
  'people-arises',
  'migration',
  'people-divides',
  'culture-fades',
  'settlement-founded',
  'settlement-grows',
  'settlement-declines',
  'settlement-abandoned',
  'settlement-sacked',
  'settlement-refounded',
  'hall-deepened',
  'hall-warned',
  'hall-mended',
  'hall-besieged',
  'hall-holds',
  'hall-falls',
  'hall-sealed',
  'hall-held',
  'hall-wastes',
  'hall-retaken',
  'deep-road',
  'deep-road-closed',
  'tenancy-begins',
  'tenancy-ends',
  'cave-used',
  'cave-left',
  'monument',
  'road-built',
  'fleet-lost',
  'work-begun',
  'work-finished',
  'work-given-up',
  'work-fails',
  'tribe-named',
]);

/** The land and what is left on it: places, works, traces and tribes. */
function checkLand(record: HistoryRecord, say: (text: string) => void): void {
  const { events, settlements, cultures } = record;
  const same = (a: readonly number[], b: readonly number[]): boolean =>
    a.every((x, k) => Math.abs(x - b[k]) < 1e-9);

  for (const e of events)
    if (CHANGES.has(e.kind) && e.effects.length === 0)
      say(`event ${e.id} (${e.kind}, ${e.year}) changes nothing`);
  for (const s of settlements) {
    const at = `settlement ${s.id}`;
    s.states.forEach((x, k) => {
      if (events[x.event].year !== x.year) say(`${at} is ${x.state} by an event of another year`);
      if (k > 0 && s.states[k - 1].state === 'ruined') {
        const left = s.states[k - 1].event;
        if (!events[x.event].because.some((c) => 'event' in c && c.event === left))
          say(`${at} is lived in again and does not say since when it stood empty`);
      }
    });
  }

  const at = new Map<number, number>();
  for (const s of settlements) {
    const other = at.get(s.place);
    if (other !== undefined) say(`settlements ${other} and ${s.id} have one place`);
    at.set(s.place, s.id);
  }

  const laid = new Set<string>();
  for (const t of record.traces) {
    const at = `trace ${t.id} (${t.kind})`;
    const { edit } = t;
    if (t.culture >= 0 && cultures[t.culture].born > t.made)
      say(`${at} is by culture ${t.culture}, born after it`);
    if (t.kind === 'tomb') {
      const mound = ['mound', 'chamber'].includes(burialForm(t.text).word);
      if (mound !== (edit.call === 'addMound')) say(`${at} asks for ${edit.call}: "${t.text}"`);
    }
    // Under the ground its halls are the place itself; above it, the ruin is.
    // An aqueduct is named by the town it ends at.
    const itself =
      t.settlement >= 0 && settlements[t.settlement].under
        ? ['hall', 'dwelling', 'aqueduct']
        : ['ruin', 'aqueduct'];
    if (t.settlement >= 0 && itself.includes(t.kind) !== same(t.dir, settlements[t.settlement].dir))
      say(
        `${at} lies ${itself.includes(t.kind) ? 'away from its settlement' : 'in the middle of its settlement'}`,
      );
    if (edit.call === 'addRoad') {
      const towns = events[t.origin].who.filter((w) => w.role === 'place');
      const lines = [...edit.legs, ...edit.kept];
      if (lines.some((l) => l.length < 6 || l.length % 3 !== 0))
        say(`${at} has a leg of no length`);
      for (const w of towns) {
        const { dir } = settlements[splitRef(w.ref)[1]];
        if (!lines.some((l) => same(dir, l) || same(dir, l.slice(-3))))
          say(`${at} does not reach ${w.ref}`);
      }
      for (const l of edit.legs)
        for (let k = 3; k + 2 < l.length; k += 3) {
          const ends = [l.slice(k - 3, k).join(), l.slice(k, k + 3).join()].sort().join('|');
          if (laid.has(ends)) say(`${at} lays a stretch that is laid already`);
          laid.add(ends);
        }
    }
  }

  const rules = new Set(holders(record));
  const taken = new Set(record.factions.flatMap((f) => f.regions));
  for (const t of record.tribes) {
    const at = `tribe ${t.id}`;
    if (!record.names[t.name]) say(`${at} has no name`);
    if (events[t.event]?.kind !== 'tribe-named') say(`${at} has no beginning`);
    if (!t.regions.includes(t.home) || t.regions.length < 3) say(`${at} has no home`);
    if (!(t.people > 0)) say(`${at} is nobody`);
    if (t.origin.length === 0) say(`${at} has no past`);
    if (t.regions.some((r) => rules.has(r))) say(`${at} is under a realm`);
    for (const r of t.regions) {
      if (taken.has(r)) say(`region ${r} of ${at} is in a faction or another tribe`);
      taken.add(r);
    }
    for (const s of t.stances)
      if (!record.factions[s.faction] || !s.because) say(`${at} meets faction ${s.faction}`);
  }
}

const UNDER: ReadonlySet<string> = UNDER_KINDS;
/** Which peoples dig, and at which places. */
const DIGS: Readonly<Partial<Record<Way, readonly string[]>>> = {
  hall: ['mountain hall', 'cave'],
  bank: ['low hill', 'cave'],
};

/** Life under the ground: who digs and where, how deep, who lives over it; and what the caves were for. */
function checkUnder(record: HistoryRecord, say: (text: string) => void): void {
  const { events, settlements, cultures, regions } = record;
  const halls = new Set(record.traces.filter((t) => t.kind === 'hall' || t.kind === 'dwelling').map((t) => t.settlement)); // prettier-ignore
  for (const s of settlements) {
    const at = `settlement ${s.id}`;
    const { people } = cultures[s.culture];
    const last = s.states[s.states.length - 1].state;
    if (s.under !== UNDER.has(s.kind)) say(`${at} is on a ${s.kind} and ${s.under ? '' : 'not '}under it`); // prettier-ignore
    // Neither dvärgar nor folk of the banks build a village of their own in the open, and nobody else digs one.
    if (s.under !== wayOf(people) in DIGS || (s.under && !DIGS[wayOf(people)]!.includes(s.kind)))
      say(`${at} was built by ${people} on a ${s.kind}`);
    if (s.under !== s.levels > 0 || s.under !== s.depth > 0)
      say(`${at} has ${s.levels} levels down to ${s.depth} m`);
    const count = s.people[s.people.length - 1]?.people ?? 0;
    if (s.above < 0 || s.above > count) say(`${at} has ${s.above} over it of ${count}`);
    if (s.above > 0 && (!s.under || last === 'ruined')) say(`${at} has people over it`);
    const floor =
      s.kind === 'low hill' || wayOf(people) === 'bank' ? 1 + 3 * s.levels : 11 * s.levels;
    if (s.under && s.depth !== floor) say(`${at} has ${s.levels} levels in ${s.depth} m`);
    s.digs.forEach((d, k) => {
      if (k > 0 && (d.levels <= s.digs[k - 1].levels || d.year < s.digs[k - 1].year))
        say(`${at} fills its rooms in`);
    });
    if (s.under && (s.digs[0]?.year !== s.founded || s.digs.at(-1)!.levels !== s.levels))
      say(`${at} was not dug as deep as it is`);
    if (s.under && s.peak >= 90 && !halls.has(s.id)) say(`${at} has left no rooms`);
    const cave = s.cave >= 0 ? record.caves.find((c) => c.cave === s.cave) : undefined;
    if (s.cave >= 0 && (!s.under || cave?.region !== s.region)) say(`${at} is in no cave there`);
    if (cave && last !== 'ruined' && cave.uses[cave.uses.length - 1].by !== `settlement/${s.id}`)
      say(`${at} stands in a cave that is not its own`);
  }
  const n = regions.capacity.length;
  regions.under.forEach((x, k) => {
    if (x > regions.people[k]) say(`region ${k % n} has more people under it than it has`);
  });
  // Today: who shares a district lives, and no settlement holds more than there are of its kind.
  const last = regions.sampleYears.length - 1;
  const majority = new RegionMap(regions.culture, n).at(record.endYear, new Int16Array(n));
  const housed = new Map<number, [above: number, hall: number, bank: number, below: number]>();
  for (const s of settlements) {
    if (s.states[s.states.length - 1].state === 'ruined') continue;
    if (!housed.has(s.region)) housed.set(s.region, [0, 0, 0, 0]);
    const sum = housed.get(s.region)!;
    const count = s.people[s.people.length - 1].people;
    const { people } = cultures[s.culture];
    sum[wayOf(people) === 'hall' ? 1 : wayOf(people) === 'bank' ? 2 : 0] += count;
    if (s.under) sum[3] += count - s.above;
  }
  for (let r = 0; r < n; r++) {
    const [c, m] = [majority[r], regions.minority[r]];
    const less = m >= 0 ? regions.minorityShare[r] / 255 : 0;
    if (less > 0 && (m === c || c < 0 || cultures[m].died >= 0))
      say(
        `region ${r} shares its land with culture ${m}, which is ${m === c ? 'its own' : 'gone'}`,
      );
    if (regions.sampleYears[last] !== record.endYear) continue;
    const all = regions.people[last * n + r];
    const way = (x: number): number =>
      wayOf(cultures[x].people) === 'hall' ? 1 : wayOf(cultures[x].people) === 'bank' ? 2 : 0;
    const share = [0, 0, 0];
    if (c >= 0) share[way(c)] += 1 - less;
    if (less > 0) share[way(m)] += less;
    const sum = housed.get(r) ?? [0, 0, 0, 0];
    share.forEach((x, k) => {
      if (sum[k] > all * (x + 0.005) + 10)
        say(`region ${r} houses ${sum[k]} of a kind it has ${Math.round(all * x)} of`);
    });
    if (sum[3] > regions.under[last * n + r] + 10)
      say(
        `region ${r} has ${sum[3]} in halls and rooms and ${regions.under[last * n + r]} under it`,
      );
  }
  for (const c of record.caves) {
    const at = `cave ${c.cave}`;
    if (c.uses.length === 0) say(`${at} was used for nothing`);
    c.uses.forEach((u, k) => {
      const [begun, end] = [events[u.event], events[u.end]];
      if (begun?.year !== u.from || begun.region !== c.region) say(`${at} is ${u.use} by no event`);
      if (u.to >= 0 && (end?.year !== u.to || u.to < u.from)) say(`${at} is left by no event`);
      if (u.to < 0 && (u.end >= 0 || k < c.uses.length - 1)) say(`${at} has two uses at once`);
      if (k > 0 && u.from < c.uses[k - 1].to) say(`${at} is ${u.use} before it was free`);
      if ((u.use === 'lair') !== (u.being !== undefined) || (u.use !== 'lair' && !u.by))
        say(`${at} is ${u.use} of nobody`);
    });
  }
}

/** The people beneath the fields of others: who they are, whose they are, and what they agreed. */
function checkBelow(record: HistoryRecord, say: (text: string) => void): void {
  const { events, realms, cultures, regions, tenancies } = record;
  const n = regions.capacity.length;
  const at = (log: HistoryRecord['regions']['owner']): Int16Array =>
    new RegionMap(log, n).at(record.endYear, new Int16Array(n));
  const [culture, owner, faith] = [at(regions.below.culture), at(regions.below.owner), at(regions.below.faith)]; // prettier-ignore
  const above = at(regions.culture);
  for (let r = 0; r < n; r++) {
    if (culture[r] < 0) {
      if (owner[r] >= 0 || faith[r] >= 0) say(`region ${r} has a lord below and nobody there`);
      continue;
    }
    if (!(wayOf(cultures[culture[r]].people) in DIGS)) say(`region ${r} has ${cultures[culture[r]].people} beneath it`); // prettier-ignore
    if (![above[r], regions.minority[r]].includes(culture[r]))
      say(`region ${r} has culture ${culture[r]} beneath it, which does not live there`);
  }
  tenancies.forEach((t, i) => {
    const at = `tenancy ${i}`;
    const realm = realms[t.realm];
    if (t.id !== i) say(`${at} has id ${t.id}`);
    if (!(wayOf(cultures[t.culture].people) in DIGS)) say(`${at} is of people who do not dig`);
    if (cultures[realm.culture].people === cultures[t.culture].people)
      say(`${at} is with a lord of their own kind`);
    const [a, b] = [events[t.event], events[t.end]];
    if (a?.kind !== 'tenancy-begins' || a.year !== t.from) say(`${at} begins by no event`);
    if (t.from < realm.born || (realm.died >= 0 && (t.to < 0 || t.to > realm.died)))
      say(`${at} is with a realm that was not there`);
    if (t.to < 0 !== t.end < 0 || t.to < 0 !== (t.how === '')) say(`${at} ends halfway`);
    if (t.to >= 0 && (t.to < t.from || b?.year !== t.to)) say(`${at} ends by no event`);
    if (t.to < 0 && cultures[t.culture].died >= 0) say(`${at} is of people who are gone`);
    if (!t.pays || t.regions.length === 0) say(`${at} is about nothing`);
    if (t.regions.some((x) => x.from < t.from || (t.to >= 0 && x.from > t.to)))
      say(`${at} takes in a district when it does not hold`);
  });
}

/** Halls in trouble: every floor, gate, siege, fall and holder by an event of its year, in order. */
function checkHalls(record: HistoryRecord, say: (text: string) => void): void {
  const { events, settlements, cultures, realms, wars, deepRoads } = record;
  const by = new Map(record.halls.map((h) => [h.settlement, h]));
  if (by.size !== record.halls.length) say('a hall has two histories');
  const dated = (at: string, what: string, x: { year: number; event: number }): void => {
    if (events[x.event]?.year !== x.year) say(`${at} has ${what} by an event of another year`);
  };
  for (const h of record.halls) {
    const s = settlements[h.settlement];
    const at = `hall ${h.settlement}`;
    if (!s.under || wayOf(cultures[s.culture].people) !== 'hall') say(`${at} is no hall`);
    h.floors.forEach((f, k) => {
      dated(at, `floor ${f.level} ${f.state}`, f);
      if (f.level < 1 || f.level > s.levels) say(`${at} has no floor ${f.level}`);
      if (k > 0 && f.event < h.floors[k - 1].event) say(`${at} tells its floors out of order`);
    });
    if (h.gates[0]?.kind !== 'gate') say(`${at} has no gate`);
    for (const g of h.gates) {
      if (g.states.length === 0) say(`${at} has a ${g.kind} of no state`);
      g.states.forEach((x, k) => {
        dated(at, `a ${g.kind} ${x.state}`, x);
        if (k > 0 && (x.event < g.states[k - 1].event || x.state === g.states[k - 1].state))
          say(`${at} tells its ${g.kind} out of order`);
      });
      if (g.kind === 'deep road' && !deepRoads[g.road ?? -1]?.ends.includes(h.settlement))
        say(`${at} has the end of no deep road`);
    }
    h.sieges.forEach((x, k) => {
      const [a, b] = [events[x.event], events[x.end]];
      if (a.kind !== 'hall-besieged' || a.year !== x.from) say(`${at} is besieged by no event`);
      if (a.war !== x.war || !wars[x.war]?.events.includes(x.event)) say(`${at} is besieged in no war`); // prettier-ignore
      if (realms[x.attacker].born > x.from || realms[x.defender].born > x.from)
        say(`${at} is besieged by nobody`);
      if (x.to < 0 !== (x.outcome === '') || (x.to >= 0 && (b?.year !== x.to || x.to < x.from)))
        say(`${at} has a siege without an end`);
      if (x.to < 0 && wars[x.war].end >= 0) say(`${at} is besieged after the war`);
      if (x.outcome !== '' && x.outcome !== 'lifted' && b.kind !== 'siege') say(`${at} is taken by a ${b.kind}`); // prettier-ignore
      if (k > 0 && !(h.sieges[k - 1].to >= 0 && h.sieges[k - 1].to <= x.from)) say(`${at} is besieged twice at once`); // prettier-ignore
    });
    h.falls.forEach((f, k) => {
      const e = events[f.event];
      if (e.kind !== 'hall-falls' || e.year !== f.year) say(`${at} falls by no event`);
      if (e.because.length !== 1) say(`${at} falls for ${e.because.length} causes`);
      if (!s.states.some((x) => x.event === f.event && x.state === 'ruined')) say(`${at} falls and stands`); // prettier-ignore
      if (f.signs.some((x) => events[x].kind !== 'hall-warned' || x >= f.event)) say(`${at} falls after no sign`); // prettier-ignore
      if ((['water', 'collapse', 'greed', 'vein'] as const).includes(f.cause as 'water') && f.signs.length === 0) say(`${at} falls without a sign`); // prettier-ignore
      if (f.dead < 0 || f.fled < 0 || f.levels < 1 || f.levels > s.levels) say(`${at} loses ${f.dead}`); // prettier-ignore
      if (f.left.length === 0 || f.left.some((x) => !x.what || x.level < 1 || x.level > f.levels)) say(`${at} leaves nothing on no floor`); // prettier-ignore
      const next = h.falls[k + 1]?.year ?? Infinity;
      if (f.again >= 0 ? f.again < f.year || f.again > next : next < Infinity) say(`${at} falls twice without standing`); // prettier-ignore
      if (f.again < 0 !== (s.states.at(-1)!.event === f.event)) say(`${at} is ${f.again < 0 ? 'not ' : ''}lived in again`); // prettier-ignore
      let free = f.year;
      f.holders.forEach((x, j) => {
        const been = `${at}, held by ${x.words}`;
        if (events[x.event]?.year !== x.from || x.from < free) say(`${been}, is taken by no event`);
        if (x.to < 0 !== x.end < 0 || (x.to >= 0 && (events[x.end].year !== x.to || x.to < x.from))) say(`${been}, is freed by no event`); // prettier-ignore
        if (x.to < 0 && (f.again >= 0 || j < f.holders.length - 1)) say(`${been}, is held by others too`); // prettier-ignore
        const [a, b] = x.levels;
        if (a < 1 || b < a || b > s.levels) say(`${been}, is held on floors ${a} to ${b}`);
        for (let n = a; n <= b; n++) {
          const state = h.floors.findLast((y) => y.level === n && y.event <= x.event)?.state;
          if (state === 'drowned' || state === 'collapsed') say(`${been}, is held on floor ${n}, which is ${state}`); // prettier-ignore
        }
        if (x.tries.some((t) => events[t].kind !== 'deed' || events[t].year < x.from || (x.to >= 0 && events[t].year > x.to))) say(`${been}, is tried by nobody`); // prettier-ignore
        free = x.to;
      });
    });
  }
  // The ground says today what the history says.
  for (const t of record.traces) {
    if (t.kind !== 'hall' || t.edit.call !== 'addUnderground') continue;
    const h = by.get(t.settlement);
    const { levels } = settlements[t.settlement];
    const f = h?.falls.at(-1);
    const lies = f && f.again < 0 ? f : undefined;
    const x = lies?.holders.at(-1);
    if (t.edit.fell !== lies?.cause) say(`trace ${t.id} (hall) fell by ${t.edit.fell}`);
    if ((t.edit.holder?.name ?? '') !== (x && x.to < 0 ? x.words : ''))
      say(`trace ${t.id} (hall) is held by ${t.edit.holder?.name}`);
    if (t.edit.gates?.length !== h?.gates.length) say(`trace ${t.id} (hall) has lost a gate`);
    for (let n = 1; n <= levels; n++) {
      const now = h?.floors.findLast((y) => y.level === n)?.state ?? 'open';
      if ((t.edit.floors?.find((y) => y.level === n)?.state ?? 'open') !== now)
        say(`trace ${t.id} (hall) has floor ${n} otherwise than ${now}`);
    }
  }
  for (const s of settlements)
    for (const x of s.states)
      if (events[x.event].kind === 'hall-falls' && !by.get(s.id)?.falls.some((f) => f.event === x.event)) say(`settlement ${s.id} falls and has no history`); // prettier-ignore
  deepRoads.forEach((x, i) => {
    const at = `deep road ${i}`;
    if (x.id !== i || x.ends[0] === x.ends[1] || !(x.length > 0)) say(`${at} is no road`);
    if (events[x.event].kind !== 'deep-road' || events[x.event].year !== x.made) say(`${at} is made by no event`); // prettier-ignore
    if (x.closed >= 0 && (events[x.closedEvent]?.year !== x.closed || x.closed < x.made)) say(`${at} is closed by no event`); // prettier-ignore
    x.ends.forEach((id, k) => {
      if (settlements[id].region !== x.regions[k]) say(`${at} ends elsewhere`);
      if (x.closed < 0 && settlements[id].states.at(-1)!.state === 'ruined') say(`${at} is walked to a ruin`); // prettier-ignore
    });
  });
}

/** The regions a realm holds at the end. */
function holders(record: HistoryRecord): number[] {
  const { region, value } = record.regions.owner;
  const now = new Map<number, number>();
  region.forEach((r, k) => now.set(r, value[k]));
  return [...now].filter(([, v]) => v >= 0).map(([r]) => r);
}

/** What is wrong with a name: no meaning, a letter outside ASCII, a gap where a word should be. */
export function nameFaults(n: Name): string[] {
  const out: string[] = [];
  if (!n.gloss.trim()) out.push('has no gloss');
  if (!n.translation.trim()) out.push('has no translation');
  if (!n.text.trim() || !/^[ -~]+$/.test(n.text)) out.push('is not printable ASCII');
  if (/\{|\}|undefined/.test(n.text + n.gloss + n.translation)) out.push('was not filled in');
  if (n.forms.length === 0) out.push('has no forms');
  return out;
}

function refs(text: string): EntityRef[] {
  return Array.from(text.matchAll(/\{([a-z]+\/-?\d+)\}/g), (m) => m[1] as EntityRef);
}

/** Longest a cause of each wording is remembered, in years. */
const REMEMBERED: readonly [RegExp, number][] = [
  [/^the two faiths had parted in anger$/, 150],
  [/ both claimed to follow /, 100],
  [/^it had won /, 60],
];

/** Crowns: causes within memory, a seat in every realm, a regent for every child, honest oaths. */
function checkCrowns(record: HistoryRecord, say: (text: string) => void): void {
  const { events, realms, persons, settlements, treaties } = record;
  const of = (ref: string): number => splitRef(ref)[1];
  for (const e of events) {
    const at = `event ${e.id} (${e.kind}, ${e.year})`;
    for (const c of e.because) {
      if (!('event' in c)) continue;
      const age = e.year - events[c.event].year;
      for (const [words, most] of REMEMBERED)
        if (words.test(c.how) && age > most) say(`${at} cites what is ${age} years old: ${c.how}`);
      if (c.how.endsWith('the old laws of the realm did not fit them')) {
        const realm = e.who.find((w) => w.role === 'fallen' || w.role === 'parent');
        if (realm && realms[of(realm.ref)].born >= events[c.event].year)
          say(`${at} cites laws younger than what they did not fit`);
      }
    }
    if (e.kind === 'war-begins' && / led \{realm/.test(e.text)) {
      const p = persons[of(refs(e.text)[0])];
      if (e.year - p.born > 60) say(`${at} is led at ${e.year - p.born}`);
    }
    const feared = e.kind === 'alliance' && e.who.find((w) => w.role === 'feared');
    if (feared)
      for (const w of e.who.filter((x) => x.role === 'party'))
        if (
          treaties.some(
            (t) =>
              (t.kind === 'alliance' || t.kind === 'homage') &&
              t.startEvent < e.id &&
              (t.end < 0 || t.endEvent > e.id) &&
              t.parties.includes(of(w.ref)) &&
              t.parties.includes(of(feared.ref)),
          )
        )
          say(`${at} is sworn against ${feared.ref}, a friend of ${w.ref}`);
  }

  // Who holds each region from which year on, as it stands at each year's end.
  const { region, year, value } = record.regions.owner;
  const held = new Map<number, Map<number, number>>();
  region.forEach((r, k) => {
    if (!held.has(r)) held.set(r, new Map());
    held.get(r)!.set(year[k], value[k]);
  });
  for (const r of realms) {
    const gone = r.died < 0 ? record.endYear + 1 : r.died;
    r.capitals.forEach((x, k) => {
      const until = r.capitals[k + 1]?.year ?? gone;
      for (const [y, owner] of held.get(settlements[x.settlement].region) ?? [])
        if (y >= x.year && y < until && owner !== r.id)
          say(`realm ${r.id} rules from a town it lost in ${y}`);
    });
  }

  const regents = new Map<number, { from: number; to: number }[]>();
  for (const p of persons)
    for (const x of p.roles)
      if (x.role === 'regent') {
        const id = of(x.ref);
        if (!regents.has(id)) regents.set(id, []);
        regents.get(id)!.push({ from: x.from, to: x.to < 0 ? record.endYear : x.to });
      }
  for (const r of realms)
    for (const x of r.rulers) {
      const grown = Math.min(persons[x.person].born + 16, x.to < 0 ? record.endYear : x.to);
      let at = x.from;
      const list = regents.get(r.id) ?? [];
      for (const g of list.sort((a, b) => a.from - b.from))
        if (g.from <= at) at = Math.max(at, g.to);
      if (at < grown) say(`realm ${r.id} is ruled by a child alone from ${at} to ${grown}`);
    }
}

/** Kinds that leave many dead, and so can rouse a shard. */
const DEADLY = new Set<HistoryEvent['kind']>([
  'plague',
  'famine',
  'eruption',
  'corruption',
  'battle',
  'siege',
  'settlement-sacked',
]);

/** Sicknesses, stirrings, declines, temples and deeds: each for a reason of its own time and kind. */
function checkReasons(record: HistoryRecord, say: (text: string) => void): void {
  const { events, names, persons } = record;
  const temples = new Set<string>();
  for (const e of events) {
    const at = `event ${e.id} (${e.kind}, ${e.year})`;
    if (e.kind === 'plague' && /Black|White|Red |Scarlet|Yellow|Death/.test(names[e.name!].text))
      say(`${at} is named like a sickness of Earth`);
    const temple = e.kind === 'monument' && /a temple to the \{(faith\/\d+)\}/.exec(e.text);
    if (temple) {
      const key = `${e.region} ${temple[1]}`;
      if (temples.has(key)) say(`${at} raises a second temple to ${temple[1]} in one district`);
      temples.add(key);
    }
    for (const w of e.who)
      if (w.role === 'slain' && !persons[splitRef(w.ref)[1]].death.startsWith('slain'))
        say(`${at}: ${w.ref} was not slain`);
    for (const c of e.because) {
      if (!('event' in c)) continue;
      const cause = events[c.event];
      if (/^a shard wakes where many die/.test(c.how) && !DEADLY.has(cause.kind))
        say(`${at} is a stirring for a ${cause.kind}`);
      // A plague may take 24 years to come.
      if (e.kind === 'settlement-declines' && e.year - cause.year > 125)
        say(`${at} is blamed on what was ${e.year - cause.year} years before`);
      if (e.kind === 'settlement-refounded' && c.how.endsWith(`empty since ${e.year}`))
        say(`${at} comes back in the year of the leaving`);
      if (/^others had tried/.test(c.how) && cause.because.some((x) => /^the war had/.test(how(x))))
        say(`${at} finishes a deed of a war`);
    }
  }
  for (const s of record.settlements)
    s.states.forEach((x, k) => {
      if (x.state !== 'declining') return;
      const until = s.states[k + 1]?.year ?? record.endYear + 1;
      let least = Infinity;
      for (const p of s.people) {
        if (p.year < x.year || p.year >= until) continue;
        if (p.people > 1.5 * least) say(`settlement ${s.id} grows in ${p.year} while it declines`);
        least = Math.min(least, p.people);
      }
    });
  for (const t of record.traces)
    if (t.kind === 'ruin' && !/; it was left because |\} plundered it/.test(t.text))
      say(`trace ${t.id} (ruin) does not say why it was left`);
}

const how = (c: HistoryEvent['because'][number]): string => ('fact' in c ? c.fact : c.how);

/** Treasures: each made by someone, and every place it has been told by an event of its own. */
function checkTreasures(record: HistoryRecord, say: (text: string) => void): void {
  const { events, persons, settlements } = record;
  record.treasures.forEach((t, i) => {
    const at = `treasure ${i} (${t.kind})`;
    if (t.id !== i) say(`${at} has id ${t.id}`);
    if (!record.names[t.name]) say(`${at} has no name`);
    if (!persons[t.maker]) say(`${at} has no maker`);
    if (events[t.event]?.kind !== 'treasure-made' || events[t.event].year !== t.made)
      say(`${at} was made by no event`);
    if (t.places[0]?.year !== t.made) say(`${at} was nowhere when it was made`);
    t.places.forEach((p, k) => {
      const before = t.places[k - 1];
      const e = events[p.event];
      if (e?.year !== p.year) say(`${at} is ${p.state} in ${p.year} by no event`);
      if (before && (p.year < before.year || p.event <= before.event))
        say(`${at} goes back in time in ${p.year}`);
      if (before?.state === 'gone') say(`${at} is ${p.state} after it was gone`);
      const s = settlements[p.settlement];
      if (!s || s.region !== p.region) say(`${at} is in no settlement in ${p.year}`);
      else if (
        p.state === 'kept' &&
        [p.year - 1, p.year].every((y) => settlementStateAt(s, y) === 'ruined')
      )
        say(`${at} is kept in a ruin in ${p.year}`);
      if ((p.state === 'hidden' || p.state === 'lost') !== (p.where !== undefined))
        say(`${at} is ${p.state} in ${p.year}, and where is ${p.where ? 'told' : 'untold'}`);
    });
  });
}

/** Riddles: raised by an event, with clues after it in order and an answer that comes last. */
function checkRiddles(record: HistoryRecord, say: (text: string) => void): void {
  const { events } = record;
  record.riddles.forEach((r, i) => {
    const at = `riddle ${i} (${r.kind})`;
    if (r.id !== i) say(`${at} has id ${r.id}`);
    if (!events[r.opened]) say(`${at} was raised by nothing`);
    let last = r.opened;
    for (const c of r.clues) {
      if (events[c]?.kind !== 'riddle-clue') say(`${at} has event ${c} for a clue`);
      if (c <= last) say(`${at} has clue ${c} before ${last}`);
      last = c;
    }
    if (r.solved >= 0 && r.solved <= last) say(`${at} is answered before its last clue`);
    if (r.solved >= 0 && !events[r.solved]) say(`${at} is answered by nothing`);
    if (r.question === '' || r.answer === '') say(`${at} is empty`);
    for (const text of [r.question, r.answer])
      if (/undefined|\{[a-z]+\}|[[\]|]/.test(text)) say(`${at} is unfinished: ${text}`);
  });
}

/** Great works: a ruler with a reason and a site, the labor paid, and an end the events agree on. */
function checkWorks(record: HistoryRecord, say: (text: string) => void): void {
  const { events, realms, persons, traces } = record;
  const owner = new RegionMap(record.regions.owner, record.regions.capacity.length);
  const held = new Int16Array(record.regions.capacity.length);
  const told = new Set<number>();
  const pairs = [
    ['begun', 'begunEvent', 'work-begun'],
    ['finished', 'finishedEvent', 'work-finished'],
  ] as const;
  record.works.forEach((w, i) => {
    const at = `work ${i} (${w.kind}, ${w.fate})`;
    if (w.id !== i) say(`${at} has id ${w.id}`);
    if (!record.names[w.name]) say(`${at} has no name`);
    for (const [year, event, kind] of pairs) {
      if (w[year] < 0 !== w[event] < 0) say(`${at} is ${year} without an event`);
      if (w[year] < 0) continue;
      const e = events[w[event]];
      told.add(e.id);
      if (e.kind !== kind || e.year !== w[year]) say(`${at} is ${year} by event ${e.id}`);
    }
    const gone = w.fate === 'given up' || w.fate === 'failed';
    if (gone !== w.ended >= 0 || gone !== w.endedEvent >= 0) say(`${at} has a wrong end`);
    if (gone) {
      const e = events[w.endedEvent];
      told.add(e.id);
      if (e.kind !== (w.fate === 'failed' ? 'work-fails' : 'work-given-up') || e.year !== w.ended)
        say(`${at} ends by event ${e.id}`);
      const from = w.fate === 'failed' ? w.finishedEvent : w.begunEvent;
      if (!e.because.some((c) => 'event' in c && c.event === from))
        say(`${at} ends without its beginning`);
      if (e.because.length < 2) say(`${at} ends and nobody says why`);
    }
    if (w.finished >= 0 !== (w.fate === 'standing' || w.fate === 'failed'))
      say(`${at} has a wrong fate`);
    // Its price: a work that is done has had all its labor, and one given up has not.
    if (!(w.need > 0) || w.done > w.need || w.finished >= 0 !== w.done >= w.need)
      say(`${at} has ${w.done} of ${w.need} years of labor`);
    if (w.done > 0 && !(w.hands > 0)) say(`${at} was made by nobody`);
    const begin = events[w.begunEvent];
    if (!begin.because.some((c) => 'event' in c)) say(`${at} is begun for no reason in the record`);
    const [first] = w.builders;
    const rules = realms[w.realm].rulers.some((r) => r.person === first?.person && r.from <= w.begun && (r.to < 0 || r.to >= w.begun)); // prettier-ignore
    if (!rules) say(`${at} is begun by someone who does not rule ${w.realm}`);
    if (w.builders.some((b) => !realms[w.realm].rulers.some((r) => r.person === b.person)))
      say(`${at} is gone on with by someone who never ruled`);
    owner.at(w.begun, held);
    // The year may have changed hands again after it was begun.
    const own = (r: number): boolean => held[r] === w.realm || owner.at(w.begun - 1)[r] === w.realm;
    for (const r of w.regions) if (!own(r)) say(`${at} is begun on the land of another`);
    if (!w.regions.includes(w.region)) say(`${at} is not where it is`);
    if (w.kind === 'canal' && (w.neck < 0 || w.reach.length < 2)) say(`${at} goes through no neck`);
    if (w.kind === 'dam' && (w.dam < 0 || !(w.height > 0 && w.height <= DAM_MOST)))
      say(`${at} is ${w.height} m high at site ${w.dam}`);
    if (['canal', 'wall', 'causeway'].includes(w.kind) && (w.line.length < 6 || w.line.length % 3))
      say(`${at} has no line`);
    if (
      w.kind === 'mound' &&
      (w.person < 0 ||
        (w.motive === 'burial') !==
          (persons[w.person].died >= 0 && persons[w.person].died <= w.begun))
    )
      // prettier-ignore
      say(`${at} is for person ${w.person}`);
    if (
      w.after >= 0 &&
      !(record.works[w.after].ended >= 0 && record.works[w.after].ended <= w.begun)
    )
      say(`${at} takes up a work that had not ended`);
    const later = record.works.some((x) => x.after === i);
    if (w.trace < 0 !== later)
      say(`${at} ${later ? 'has a trace beside a later one' : 'left no trace'}`);
    if (w.trace >= 0) {
      const t = traces[w.trace];
      if (t.name !== w.name || t.origin !== w.begunEvent || t.region !== w.region)
        say(`${at} has the trace of another`);
      if (gone && t.left !== w.ended) say(`${at} was not left when it ended`);
    }
  });
  for (const e of events)
    if (e.kind.startsWith('work-') && !told.has(e.id))
      say(`event ${e.id} (${e.kind}) is of no work`);
}

/** What works changed of the land: every change by a work's own event, and all of them give today's land. */
function checkChanges(record: HistoryRecord, say: (text: string) => void): void {
  const { changes, capacity, capacityNow } = record.regions;
  /** By work: people by region, open ways and open ports. */
  const feeds = new Map<string, number>();
  const ways = new Map<string, number>();
  const ports = new Map<string, number>();
  /** Deep roads that are open. */
  const walked = new Set<number>();
  let last = -1;
  changes.forEach((c, k) => {
    const at = `change ${k} (${c.what}, ${c.year})`;
    if (c.event < last) say(`${at} is out of order`);
    last = c.event;
    if (c.road !== undefined) return checkRoad(c, at);
    const w = record.works[c.work];
    if (!w) return say(`${at} is by no work`);
    if (c.event !== w.finishedEvent && c.event !== w.endedEvent)
      say(`${at} is not by an event of work ${c.work}`); // prettier-ignore
    else if (record.events[c.event].year !== c.year) say(`${at} is of another year than its event`);
    const opens = c.event === w.finishedEvent;
    if (c.what === 'capacity') {
      if (opens !== (c.people !== 0)) say(`${at} feeds ${c.people}`);
      if (!opens && !feeds.get(`${c.region}/${c.work}`)) say(`${at} takes back what it never fed`);
      feeds.set(`${c.region}/${c.work}`, c.people);
      return;
    }
    if (c.open !== opens) say(`${at} is ${c.open ? 'opened' : 'closed'} by the wrong event`);
    const [map, key] =
      c.what === 'way'
        ? [ways, `${c.work}/${Math.min(c.a, c.b)}/${Math.max(c.a, c.b)}/${c.cost}`]
        : [ports, `${c.work}/${c.region}/${c.place}`];
    const n = (map.get(key) ?? 0) + (c.open ? 1 : -1);
    if (n < 0 || n > 1) say(`${at} is ${c.open ? 'opened twice' : 'closed and was not open'}`);
    map.set(key, n);
  });
  /** A deep road opens one way when it is made, and closes it once. */
  function checkRoad(c: (typeof changes)[number], at: string): void {
    const x = record.deepRoads[c.road!];
    if (!x || c.what !== 'way' || c.work !== -1) return say(`${at} is by no deep road`);
    if (c.event !== (c.open ? x.event : x.closedEvent) || c.year !== (c.open ? x.made : x.closed))
      say(`${at} is not by an event of deep road ${c.road}`);
    if (![c.a, c.b].every((r) => x.regions.includes(r))) say(`${at} goes elsewhere`);
    if (walked.has(x.id) === c.open) say(`${at} is ${c.open ? 'opened twice' : 'closed twice'}`);
    if (c.open) walked.add(x.id);
    else walked.delete(x.id);
  }
  for (const x of record.deepRoads)
    if (walked.has(x.id) !== x.closed < 0) say(`deep road ${x.id} is not as the land has it`);
  const sum = Float64Array.from(capacity);
  for (const [key, people] of feeds) sum[Number(key.split('/')[0])] += people;
  for (let r = 0; r < sum.length; r++)
    if (Math.abs(Math.max(0, sum[r]) - capacityNow[r]) > 1e-3 * (1 + capacityNow[r]))
      say(`region ${r} carries ${capacityNow[r]} today, and the changes give ${sum[r]}`);
  const open = (map: Map<string, number>, work: number): boolean =>
    [...map].some(([key, n]) => n > 0 && key.startsWith(`${work}/`));
  for (const w of record.works) {
    const stands = w.fate === 'standing';
    if ((w.kind === 'canal' || w.kind === 'causeway') && open(ways, w.id) !== stands)
      say(`work ${w.id} (${w.kind}, ${w.fate}) ${stands ? 'opens no way' : 'leaves a way open'}`);
    if (!stands && open(ports, w.id)) say(`work ${w.id} (${w.kind}, ${w.fate}) leaves a port open`);
    const fed = [...feeds].some(([key, n]) => n !== 0 && key.endsWith(`/${w.id}`));
    if (['dam', 'terraces', 'drain'].includes(w.kind) ? fed !== stands : fed)
      say(`work ${w.id} (${w.kind}, ${w.fate}) ${fed ? 'still feeds' : 'feeds nobody'}`);
  }
}
