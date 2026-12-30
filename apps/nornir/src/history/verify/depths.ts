/**
 * What must agree between what is told of halls, terms, deep roads and great works and what the record
 * holds of them: nobody is counted twice, no gate is passed that is walled up, no district keeps two
 * sets of terms, and what the world's builder is asked for is what the history left. Each of these was
 * once broken in a record that every other check let through.
 */
import { wayOf } from '../record/kinds';
import { settlementPlan } from '../plan';
import type { ChangeLog, EntityRef, HistoryRecord } from '../record/types';
import type { HistorySnapshot } from '../snapshot/format';

type Say = (text: string) => void;
const NTH = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth']; // prettier-ignore

export function checkDepths(record: HistoryRecord, say: Say): void {
  const past = new Past(record);
  checkArms(record, say);
  checkSieges(record, say);
  checkHolders(record, say);
  checkTerms(record, past, say);
  checkDigging(record, past, say);
  checkMade(record, say);
  checkPlan(record, say);
}

/** Who held each region as the events pass, and which districts an event has to do with. */
class Past {
  private readonly owners = new Map<number, { event: number; value: number }[]>();
  private readonly moved = new Set<string>();

  constructor(private readonly record: HistoryRecord) {
    const { owner, culture, faith } = record.regions;
    owner.region.forEach((r, i) => {
      if (!this.owners.has(r)) this.owners.set(r, []);
      this.owners.get(r)!.push({ event: owner.event[i], value: owner.value[i] });
    });
    for (const log of [owner, culture, faith])
      log.region.forEach((r, i) => this.moved.add(`${log.event[i]} ${r}`));
    // A clan beneath the fields of others that takes up a realm's speech changes its name in every
    // district it has, by one event that says who they were and who they are (P-075).
    const { below } = record.regions;
    const was = new Map<number, number>();
    below.culture.region.forEach((r, i) => {
      const [old, now] = [was.get(r) ?? -1, below.culture.value[i]];
      const { effects } = record.events[below.culture.event[i]];
      if (
        effects.some((x) => x.what === 'lost' && x.ref === `culture/${old}`) &&
        effects.some((x) => x.what !== 'lost' && x.ref === `culture/${now}`)
      )
        this.moved.add(`${below.culture.event[i]} ${r}`);
      was.set(r, now);
    });
    for (const t of record.tenancies)
      for (const x of t.regions) {
        this.moved.add(`${t.event} ${x.region}`);
        // Terms end everywhere at once where they are ended; otherwise by what befell each district.
        if (record.events[t.end]?.kind === 'tenancy-ends') this.moved.add(`${t.end} ${x.region}`);
      }
  } // prettier-ignore

  /** Who held a region just before an event. */
  ownerBefore(region: number, event: number): number {
    return this.owners.get(region)?.findLast((x) => x.event < event)?.value ?? -1;
  }
  /** Whether one realm held a region through all of those years. */
  heldThrough(region: number, realm: number, from: number, to: number): boolean {
    const { events } = this.record;
    const list = this.owners.get(region) ?? [];
    const first = list.findLast((x) => events[x.event].year <= from);
    return first?.value === realm && !list.some((x) => events[x.event].year > from && events[x.event].year < to && x.value !== realm); // prettier-ignore
  }
  /** Whether an event happened in a district, to a place in it, or changed who has it or lives there. */
  concerns(event: number, region: number): boolean {
    const e = this.record.events[event];
    if (!e) return false;
    if (e.region === region || this.moved.has(`${event} ${region}`)) return true;
    const at = (ref: EntityRef): boolean =>
      ref.startsWith('settlement/') && this.record.settlements[Number(ref.slice(11))].region === region;
    return e.who.some((w) => at(w.ref)) || e.effects.some((x) => at(x.ref));
  } // prettier-ignore
}

/** Halls stormed: what a sack took and a fall drove out are different people, and a broken gate is broken. */
function checkArms(record: HistoryRecord, say: Say): void {
  const { events, settlements, cultures } = record;
  const by = new Map(record.halls.map((h) => [h.settlement, h]));
  for (const h of record.halls)
    for (const f of h.falls) {
      const { peak } = settlements[h.settlement];
      const sack = f.cause === 'siege' ? events[f.signs[0] ?? firstCause(record, f.event)] : null;
      const lost = sack?.effects.find((x) => x.what === 'lost' && x.ref === `settlement/${h.settlement}`)?.amount ?? 0; // prettier-ignore
      if (lost + f.dead + f.fled > peak + 2)
        say(`hall ${h.settlement} loses ${lost} + ${f.dead} + ${f.fled} in ${f.year} and never had more than ${peak}`); // prettier-ignore
    }
  for (const e of events) {
    if (e.kind !== 'settlement-sacked' || e.settlement === undefined) continue;
    const s = settlements[e.settlement];
    if (!s.under || wayOf(cultures[s.culture].people) !== 'hall') continue;
    const gate = by.get(s.id)?.gates[0].states.findLast((x) => x.event <= e.id)?.state;
    if (gate !== 'broken') say(`hall ${s.id} is plundered in ${e.year} and its gate is ${gate ?? 'nowhere'}`); // prettier-ignore
  }
}
const firstCause = (record: HistoryRecord, event: number): number => {
  const c = record.events[event].because.find((x) => 'event' in x);
  return c && 'event' in c ? c.event : -1;
};

/** Sieges: what is said of the hall is so, and the camp leaves for a reason that has to do with it. */
function checkSieges(record: HistoryRecord, say: Say): void {
  const { events, settlements, realms } = record;
  const { event: changes, region: where } = record.regions.below.owner;
  // As text: past 32,767 events a number made of both overflows the log's 32 bits.
  const below = new Set(Array.from(changes, (e, i) => `${e} ${where[i]}`));
  for (const h of record.halls) {
    const s = settlements[h.settlement];
    const at = `hall ${s.id}`;
    const gates = (kind: string, event: number): string[] =>
      h.gates.filter((g) => g.kind === kind).flatMap((g) => g.states.findLast((x) => x.event <= event)?.state ?? []); // prettier-ignore
    const lost = (event: number): number => {
      const levels = s.digs.findLast((d) => d.year <= events[event].year)?.levels ?? 1;
      let n = 0;
      for (let k = 1; k <= levels; k++)
        if ((h.floors.findLast((f) => f.level === k && f.event <= event)?.state ?? 'open') !== 'open') n++; // prettier-ignore
      return n;
    };
    for (const x of h.sieges) {
      if (gates('second mouth', x.event).includes('open')) say(`${at} is shut in in ${x.from} with a second mouth open`); // prettier-ignore
      if (x.outcome !== 'lifted') continue;
      const e = events[x.end];
      const fits =
        (e.kind === 'siege' && e.settlement === s.id) ||
        (e.kind === 'war-ends' && e.war === x.war) ||
        [x.attacker, x.defender].some((r) => realms[r].endEvent === e.id) ||
        s.states.some((y) => y.event === e.id && y.state === 'ruined') ||
        record.regions.owner.event.some(
          (y, i) => y === e.id && record.regions.owner.region[i] === s.region,
        ) || // prettier-ignore
        below.has(`${e.id} ${s.region}`);
      if (!fits) say(`${at} is left alone in ${x.to} because of a ${e.kind} (event ${e.id})`);
    }
    for (const id of s.events)
      for (const c of events[id].because) {
        if (!('fact' in c)) continue;
        if (c.fact.startsWith('the last army that ran at that gate') && !h.sieges.some((x) => x.event < id))
          say(`${at} remembers an army in ${events[id].year}, and none had come`);
        if (/one way in that anybody knew/.test(c.fact) && (gates('deep road', id).includes('open') || h.gates.some((g) => g.kind === 'second mouth' && g.states[0].event < id)))
          say(`${at} has one way in in ${events[id].year}, and another`);
        if (/levels? behind the gate, and stores on every one$/.test(c.fact) && lost(id) > 0)
          say(`${at} has stores on floors it has lost in ${events[id].year}`);
      } // prettier-ignore
  }
}

/** Floors, treasuries and what lives in fallen halls: each where it was said to be, and in by an open gate. */
function checkHolders(record: HistoryRecord, say: Say): void {
  const { events, settlements, cultures } = record;
  /** When the halls of each region were held, by event. */
  const held = new Map<number, { id: number; from: number; to: number }[]>();
  for (const h of record.halls) {
    const s = settlements[h.settlement];
    const at = `hall ${s.id}`;
    const floor = (n: number, event: number): string =>
      h.floors.findLast((f) => f.level === n && f.event < event)?.state ?? 'open';
    const [gate] = h.gates;
    const opened = (event: number, what: string): void => {
      if (gate.states.findLast((x) => x.event < event)?.state !== 'sealed') return;
      const now = gate.states.findLast((x) => x.event <= event)!;
      if (now.state === 'sealed') say(`${at} is entered in ${events[event].year} through a walled gate by ${what}`); // prettier-ignore
      else if (!/\bwall/.test(events[event].text)) say(`${at} is entered in ${events[event].year} by ${what}, and nobody says how the wall in its gate went`); // prettier-ignore
    };
    // Nobody goes through a fall of rock: what lies under one is lost with it.
    const floors = Array<string>(s.levels).fill('open');
    h.floors.forEach((f, k) => {
      floors[f.level - 1] = f.state;
      if (h.floors[k + 1]?.event === f.event) return;
      const rock = floors.indexOf('collapsed');
      const open = floors.slice(0, s.digs.findLast((d) => d.year <= f.year)?.levels ?? 1).indexOf('open', rock);
      if (rock >= 0 && open >= 0) say(`${at} has floor ${open + 1} open under floor ${rock + 1}, full of rock, in ${f.year}`);
    }); // prettier-ignore
    let before = -1;
    for (const f of h.falls) {
      const { text } = events[f.event];
      const first = NTH.indexOf(/the (\w+) level went first/.exec(text)?.[1] ?? '');
      if (first > 0 && floor(first, f.event) !== 'open')
        say(`${at} falls from floor ${first} in ${f.year}, which was ${floor(first, f.event)}`);
      const rose = NTH.indexOf(/rose to the (\w+) level/.exec(text)?.[1] ?? '');
      if (rose > 0 && floor(rose, f.event) === 'drowned') say(`${at} is flooded to floor ${rose} in ${f.year}, where the water stood`); // prettier-ignore
      const gold = f.left.find((x) => x.what.startsWith('the gold and silver'));
      const cut = s.events.findLast((e) => e < f.event && e > before && events[e].text.startsWith('A third treasury')); // prettier-ignore
      const on = cut === undefined ? undefined : events[cut].effects[0].amount;
      if (on !== undefined && gold?.level !== on) say(`${at} cut its treasury on floor ${on} and left it on ${gold?.level}`); // prettier-ignore
      for (const x of f.holders) {
        if (x.event !== f.event) opened(x.event, x.words);
        for (const t of x.tries) opened(t, 'a company');
        if (x.end >= 0) opened(x.end, 'whoever freed it');
        if (!held.has(s.region)) held.set(s.region, []);
        held.get(s.region)!.push({ id: s.id, from: x.event, to: x.end < 0 ? Infinity : x.end });
      }
      const back = f.again >= 0 && s.states.find((x) => x.event > f.event);
      if (back) opened(back.event, 'those who came back');
      before = f.event;
    } // prettier-ignore
  }
  for (const [region, list] of held) {
    list.forEach((a, k) => {
      for (const b of list.slice(k + 1))
        if (a.id !== b.id && a.from < b.to && b.from < a.to) say(`region ${region} has halls ${a.id} and ${b.id} held at once`); // prettier-ignore
    });
    for (const s of settlements) {
      if (s.region !== region || !s.under || wayOf(cultures[s.culture].people) !== 'hall') continue;
      for (const x of s.states)
        if (
          ['settlement-founded', 'settlement-refounded'].includes(events[x.event].kind) &&
          list.some((y) => y.from < x.event && x.event < y.to)
        )
          // prettier-ignore
          say(`settlement ${s.id} is begun in ${x.year} beside a hall that something holds`);
    }
  }
}

/** Terms: each district by its own years, one lord's at a time, and ended by what happened to it. */
function checkTerms(record: HistoryRecord, past: Past, say: Say): void {
  const { events, tenancies, realms, regions } = record;
  const spells = new Map<number, { id: number; from: number; to: number }[]>();
  for (const t of tenancies) {
    const at = `tenancy ${t.id}`;
    if (t.end >= 0 && t.end <= t.event) say(`${at} ends by the event that began it or an older one (${events[t.end].kind}, ${t.to})`); // prettier-ignore
    if (!t.regions.some((x) => x.from === t.from && past.concerns(t.event, x.region))) say(`${at} begins elsewhere`); // prettier-ignore
    if (t.to >= 0 ? t.regions.some((x) => x.to < 0) : !t.regions.some((x) => x.to < 0)) say(`${at} is in force nowhere, or somewhere after its end`); // prettier-ignore
    if (t.to >= 0 && !t.regions.some((x) => x.to === t.to && x.end === t.end)) say(`${at} ends otherwise than its last district`); // prettier-ignore
    for (const x of t.regions) {
      const e = events[x.end];
      if (
        x.to < 0 !== x.end < 0 ||
        (x.to >= 0 && (e?.year !== x.to || x.to < x.from || x.to > (t.to < 0 ? Infinity : t.to)))
      )
        // prettier-ignore
        say(`${at} leaves region ${x.region} in ${x.to} by event ${x.end}`);
      // A lord's end ends their terms everywhere.
      if (e && realms[t.realm].endEvent !== e.id && !past.concerns(e.id, x.region))
        say(`${at} ends in region ${x.region} by a ${e.kind} elsewhere (event ${e.id})`);
      if (!spells.has(x.region)) spells.set(x.region, []);
      spells.get(x.region)!.push({ id: t.id, from: x.from, to: x.to < 0 ? Infinity : x.to });
    }
    if (t.how === 'land lost' && t.end !== realms[t.realm].endEvent) {
      const lost = regions.owner.event.some((e, i) => e === t.end && t.regions.some((x) => x.region === regions.owner.region[i])); // prettier-ignore
      if (!lost && events[t.end].kind !== 'hall-holds') say(`${at} is over for lost land by a ${events[t.end].kind} that moved none`); // prettier-ignore
    }
  }
  for (const [region, list] of spells) {
    list.sort((a, b) => a.from - b.from || a.to - b.to);
    list.forEach((b, k) => {
      const a = list[k - 1];
      if (a && a.to > b.from) say(`region ${region} has terms ${a.id} and ${b.id} at once`);
    });
  }
  for (const [what, log] of Object.entries(regions.below) as [string, ChangeLog][]) {
    const now = new Map<number, number>();
    log.region.forEach((r, i) => {
      const was = now.get(r) ?? -1;
      const e = log.event[i];
      if (was === log.value[i]) say(`region ${r} has ${what} ${was} beneath it twice over (${log.year[i]})`); // prettier-ignore
      if (!past.concerns(e, r) && !(what === 'owner' && was >= 0 && realms[was].endEvent === e))
        say(`region ${r} changes its ${what} beneath in ${log.year[i]} by a ${events[e]?.kind} elsewhere (event ${e})`); // prettier-ignore
      now.set(r, log.value[i]);
    });
  }
}

/** Deep roads: dug by people who lived at both ends all the while, and closed by a war that divides them. */
function checkDigging(record: HistoryRecord, past: Past, say: Say): void {
  const { events, settlements, realms, wars } = record;
  for (const x of record.deepRoads) {
    const at = `deep road ${x.id}`;
    if (!(x.begun < x.made)) say(`${at} is made in no time`);
    if (realms[x.realm].born > x.begun) say(`${at} is begun in ${x.begun} by a realm born in ${realms[x.realm].born}`); // prettier-ignore
    x.ends.forEach((id, k) => {
      const { states } = settlements[id];
      const lived = states.findLast((s) => s.year <= x.begun);
      if (!lived || lived.state === 'ruined' || states.some((s) => s.year > x.begun && s.event < x.event && s.state === 'ruined')) // prettier-ignore
        say(`${at} is begun in ${x.begun} from hall ${id}, where nobody lived`);
      if (!past.heldThrough(x.regions[k], x.realm, x.begun, x.made)) say(`${at} is dug to region ${x.regions[k]}, which was another's`); // prettier-ignore
    });
    for (const c of events[x.closedEvent]?.because ?? []) {
      if (!('event' in c) || events[c.event].kind !== 'war-begins') continue;
      const w = wars[events[c.event].war!];
      const sides = x.regions.map((r) => {
        const o = past.ownerBefore(r, x.closedEvent);
        return w.attackers.includes(o) ? 1 : w.defenders.includes(o) ? -1 : 0;
      });
      if (sides[0] * sides[1] !== -1) say(`${at} is closed for war ${w.id}, which does not divide it`);
    }
  }
} // prettier-ignore

/** Great works and traces: what was lost does not stand, and no wall is raised upon another. */
function checkMade(record: HistoryRecord, say: Say): void {
  const { events, works, traces, realms } = record;
  const points = new Map<string, number[]>();
  for (const w of works) {
    const t = traces[w.trace];
    if (w.fate === 'failed' && t && [t.state, 'state' in t.edit ? t.edit.state : ''].includes('standing'))
      say(`work ${w.id} (${w.kind}) was lost in ${w.ended} and stands`); // prettier-ignore
    if (w.kind === 'wall')
      for (let k = 0; k < w.line.length; k += 3) {
        const p = w.line.slice(k, k + 3).join();
        points.set(p, [...(points.get(p) ?? []), w.id]);
      }
    for (const c of events[w.endedEvent]?.because ?? [])
      for (const m of ('fact' in c ? c.fact : '').matchAll(/\{realm\/(\d+)\}/g)) {
        const r = realms[Number(m[1])];
        if (r.died >= 0 && r.endEvent < w.endedEvent) say(`work ${w.id} is lost by the neglect of realm ${r.id}, which was gone`); // prettier-ignore
      }
  }
  const pairs = new Set<string>();
  for (const ids of points.values())
    for (let k = 1; k < ids.length; k++) if (works[ids[k]].after !== ids[k - 1]) pairs.add(`${ids[k - 1]} and ${ids[k]}`); // prettier-ignore
  for (const p of pairs) say(`work ${p} are two walls on one line`);
  for (const w of works)
    if (w.kind === 'wall' && w.after >= 0 && !events[w.begunEvent].because.some((c) => 'event' in c && c.event === works[w.after].endedEvent))
      say(`work ${w.id} takes up work ${w.after}, and nobody says so`); // prettier-ignore
  for (const t of traces) {
    if (/(^|[^e] )\{culture\/\d+\}/.test(t.text)) say(`trace ${t.id} names a people like a person`);
    if (t.kind === 'hall' && !t.text.includes(`into the ${t.stone}`)) say(`trace ${t.id} (hall) is of ${t.stone} and cut into something else`); // prettier-ignore
  }
}

/** What the world's builder is asked for (`plan.ts`) is what the history left. */
function checkPlan(record: HistoryRecord, say: Say): void {
  const { settlements, realms, halls, traces, regions, endYear, cultures } = record;
  // Only what the land says of ports and rivers comes from the snapshot, and that is not looked at.
  const plan = settlementPlan(record, { places: { flags: [] } } as unknown as HistorySnapshot);
  const stands = (id: number): boolean => settlements[id].states.at(-1)!.state !== 'ruined';
  const planned = new Set(plan.settlements.map((s) => s.id));
  for (const s of settlements)
    if (stands(s.id) !== planned.has(s.id)) say(`settlement ${s.id} is ${stands(s.id) ? 'not ' : ''}asked for`); // prettier-ignore
  const n = regions.capacity.length;
  const last = regions.sampleYears.length - 1;
  const sum = new Float64Array(n);
  for (const p of plan.settlements) {
    const s = settlements[p.id];
    sum[s.region] += p.people;
    if (p.people !== s.people.at(-1)!.people || p.people < 0) say(`settlement ${p.id} is planned for ${p.people}`); // prettier-ignore
    if (p.under !== s.under || p.levels !== s.levels || p.above > p.people) say(`settlement ${p.id} is planned otherwise than it was dug`); // prettier-ignore
    const digs = ['hall', 'bank'].includes(wayOf(cultures[p.culture].people));
    if (digs !== p.under) say(`settlement ${p.id} is planned for ${cultures[p.culture].people}`);
    if (p.capitalOf >= 0 && regions.sampleYears[last] === endYear && realms[p.capitalOf].died >= 0) say(`settlement ${p.id} is the capital of nobody`); // prettier-ignore
  }
  for (const r of realms)
    if (r.died < 0 && !plan.settlements.some((s) => s.capitalOf === r.id)) say(`realm ${r.id} has no capital in the plan`); // prettier-ignore
  if (regions.sampleYears[last] === endYear)
    for (let r = 0; r < n; r++)
      if (sum[r] > regions.people[last * n + r] + 10) say(`region ${r} is planned for ${sum[r]} of ${regions.people[last * n + r]}`); // prettier-ignore
  for (const x of plan.roads) if (!x.ends.every((e) => planned.has(e))) say(`trace ${x.trace} is a road planned to a ruin`); // prettier-ignore
  for (const x of plan.deepRoads) if (!x.ends.every((e) => planned.has(e))) say(`deep road ${x.id} is planned to a ruin`); // prettier-ignore
  const dark = halls.filter((h) => (h.falls.at(-1)?.again ?? 0) < 0).map((h) => h.settlement);
  if (dark.join() !== plan.dungeons.map((d) => d.settlement).join()) say('the plan has other fallen halls than the record'); // prettier-ignore
  for (const d of plan.dungeons) {
    const at = `hall ${d.settlement}`;
    if (planned.has(d.settlement)) say(`${at} is planned as a town and a ruin`);
    const t = traces[d.trace];
    if (t?.settlement !== d.settlement || t.edit.call !== 'addUnderground') {
      if (d.peak >= 90) say(`${at} is planned and left no trace`);
      continue;
    }
    const { edit } = t;
    d.floors.forEach((f, k) => {
      if ((edit.floors?.find((y) => y.level === k + 1)?.state ?? 'open') !== f.state) say(`${at} is planned with floor ${k + 1} ${f.state}`); // prettier-ignore
    });
    if (d.gates.map((g) => g.kind + g.state).join() !== edit.gates?.map((g) => g.kind + g.state).join()) say(`${at} is planned with other gates`); // prettier-ignore
    if ((d.holder?.words ?? '') !== (edit.holder?.name ?? '')) say(`${at} is planned for ${d.holder?.words}`); // prettier-ignore
    if (d.levels !== edit.levels || d.fell !== edit.fell) say(`${at} is planned otherwise than it fell`); // prettier-ignore
  }
}
