/**
 * The chronicle: a record that can be asked who did what, where, when and why.
 *
 *   const c = new Chronicle(record);
 *   c.ask({ who: 'realm/3', kinds: ['battle'], from: 1200, to: 1300 });
 *   c.why(e.id);          // the chain of causes back to a fact of the land or the sundering
 *   c.led(e.id);          // what came of it
 *   c.claims({ level: 42, faction: 1, regions, from: 2950, to: 3000 });
 */
import { splitRef } from './prose';
import type {
  Cause,
  Deed,
  EntityRef,
  EventKind,
  HistoryEvent,
  HistoryRecord,
} from '../record/types';

export interface Question {
  /** An entity that took part, was changed, or is the place. */
  who?: EntityRef;
  /** All of these took part. */
  all?: readonly EntityRef[];
  kinds?: readonly EventKind[];
  region?: number;
  from?: number;
  to?: number;
  /** Least weight, 0..1. */
  weight?: number;
  /** At most this many, the weightiest, in order of time. */
  limit?: number;
}

/** A step of a causal chain: the event, how it follows, and what stood behind it in turn. */
export interface Why {
  event: HistoryEvent;
  /** How the event below follows from this one; '' at the start of the chain. */
  how: string;
  causes: Why[];
  /** Causes that are no event: the land, the weather, a character. */
  facts: string[];
}

/** What a hero must be to have done a deed. */
export interface Claimant {
  hero: string;
  level: number;
  faction: number;
  /** Regions on the hero's likely path. */
  regions: ReadonlySet<number>;
  from: number;
  to: number;
}

export class Chronicle {
  private readonly byRef = new Map<EntityRef, number[]>();

  constructor(readonly record: HistoryRecord) {
    const note = (ref: EntityRef, event: number): void => {
      const list = this.byRef.get(ref);
      if (!list) this.byRef.set(ref, [event]);
      else if (list[list.length - 1] !== event) list.push(event);
    };
    for (const e of record.events) {
      if (e.region >= 0) note(`region/${e.region}`, e.id);
      if (e.settlement !== undefined) note(`settlement/${e.settlement}`, e.id);
      if (e.war !== undefined) note(`war/${e.war}`, e.id);
      for (const w of e.who) note(w.ref, e.id);
      for (const x of e.effects) note(x.ref, e.id);
    }
    // What came out of a fallen hall happened elsewhere, and is part of its story.
    for (const h of record.halls)
      for (const f of h.falls)
        for (const x of f.holders)
          for (const l of record.events[x.event].led)
            if (record.events[l].kind === 'hall-wastes') note(`settlement/${h.settlement}`, l);
    // A siege may end with a war, far from the gate.
    for (const h of record.halls)
      for (const x of h.sieges) if (x.end >= 0) note(`settlement/${h.settlement}`, x.end);
    // What a work led to is part of its story, whoever did it.
    for (const w of record.works)
      for (const e of [w.begunEvent, w.finishedEvent, w.endedEvent])
        if (e >= 0) for (const l of record.events[e].led) note(`work/${w.id}`, l);
    // What has no events of its own is told by those of its makers.
    for (const t of record.traces) {
      note(`trace/${t.id}`, t.origin);
      note(`trace/${t.id}`, t.cause);
    }
    for (const f of record.factions)
      for (const realm of f.realms)
        for (const id of this.byRef.get(`realm/${realm}`) ?? []) note(`faction/${f.id}`, id);
    for (const d of record.dynasties)
      for (const p of record.persons)
        if (p.dynasty === d.id)
          for (const id of this.byRef.get(`person/${p.id}`) ?? []) note(`dynasty/${d.id}`, id);
    for (const [ref, list] of this.byRef)
      this.byRef.set(
        ref,
        [...new Set(list)].sort((a, b) => a - b),
      );
  }

  /** Every event of an entity, in order of time. */
  of(ref: EntityRef): HistoryEvent[] {
    return (this.byRef.get(ref) ?? []).map((id) => this.record.events[id]);
  }

  ask(q: Question): HistoryEvent[] {
    const refs = [...(q.who ? [q.who] : []), ...(q.all ?? [])];
    let found: HistoryEvent[];
    if (refs.length > 0) {
      const rest = refs.slice(1).map((r) => new Set(this.byRef.get(r) ?? []));
      found = this.of(refs[0]).filter((e) => rest.every((ids) => ids.has(e.id)));
    } else if (q.region !== undefined) found = this.of(`region/${q.region}`);
    else found = this.record.events;
    const kinds = q.kinds && new Set(q.kinds);
    found = found.filter(
      (e) =>
        (!kinds || kinds.has(e.kind)) &&
        (q.region === undefined || e.region === q.region) &&
        e.year >= (q.from ?? -Infinity) &&
        e.year <= (q.to ?? Infinity) &&
        e.weight >= (q.weight ?? 0),
    );
    if (q.limit !== undefined && found.length > q.limit)
      found = [...found]
        .sort((a, b) => b.weight - a.weight || a.id - b.id)
        .slice(0, q.limit)
        .sort((a, b) => a.id - b.id);
    return found;
  }

  /** Why an event happened, back through its causes; each event is told once. */
  why(event: number, depth = 6): Why {
    const told = new Set<number>([event]);
    const step = (id: number, how: string, left: number): Why => {
      const e = this.record.events[id];
      const causes: Why[] = [];
      for (const c of e.because) {
        if (!('event' in c) || told.has(c.event) || left === 0) continue;
        told.add(c.event);
        causes.push(step(c.event, c.how, left - 1));
      }
      const facts = e.because.filter((c): c is Cause & { fact: string } => 'fact' in c);
      return { event: e, how, causes, facts: facts.map((f) => f.fact) };
    };
    return step(event, '', depth);
  }

  /** What came of an event, directly. */
  led(event: number): HistoryEvent[] {
    return this.record.events[event].led.map((id) => this.record.events[id]);
  }

  /** Whether an event's causes reach back to a fact or to the sundering. */
  isRooted(event: number): boolean {
    const seen = new Set<number>();
    const stack = [event];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const e = this.record.events[id];
      if (e.kind === 'sundering' || e.because.some((c) => 'fact' in c)) return true;
      for (const c of e.because) if ('event' in c) stack.push(c.event);
    }
    return false;
  }

  /**
   * Deeds a hero may claim: open ones that fit their level, faction, path and years (P-027). A hero
   * who lives takes the place of one who came back; `fell` asks for the places of the fallen too.
   */
  claims(hero: Omit<Claimant, 'hero'>, fell = false): Deed[] {
    return this.record.deeds.filter(
      (d) =>
        d.claimants.length < d.company - (fell ? 0 : d.fallen) &&
        d.year >= hero.from &&
        d.year <= hero.to &&
        hero.level >= d.levels[0] &&
        (d.faction < 0 || d.faction === hero.faction) &&
        hero.regions.has(d.region),
    );
  }

  /**
   * Writes a hero into a deed. False where it does not fit, is full, or the hero was elsewhere
   * that year by another deed. Claims are play's, so a record is copied before heroes touch it.
   */
  claim(deed: number, hero: Claimant, fell = false): boolean {
    const d = this.record.deeds[deed];
    if (!this.claims(hero, fell).includes(d) || d.claimants.includes(hero.hero)) return false;
    const elsewhere = this.record.deeds.some(
      (x) => x.year === d.year && x.region !== d.region && x.claimants.includes(hero.hero),
    );
    if (elsewhere) return false;
    d.claimants.push(hero.hero);
    return true;
  }

  /** The kind and number of a reference, checked to exist. */
  exists(ref: EntityRef): boolean {
    const [kind, id] = splitRef(ref);
    const r = this.record;
    const count: Partial<Record<typeof kind, number>> = {
      region: r.regions.capacity.length,
      settlement: r.settlements.length,
      culture: r.cultures.length,
      faith: r.faiths.length,
      shard: r.shards.length,
      realm: r.realms.length,
      dynasty: r.dynasties.length,
      person: r.persons.length,
      war: r.wars.length,
      treaty: r.treaties.length,
      event: r.events.length,
      trace: r.traces.length,
      faction: r.factions.length,
      tribe: r.tribes.length,
      deed: r.deeds.length,
      work: r.works.length,
      treasure: r.treasures.length,
    };
    if (kind === 'cave') return r.caves.some((c) => c.cave === id);
    if (kind === 'feature') return r.features.some((f) => f.feature === id);
    return id >= 0 && id < (count[kind] ?? 0);
  }
}
