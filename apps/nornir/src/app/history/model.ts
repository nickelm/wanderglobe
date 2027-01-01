/**
 * What the viewer knows: the snapshot, the record and the ways of asking both, with the lists
 * that the map, the timeline and the panel share. Nothing here draws.
 */
import { CAVE_KINDS } from '../../history/snapshot/format';
import type { HistorySnapshot } from '../../history/snapshot/format';
import { Chronicle } from '../../history/chronicle/chronicle';
import { nameIdOf, nameOf, plain, splitRef } from '../../history/chronicle/prose';
import { aliveAt, lastAt, Timeline } from '../../history/record/timeline';
import type {
  Aspect,
  StartCandidate,
  CaveHistory,
  Deed,
  Effect,
  EntityKind,
  EntityRef,
  EventKind,
  FallCause,
  FloorState,
  HistoryEvent,
  HistoryRecord,
  ProposedEdit,
  Realm,
  Trace,
  War,
  WorkFate,
  WorkKind,
} from '../../history/record/types';
import { about, count, plural } from './dom';

export const LAYERS = [
  'realms',
  'races',
  'cultures',
  'faiths',
  'people',
  'corruption',
  'schools',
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
  /** The tribe of today a region is home to, −1 for none. */
  readonly tribeOf: Int16Array;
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
    this.tribeOf = new Int16Array(this.regions).fill(-1);
    for (const t of record.tribes) for (const r of t.regions) this.tribeOf[r] = t.id;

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
    const [kind, id] = splitRef(ref);
    const deed = kind === 'deed' ? this.record.deeds[id] : undefined;
    return deed ? plain(this.record, deed.what, deed.year) : nameOf(this.record, ref, year);
  }

  /** What each realm took of the others in a war, by the districts that changed hands. */
  landTaken(war: number): { realm: number; regions: number }[] {
    const { owner } = this.record.regions;
    const taken = new Map<number, Set<number>>();
    for (let i = 0; i < owner.year.length; i++) {
      const realm = owner.value[i];
      if (realm < 0 || this.record.events[owner.event[i]]?.war !== war) continue;
      const set = taken.get(realm);
      if (set) set.add(owner.region[i]);
      else taken.set(realm, new Set([owner.region[i]]));
    }
    return [...taken].map(([realm, regions]) => ({ realm, regions: regions.size }));
  }

  /** A cave of the record by the snapshot's number. */
  cave(id: number): CaveHistory | undefined {
    return this.record.caves.find((c) => c.cave === id);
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
      case 'work': {
        const w = r.works[id];
        return [w.begun, w.ended < 0 ? this.end : w.ended];
      }
      case 'treasure': {
        const { made, places } = r.treasures[id];
        const last = places[places.length - 1];
        return [made, last.state === 'gone' ? last.year : this.end];
      }
      case 'cave': {
        const uses = this.cave(id)?.uses ?? [];
        const last = uses[uses.length - 1];
        return last ? [uses[0].from, last.to < 0 ? this.end : last.to] : null;
      }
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
      case 'work':
        return [...new Set([...this.record.works[id].regions, ...this.record.works[id].reach])];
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

  /** Of some regions, the one nearest the middle of them all. */
  private middleOf(regions: readonly number[]): readonly number[] | null {
    const dirs = regions.map((r) => this.regionDir(r));
    const sum = [0, 1, 2].map((k) => dirs.reduce((n, d) => n + d[k], 0));
    let best: readonly number[] | null = null;
    let most = -Infinity;
    for (const d of dirs) {
      const near = d[0] * sum[0] + d[1] * sum[1] + d[2] * sum[2];
      if (near > most) [best, most] = [d, near];
    }
    return best;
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
      case 'work':
        return r.works[id].dir;
      case 'treasure': {
        const at = lastAt(r.treasures[id].places, year) ?? r.treasures[id].places[0];
        return at && at.state !== 'gone' ? r.settlements[at.settlement].dir : null;
      }
      case 'cave':
        return this.cave(id)?.dir ?? null;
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
      case 'dynasty': {
        const { realms } = r.dynasties[id];
        const realm = realms.filter((x) => r.realms[x].born <= year).at(-1) ?? realms[0];
        return realm === undefined ? null : this.placeOf(`realm/${realm}`, year);
      }
      case 'person': {
        // At the court they ruled from; else where they were last heard of by then, in the war they
        // fought in, or at home.
        const p = r.persons[id];
        const ruled = p.roles
          .filter((x) => x.ref.startsWith('realm/'))
          .map((x) => ({ ...x, year: x.from }));
        const role = lastAt(ruled, year) ?? ruled[0];
        if (role) {
          const last = role.to < 0 ? year : Math.min(year, role.to);
          return this.placeOf(role.ref, Math.max(role.from, last));
        }
        const known = this.chronicle.of(ref).filter((e) => e.region >= 0);
        const e = known.filter((x) => x.year <= year).at(-1) ?? known[0];
        if (e) return this.whereIs(e);
        if (p.roles[0]) return this.placeOf(p.roles[0].ref, p.roles[0].from);
        if (p.parents.length > 0) return this.placeOf(`person/${p.parents[0]}`, year);
        return p.dynasty < 0 ? null : this.placeOf(`dynasty/${p.dynasty}`, year);
      }
      default:
        return this.middleOf(this.regionsOf(ref, year));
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
      const name = this.name(ref);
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
    for (const x of r.works)
      put('work', x.id, `${WORK_WORDS[x.kind]}, ${FATE_WORDS[x.fate]}, begun ${x.begun}`, 1.6);
    for (const x of r.treasures) put('treasure', x.id, `${x.kind}, made ${x.made}`, 1.1);
    // A cave has a page of its own, and a work too, which their traces would only say again.
    const built = new Set(r.works.map((x) => x.trace));
    for (const x of r.traces)
      if (x.kind !== 'cave' && !built.has(x.id)) put('trace', x.id, `${x.kind}, ${x.made}`, 0.3);
    for (const x of r.caves) put('cave', x.cave, CAVE_KINDS[this.snapshot.caves.kind[x.cave]], 0.4);
    for (const x of r.deeds) put('deed', x.id, `deed, ${x.year}, ${deedLevels(x)}`, 0.3);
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

  /** The schools of magic strong enough to notice in a region today, the strongest first. */
  magicOf(region: number): { shard: number; aspect: Aspect; strength: number }[] {
    return this.record.schools
      .map((x) => ({
        shard: x.shard,
        aspect: this.record.shards[x.shard].aspect,
        strength: x.strength[region] / 255,
      }))
      .filter((x) => x.strength >= 0.05)
      .sort((a, b) => b.strength - a.strength);
  }
  magicWords(region: number): string {
    const schools = this.magicOf(region).map((x) => `${x.aspect} ${Math.round(100 * x.strength)}%`);
    const hybrids = this.record.hybrids.filter((x) => x.regions.includes(region));
    if (schools.length === 0) return 'no school reaches here';
    return (
      schools.join(', ') +
      (hybrids.length > 0
        ? `; here grows ${hybrids.map((x) => `${x.kind}, called ${this.record.names[x.name].text}`).join(' and ')}`
        : '')
    );
  }
  /** What speaks for a start, in a few words. */
  startWords(c: StartCandidate): string {
    const f = this.snapshot.features.find((x) => x.id === c.landmark);
    const named = f && this.record.features.some((x) => x.feature === f.id);
    const p = c.parts;
    return [
      p.climate > 0.8 ? 'mild' : p.climate > 0.5 ? 'fair weather' : 'harsh weather',
      p.gentle > 0.7 ? 'gentle ground' : p.gentle > 0.4 ? 'hilly' : 'steep',
      p.water >= 0.8 ? 'by the water' : null,
      f
        ? `under ${named ? this.name(`feature/${f.id}`, this.end) : `a ${f.wonder ?? f.kind}`}`
        : p.landmark > 0.3
          ? 'high land on the horizon'
          : null,
      c.enemy < 0 ? 'no enemy can come' : `${count(c.enemy)} km from an enemy`,
    ]
      .filter((x) => x !== null)
      .join(', ');
  }
}

export const WORK_WORDS: Readonly<Record<WorkKind, string>> = {
  canal: 'ship canal',
  dam: 'dam',
  wall: 'long wall',
  mound: 'great mound',
  causeway: 'causeway',
  terraces: 'terraces',
  drain: 'drained marsh',
};
export const FATE_WORDS: Readonly<Record<WorkFate, string>> = {
  building: 'still being built',
  'given up': 'never finished',
  standing: 'standing',
  failed: 'lost',
};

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
  'town-raises': 'a town builds',
  'town-struck': 'a town struck',
  'town-mends': 'a town mended',
  'town-quarrel': 'a quarrel of towns',
  'town-tale': 'a tale of a town',
  'town-fails': 'a town failing',
  'treasure-made': 'a treasure made',
  'treasure-moved': 'a treasure moved',
  'treasure-tale': 'a tale of a treasure',
  'treasure-lost': 'a treasure lost',
  'treasure-found': 'a treasure found',
  'riddle-clue': 'a clue',
  'riddle-solved': 'a question answered',
  'estate-built': 'a country house',
  'estate-left': 'a country house left',
  'aqueduct-built': 'water for a town',
  'aqueduct-lost': 'an aqueduct fails',
  'aqueduct-mended': 'an aqueduct mended',
  'hall-deepened': 'a hall dug deeper',
  'hall-warned': 'a hall in trouble',
  'hall-mended': 'a hall mended',
  'hall-besieged': 'an army before a hall',
  'hall-holds': 'a hall holds out',
  'hall-falls': 'fall of a hall',
  'hall-sealed': 'a hall walled up',
  'hall-held': 'something in a fallen hall',
  'hall-wastes': 'out of a fallen hall',
  'hall-retaken': 'a hall won back',
  'deep-road': 'a deep road',
  'deep-road-closed': 'a deep road walled up',
  'tenancy-begins': 'terms with those below',
  'tenancy-ends': 'terms at an end',
  'cave-used': 'a cave taken',
  'cave-left': 'a cave left',
  'tribe-named': 'a tribe',
  'realm-joins': 'union',
  'realm-secedes': 'secession',
  'realm-falls': 'fall of a realm',
  'empire-proclaimed': 'empire',
  'capital-moved': 'new capital',
  submission: 'homage',
  'war-ends': 'peace',
  'road-built': 'road',
  'fleet-lost': 'a fleet lost',
  'work-begun': 'a great work begun',
  'work-finished': 'a great work done',
  'work-given-up': 'a great work given up',
  'work-fails': 'a great work lost',
};
export const kindWord = (kind: EventKind): string => KIND_WORDS[kind] ?? kind.replaceAll('-', ' ');

/** What an event is called: land nobody ruled is no union of realms. */
export const eventWord = (e: HistoryEvent): string =>
  e.kind === 'realm-joins' && !e.who.some((w) => w.role === 'joined')
    ? 'new land'
    : kindWord(e.kind);

export const deedLevels = (d: Deed): string => `levels ${d.levels[0]} to ${d.levels[1]}`;

const BEGAN: Partial<Record<EntityKind, string>> = {
  shard: 'fell',
  culture: 'came to be',
  tribe: 'came to be',
  faction: 'came to be',
  war: 'began',
  work: 'was begun',
};
const ENDED: Partial<Record<EntityKind, string>> = {
  realm: 'came to an end',
  culture: 'faded',
  dynasty: 'died out',
};

/** "about 1,200", or the number itself where it is small enough to have been counted. */
const some = (n: number): string =>
  n < 100 ? String(n) : `about ${about(Math.round(n / 10) * 10)}`;
const lives = (n: number): string => (n === 1 ? 'one life' : `${some(n)} lives`);

/** What an event did to an entity, to stand after its name: "lost 4 districts". */
export function effectWords(x: Effect): string {
  const [kind] = splitRef(x.ref);
  const n = Math.abs(x.amount ?? 0);
  const text = x.text ?? '';
  if (/^districts?$/.test(text)) return `${x.what} ${plural(n, 'district')}`;
  // "4 districts where the ground beneath the fields owed it something"
  if (/^districts /.test(text)) return `${x.what} ${plural(n, 'district')} ${text.slice(10)}`;
  if (/^people\b/.test(text)) return `${x.what} ${some(n)} ${text}`;
  if (text === 'fallen') return `took ${lives(n)}`;
  if (text === 'dead in all') return n > 0 ? `took ${lives(n)} in all` : 'took no life';
  if (text === 'again') return 'was founded again';
  if (text === 'city') return `became a city, of ${some(n)} people`;
  if (text === 'the rule') return 'came to rule';
  if (text === 'faith') return 'took up the faith';
  if (/^(chiefdom|kingdom|league|theocracy|empire)$/.test(text))
    return `became ${text === 'empire' ? 'an' : 'a'} ${text}`;
  if (kind === 'treaty') {
    if (x.what === 'ended') return 'came to an end';
    return text === 'an alliance' ? 'was sworn' : `began: ${text}`;
  }
  if (kind === 'war' && x.what === 'founded') return 'began';
  // "the throne", "a vassal", "30% of its harvests": things to have or to lose.
  if ((x.what === 'gained' || x.what === 'lost') && /^(the|an?|its|part|what|\d+%) /.test(text))
    return `${x.what} ${text}`;
  // Those who came to help and did not go home are the one count a text of its own has.
  if (text)
    return kind === 'settlement' && x.what === 'lost' && n >= 1 ? `${text}, ${n} in all` : text;
  if (x.what === 'founded') {
    const land = kind === 'realm' && n >= 1 ? `, with ${plural(n, 'district')}` : '';
    return `${BEGAN[kind] ?? 'was founded'}${land}`;
  }
  if (x.what === 'ended') {
    const land = kind === 'realm' && n >= 1 ? `, with ${plural(n, 'district')} left` : '';
    return `${ENDED[kind] ?? 'ended'}${land}`;
  }
  if (x.what === 'ruined') return `fell to ruin${n >= 1 ? `, ${some(n)} people dead or fled` : ''}`;
  if (kind === 'settlement' && n >= 1)
    return x.what === 'lost' ? `lost ${some(n)} people` : `had ${some(n)} people now`;
  return x.what;
}

/** How old a trace is: since it was left, where it was kept for a while. */
export const traceAge = (t: Trace): string =>
  t.left > t.made ? `left ${plural(t.age, 'year')} ago` : `${plural(t.age, 'year')} old`;

export const FLOOR_WORDS: Readonly<Record<FloorState, string>> = {
  open: 'open',
  drowned: 'under water',
  collapsed: 'full of rock',
  dark: 'dark',
};
export const FALL_WORDS: Readonly<Record<FallCause, string>> = {
  water: 'water',
  collapse: 'the weight of the rock',
  greed: 'its own riches',
  siege: 'an army',
  plague: 'a sickness',
  vein: 'an empty vein',
};
export const ordinal = (n: number): string =>
  n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th';

/** Numbers of an edit that are no lengths. */
const NO_METERS: ReadonlySet<string> = new Set(['walls', 'neck', 'dam', 'steps']);
/** What an edit asks of the ground, in words; places and caves as references (`{settlement/3}`). */
export function editWords(record: HistoryRecord, edit: ProposedEdit): string {
  const nth = (n: number): string => `${n}${ordinal(n)}`;
  const span = ([a, b]: readonly [number, number]): string =>
    a === b ? `the ${nth(a)} level` : `the ${nth(a)} to the ${nth(b)} level`;
  const cave = (id: number): string =>
    record.caves.some((c) => c.cave === id) ? `{cave/${id}}` : 'a cave';
  const own: Partial<Record<string, (v: never) => string>> = {
    ends: (v: [number, number]) => `from {settlement/${v[0]}} to {settlement/${v[1]}}`,
    out: () => 'facing outward',
    levels: (n: number) => plural(n, 'level'),
    cave: (id: number) => `opening into ${cave(id)}`,
    floors: (v: { level: number; state: FloorState }[]) =>
      v.map((f) => `the ${nth(f.level)} level ${FLOOR_WORDS[f.state]}`).join(', '),
    gates: (v: { kind: string; state: string; cave?: number; to?: number }[]) =>
      v
        .map(
          (g) =>
            `${g.kind === 'gate' ? 'the gate' : `a ${g.kind}`}${g.cave === undefined ? '' : ` through ${cave(g.cave)}`}${g.to === undefined ? '' : ` to {settlement/${g.to}}`} ${g.state}`,
        )
        .join(', '),
    holder: (x: { name: string; levels: [number, number] }) => `${x.name} on ${span(x.levels)}`,
    fell: (cause: FallCause) => `fallen by ${FALL_WORDS[cause]}`,
    built: (n: number) => `built ${Math.round(100 * n)}%`,
  };
  return Object.entries(edit)
    .filter(([k]) => k !== 'call')
    .map(([k, v]) => {
      const say = own[k];
      if (say) return say(v as never);
      if (Array.isArray(v))
        return typeof v[0] === 'number'
          ? `${k} of ${plural(v.length / 3, 'point')}`
          : `${k} in ${plural(v.length, 'stretch', 'stretches')}`;
      if (typeof v === 'number') return `${k} ${count(v)}${NO_METERS.has(k) ? '' : ' m'}`;
      if (typeof v === 'boolean') return v ? k : `no ${k}`;
      return String(v);
    })
    .join(', ');
}
