/**
 * What the viewer knows: the snapshot, the record and the ways of asking both, with the lists
 * that the map, the timeline and the panel share. Nothing here draws.
 */
import type { HistorySnapshot } from '../../history/snapshot/format';
import { Chronicle } from '../../history/chronicle/chronicle';
import { nameIdOf, nameOf, splitRef } from '../../history/chronicle/prose';
import { aliveAt, lastAt, Timeline } from '../../history/record/timeline';
import type {
  EntityKind,
  EntityRef,
  EventKind,
  HistoryEvent,
  HistoryRecord,
  Realm,
  War,
} from '../../history/record/types';

export const LAYERS = [
  'realms',
  'cultures',
  'faiths',
  'people',
  'corruption',
  'factions',
  'land',
] as const;
export type Layer = (typeof LAYERS)[number];

/** A fight on the map: a battle or a siege. */
export interface Fight {
  event: number;
  war: number;
  year: number;
  siege: boolean;
  dir: readonly number[];
}

/** A sickness and the lands it went through, by the year it came to them. */
export interface Outbreak {
  events: number[];
  from: number;
  to: number;
  regions: Map<number, number>;
}

/** The world as it stood at the end of a year. */
export interface YearState {
  year: number;
  owner: Int16Array<ArrayBuffer>;
  culture: Int16Array<ArrayBuffer>;
  faith: Int16Array<ArrayBuffer>;
  people: Float32Array<ArrayBuffer>;
  corruption: Float32Array<ArrayBuffer>;
  /** Per realm: regions held, people, and the realm it answers to or −1. */
  held: Int32Array;
  folk: Float64Array;
  overlord: Int16Array;
}

/** An entity as the search box and the lists show it. */
export interface Entry {
  ref: EntityRef;
  name: string;
  /** Lower case, with every former name, for matching. */
  key: string;
  note: string;
  weight: number;
}

/** How long a battle's mark and a sickness stay on the map (years). */
export const FIGHT_YEARS = 10;
const SICK_YEARS = 6;

export class Model {
  readonly timeline: Timeline;
  readonly chronicle: Chronicle;
  readonly regions: number;
  readonly start: number;
  readonly end: number;
  readonly fights: Fight[] = [];
  readonly outbreaks: Outbreak[] = [];
  /** Regions a war was fought in or over. */
  readonly warRegions: Set<number>[];
  readonly factionOf: Int16Array;
  readonly totalArea: number;
  /** Neighbors of region r: [starts[r], starts[r + 1]) of `near`. */
  readonly nearStarts: Uint32Array;
  readonly near: Int16Array;
  readonly state: YearState;
  private entries: Entry[] | null = null;
  private readonly years: Int32Array;

  constructor(
    readonly snapshot: Readonly<HistorySnapshot>,
    readonly record: HistoryRecord,
  ) {
    this.timeline = new Timeline(record);
    this.chronicle = new Chronicle(record);
    this.regions = snapshot.regions.count;
    this.start = record.startYear;
    this.end = record.endYear;
    this.totalArea = snapshot.regions.area.reduce((a, b) => a + b, 0);
    this.years = Int32Array.from(record.events, (e) => e.year);

    const { a, b, count } = snapshot.edges;
    this.nearStarts = new Uint32Array(this.regions + 1);
    for (let k = 0; k < count; k++) {
      this.nearStarts[a[k] + 1]++;
      this.nearStarts[b[k] + 1]++;
    }
    for (let r = 0; r < this.regions; r++) this.nearStarts[r + 1] += this.nearStarts[r];
    const fill = this.nearStarts.slice();
    this.near = new Int16Array(count * 2);
    for (let k = 0; k < count; k++) {
      this.near[fill[a[k]]++] = b[k];
      this.near[fill[b[k]]++] = a[k];
    }

    this.warRegions = record.wars.map((w) => {
      const set = new Set<number>();
      if (w.goal >= 0) set.add(w.goal);
      return set;
    });
    const sick = new Map<number, Outbreak>();
    for (const e of record.events) {
      if (e.war !== undefined && e.region >= 0) {
        if (e.kind === 'battle' || e.kind === 'siege' || e.kind === 'conquest')
          this.warRegions[e.war].add(e.region);
        if (e.kind === 'battle' || e.kind === 'siege')
          this.fights.push({
            event: e.id,
            war: e.war,
            year: e.year,
            siege: e.kind === 'siege',
            dir: this.whereIs(e),
          });
      }
      if (e.kind === 'plague') {
        // One name is one sickness; without a name, the event it came from tells.
        const from = e.because.find(
          (c): c is { event: number; how: string } =>
            'event' in c && record.events[c.event].kind === 'plague',
        );
        const known = from
          ? sick.get(from.event)
          : [...sick.values()].find(
              (o) => e.name !== undefined && record.events[o.events[0]].name === e.name,
            );
        const o: Outbreak = known ?? { events: [], from: e.year, to: e.year, regions: new Map() };
        if (!known) this.outbreaks.push(o);
        sick.set(e.id, o);
        o.events.push(e.id);
        o.to = Math.max(o.to, e.year);
        const add = (r: number, year = e.year): void => {
          if (r >= 0 && !o.regions.has(r)) o.regions.set(r, year);
          o.to = Math.max(o.to, year);
        };
        add(e.region);
        for (const x of e.effects) {
          const [kind, id] = splitRef(x.ref);
          if (kind === 'region') add(id, x.year);
          else if (kind === 'settlement') add(record.settlements[id].region, x.year);
        }
      }
    }

    this.factionOf = new Int16Array(this.regions).fill(-1);
    for (const f of record.factions) for (const r of f.regions) this.factionOf[r] = f.id;

    this.state = {
      year: NaN,
      owner: new Int16Array(this.regions),
      culture: new Int16Array(this.regions),
      faith: new Int16Array(this.regions),
      people: new Float32Array(this.regions),
      corruption: new Float32Array(this.regions),
      held: new Int32Array(record.realms.length),
      folk: new Float64Array(record.realms.length),
      overlord: new Int16Array(record.realms.length),
    };
  }

  /** The direction an event is told of: its settlement, or the middle of its region. */
  whereIs(e: HistoryEvent): readonly number[] {
    if (e.settlement !== undefined) return this.record.settlements[e.settlement].dir;
    return this.regionDir(Math.max(0, e.region));
  }
  regionDir(r: number): number[] {
    const d = this.snapshot.regions.dir;
    return [d[3 * r], d[3 * r + 1], d[3 * r + 2]];
  }

  /** Brings `state` to a year. */
  at(year: number): YearState {
    const s = this.state;
    if (s.year === year) return s;
    s.year = year;
    const t = this.timeline;
    t.owner.at(year, s.owner);
    t.culture.at(year, s.culture);
    t.faith.at(year, s.faith);
    t.people(year, s.people);
    t.corruption(year, s.corruption);
    s.held.fill(0);
    s.folk.fill(0);
    for (let r = 0; r < this.regions; r++) {
      const o = s.owner[r];
      if (o < 0) continue;
      s.held[o]++;
      s.folk[o] += s.people[r];
    }
    for (const realm of this.record.realms) {
      const over = aliveAt(realm, year) ? (lastAt(realm.overlords, year)?.realm ?? -1) : -1;
      s.overlord[realm.id] = over >= 0 && s.held[over] > 0 ? over : -1;
    }
    return s;
  }

  /** The realm at the top of a realm's chain of homage. */
  sovereign(s: YearState, realm: number): number {
    for (let k = 0; k < 8 && s.overlord[realm] >= 0; k++) realm = s.overlord[realm];
    return realm;
  }

  /** Index of the first event after a year. */
  after(year: number): number {
    let lo = 0;
    let hi = this.years.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.years[mid] <= year) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  warsAt(year: number): War[] {
    return this.record.wars.filter((w) => w.start <= year && (w.end < 0 || w.end >= year));
  }
  realmsAt(year: number): Realm[] {
    const s = this.at(year);
    return this.record.realms
      .filter((r) => s.held[r.id] > 0)
      .sort((a, b) => s.held[b.id] - s.held[a.id] || a.id - b.id);
  }
  fightsNear(year: number): Fight[] {
    return this.fights.filter((f) => f.year <= year && f.year > year - FIGHT_YEARS);
  }
  /** Regions where a sickness rages in a year. */
  sickAt(year: number): Set<number> {
    const out = new Set<number>();
    for (const o of this.outbreaks) {
      if (o.from > year || o.to + SICK_YEARS < year) continue;
      for (const [r, y] of o.regions) if (y <= year && year <= y + SICK_YEARS) out.add(r);
    }
    return out;
  }
  outbreaksAt(year: number): Outbreak[] {
    return this.outbreaks.filter((o) => o.from <= year && year <= o.to + SICK_YEARS);
  }

  name(ref: string, year = this.end): string {
    return nameOf(this.record, ref, year);
  }

  /** When an entity was, first year and last; the last is the end where it still is. */
  spanOf(ref: EntityRef): [from: number, to: number] | null {
    const [kind, id] = splitRef(ref);
    const r = this.record;
    const life = (x: { born: number; died: number }): [number, number] => [
      x.born,
      x.died < 0 ? this.end : x.died,
    ];
    switch (kind) {
      case 'realm':
        return life(r.realms[id]);
      case 'person':
        return life(r.persons[id]);
      case 'dynasty':
        return life(r.dynasties[id]);
      case 'culture':
        return life(r.cultures[id]);
      case 'faith':
        return life(r.faiths[id]);
      case 'settlement': {
        const s = r.settlements[id];
        const last = s.states[s.states.length - 1];
        return [s.founded, last?.state === 'ruined' ? last.year : this.end];
      }
      case 'shard':
        return [r.shards[id].fell, this.end];
      case 'war':
        return [r.wars[id].start, r.wars[id].end < 0 ? this.end : r.wars[id].end];
      case 'trace':
        return [r.traces[id].made, this.end];
      case 'event':
        return [r.events[id].year, r.events[id].year];
      case 'deed':
        return [r.deeds[id].year, r.deeds[id].year];
      default:
        return null;
    }
  }

  /** Regions an entity has or had in a year, to outline on the map. */
  regionsOf(ref: EntityRef, year: number): number[] {
    const [kind, id] = splitRef(ref);
    const s = this.at(year);
    const where = (map: Int16Array): number[] => {
      const out: number[] = [];
      for (let r = 0; r < this.regions; r++) if (map[r] === id) out.push(r);
      return out;
    };
    switch (kind) {
      case 'region':
        return [id];
      case 'realm':
        return where(s.owner);
      case 'culture':
        return where(s.culture);
      case 'faith':
        return where(s.faith);
      case 'faction':
        return this.record.factions[id].regions;
      case 'tribe':
        return this.record.tribes[id].regions;
      case 'war':
        return [...this.warRegions[id]];
      case 'feature':
        return this.snapshot.features.find((f) => f.id === id)?.regions ?? [];
      case 'event': {
        const o = this.outbreaks.find((x) => x.events.includes(id));
        if (o) return [...o.regions.keys()];
        // What it struck, district by district: an eruption, a stirring shard.
        const struck = this.record.events[id].effects
          .map((x) => splitRef(x.ref))
          .filter(([k]) => k === 'region')
          .map(([, r]) => r);
        return struck.length > 1 ? [...new Set(struck)] : [];
      }
      default:
        return [];
    }
  }

  /** A point to show an entity at. */
  placeOf(ref: EntityRef, year: number): readonly number[] | null {
    const [kind, id] = splitRef(ref);
    const r = this.record;
    switch (kind) {
      case 'settlement':
        return r.settlements[id].dir;
      case 'shard':
        return r.shards[id].dir;
      case 'trace':
        return r.traces[id].dir;
      case 'event':
        return r.events[id].region >= 0 ? this.whereIs(r.events[id]) : null;
      case 'deed':
        return this.regionDir(r.deeds[id].region);
      case 'tribe':
        return this.regionDir(r.tribes[id].home);
      case 'realm': {
        const capital = lastAt(r.realms[id].capitals, year) ?? r.realms[id].capitals[0];
        return capital && capital.settlement >= 0 ? r.settlements[capital.settlement].dir : null;
      }
      default: {
        const all = this.regionsOf(ref, year);
        return all.length > 0 ? this.regionDir(all[0]) : null;
      }
    }
  }

  /** Everything with a name. */
  search(query: string, limit = 12): Entry[] {
    this.entries ??= this.index();
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const scored: { e: Entry; score: number }[] = [];
    for (const e of this.entries) {
      let score = e.weight;
      let all = true;
      for (const w of words) {
        const at = e.key.indexOf(w);
        if (at < 0) {
          all = false;
          break;
        }
        // A word that begins a name counts for more than one inside it.
        score += at === 0 ? 4 : /[\s'’-]/.test(e.key[at - 1]) ? 2.5 : 0;
      }
      if (all) scored.push({ e, score });
    }
    return scored
      .sort((a, b) => b.score - a.score || a.e.name.length - b.e.name.length)
      .slice(0, limit)
      .map((s) => s.e);
  }

  private index(): Entry[] {
    const r = this.record;
    const out: Entry[] = [];
    const years = (from: number, to: number): string => `${from}–${to < 0 ? 'today' : to}`;
    const put = (kind: EntityKind, id: number, note: string, weight: number): void => {
      const ref: EntityRef = `${kind}/${id}`;
      const name = nameOf(r, ref);
      if (name === '?') return;
      const said = new Set([name]);
      const add = (n: number): void => {
        const x = r.names[n];
        if (!x) return;
        said.add(x.text);
        said.add(x.native);
        for (const f of x.forms) said.add(f.text);
      };
      add(nameIdOf(r, ref));
      if (kind === 'realm') r.realms[id].names.forEach((n) => add(n.name));
      if (kind === 'settlement') r.settlements[id].names.forEach((n) => add(n.name));
      const key = [...said]
        .join(' ')
        .toLowerCase()
        .replace(/\bthe /g, '');
      out.push({ ref, name, key, note, weight });
    };
    for (const x of r.realms)
      put('realm', x.id, `${x.government}, ${years(x.born, x.died)}`, 1 + x.peakRegions / 100);
    for (const x of r.shards) put('shard', x.id, `shard of ${x.aspect}`, 2.5);
    for (const x of r.factions) put('faction', x.id, 'faction today', 2.4);
    for (const x of r.tribes) put('tribe', x.id, 'tribe today', 1.5);
    for (const x of r.cultures) put('culture', x.id, `people, ${years(x.born, x.died)}`, 2);
    for (const x of r.faiths) put('faith', x.id, `faith, ${years(x.born, x.died)}`, 1.8);
    for (const x of r.wars) put('war', x.id, `war, ${years(x.start, x.end)}`, 1.2);
    for (const x of r.dynasties) put('dynasty', x.id, `dynasty, ${years(x.born, x.died)}`, 1);
    for (const x of r.settlements) {
      const last = x.states[x.states.length - 1]?.state;
      put(
        'settlement',
        x.id,
        `${last === 'ruined' ? 'ruin' : 'settlement'}, founded ${x.founded}`,
        0.6 + Math.min(1, x.peak / 20_000),
      );
    }
    for (const x of r.persons) {
      const role = x.roles[0]?.role;
      put('person', x.id, `${role ? `${role}, ` : ''}${years(x.born, x.died)}`, role ? 0.8 : 0.2);
    }
    for (const x of r.traces) put('trace', x.id, `${x.kind}, ${x.made}`, 0.3);
    for (const x of r.features) {
      const f = this.snapshot.features.find((g) => g.id === x.feature);
      put('feature', x.feature, f?.wonder ?? f?.kind ?? 'place', 0.5);
    }
    for (const e of r.events) {
      if (e.name === undefined) continue;
      put('event', e.id, `${kindWord(e.kind)}, ${e.year}`, 0.4);
    }
    return out;
  }
}

/** Kinds of event whose code does not read as English. */
const KIND_WORDS: Partial<Record<EventKind, string>> = {
  sundering: 'the sundering',
  'shard-fall': 'a shard falls',
  'people-arises': 'a people arises',
  'people-divides': 'a people divides',
  'settlement-founded': 'founding',
  'settlement-grows': 'growth',
  'settlement-abandoned': 'abandonment',
  'settlement-sacked': 'sack',
  'settlement-refounded': 'refounding',
  'settlement-declines': 'decline',
  'tribe-named': 'a tribe',
  'realm-joins': 'union',
  'realm-secedes': 'secession',
  'realm-falls': 'fall of a realm',
  'empire-proclaimed': 'empire',
  'capital-moved': 'new capital',
  submission: 'homage',
  'war-ends': 'peace',
  'road-built': 'road',
};
export const kindWord = (kind: EventKind): string => KIND_WORDS[kind] ?? kind.replaceAll('-', ' ');
