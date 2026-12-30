/**
 * The state of a run: the record as it grows, the values of the present year, and the few ways of
 * changing either. Every stage works through `Sim`, so that a change always has its event, an event
 * always has its causes, and the causes know what they led to.
 */
import { raceName, wayOf } from '../record/kinds';
import type { Base, Way } from '../record/kinds';
import { rng } from '@nickelm/wanderglobe/core';
import type { Rng } from '@nickelm/wanderglobe/core';
import type { ConceptId, NamingService, NameId, NameReason, NameType } from '../../naming/types';
import { clamp, clamp01 } from '../maths';
import type {
  Age,
  CaveHistory,
  Cause,
  ChangeLog,
  Culture,
  Deed,
  DeepRoad,
  Dynasty,
  Effect,
  EventKind,
  Faith,
  FeatureNames,
  HistoryEvent,
  Participant,
  Person,
  Realm,
  Settlement,
  SettlementState,
  Shard,
  Traits,
  Tenancy,
  Treaty,
  War,
  PeopleKind,
} from '../record/types';
import type { LiveHall } from './halls';
import type { LiveWork } from './greatWorks';
import type { Dwelling, Land, Site } from './land';
import type { Stratum } from './below';
import { DWELLS, UnderLand } from './under';
import { WorkedLand } from './workedLand';
import type { TownLife } from './towns';
import type { Monument, Road } from './works';

export const YEARS = 3000;
/** Growth, migration and borders move in steps of this many years; people and wars year by year. */
export const TICK = 5;
export const SAMPLE_YEARS = 25;
/** The longest crossing (km of travel) that makes neighbors of two shores, and that armies dare. */
export const STRAIT = 90;

/** Something that hurt or helped, kept to be named as a cause later. */
export interface Blow {
  event: number;
  year: number;
  /** Completes "because …". */
  how: string;
  /** How hard it struck, 0..1; it fades by half in 25 years. */
  force: number;
  /** Of those in its region, the only ones it struck: who live in this way; all without it. */
  dwelling?: Dwelling;
}

export interface LiveRealm {
  id: number;
  rec: Realm;
  regions: number[];
  capital: number;
  capitalRegion: number;
  /** Travel cost from the capital, over land that is not another's and by sea. */
  far: Float64Array;
  /** The mutable twins of the record's fields. */
  ruler: number;
  dynasty: number;
  /** The event that brought the ruler to power. */
  since: number;
  stress: number;
  cohesion: number;
  people: number;
  overlord: number;
  vassals: Set<number>;
  wars: Set<number>;
  /** What has befallen it. */
  blows: Blow[];
  /** Year of its last war's end, and of its last great work. */
  lastWar: number;
  lastWork: number;
  /** Year it last began or ended one of the great works, and the people at work on one now. */
  lastGreat: number;
  hands: number;
  /** The last fleet it lost on the long way round a neck of its own. */
  fleet?: { neck: number; event: number; war: number };
  /** Neighbors: realm id → regions of theirs that touch ours. */
  neighbors: Map<number, number>;
  /** Regions taken by war from others since it was founded, by the loser, and the last such event. */
  conquered: Map<number, { n: number; event: number }>;
  goods: string[];
  /** Which state of the ways `far` was measured over (`WorkedLand.revision`). */
  surveyed: number;
  /** Who rules for a ruler not yet grown, −1 for none. */
  regent: number;
  /** The grown heir a usurper put aside last, and the event. */
  pretender?: { person: number; event: number };
  /** The bare name its titles are made with: "the Kingdom of {country}". */
  country: NameId;
  /** The event in which its court last took up a faith, and which faith. */
  tookFaith?: { faith: number; event: number };
}

export interface LivePerson {
  rec: Person;
  /** Gifts, 0..1: for war, for rule, for the unseen. */
  martial: number;
  /** A captain without an equal: they take more than anyone after them can hold. */
  conqueror: boolean;
  craft: number;
  piety: number;
  children: number[];
  /** How many children they would have, −1 until asked, and the year up to which births are settled. */
  wanted: number;
  settled: number;
  /** The year they married, −1 before. */
  wed: number;
  /** The year age would take them. */
  ends: number;
}

/** How two realms stand. */
export interface Relation {
  a: number;
  b: number;
  /** −1..1. */
  opinion: number;
  truce: number;
  alliance: number;
  trade: number;
  /** Land one holds that the other lost, or a throne it could inherit. */
  claims: Claim[];
  /** What one of two allies has not forgiven the other. */
  grudge?: { event: number; how: string };
}

export interface Claim {
  by: number;
  region: number;
  event: number;
  how: string;
  kind: 'land' | 'throne';
  /** The realm both claim to follow, for heirs of one realm who never held the land. */
  heirOf?: number;
  /** The two houses a marriage joined, for a throne: once one is gone or put away, so is the claim. */
  houses?: [number, number];
}

export interface LiveSettlement {
  rec: Settlement;
  site: Site;
  /** How much it draws of its region's people, against the others there. */
  pull: number;
  people: number;
  state: SettlementState;
  /** The people count last written down. */
  noted: number;
  /**
   * What its size is measured by: the most people since its last change of state or the last year
   * no blow of a lifetime weighed on it, when that was and how many events there were by then; and the
   * fewest since it began to decline, and when it last lost any to speak of.
   */
  best: { people: number; year: number; events: number };
  least: { people: number; year: number };
  /** The realm that held it when it was left, −1 for none. */
  leftBy: number;
  /** Years of people's lives spent digging it out, in all; none above ground. */
  dug: number;
  /** Why its ground was given up for good; '' while people may come back to it. */
  spent: string;
  /** What has been told of it, and what is to come: `towns.ts`. */
  life: TownLife;
}

export interface LiveCulture {
  rec: Culture;
  regions: number;
  people: number;
  lastSplit: number;
  /** The event in which it took up its school, −1 before. */
  schooled: number;
  /** The region it is told from: the most peopled one of its homeland. */
  heart: number;
}

export interface LiveFaith {
  rec: Faith;
  regions: number;
  people: number;
  lastSchism: number;
  /** The traits of its founder's people when it was founded, and the event that last left it no district. */
  temper: Traits;
  emptied: number;
}

export interface LiveShard {
  rec: Shard;
  /** Travel cost from it (km), Infinity where none leads. */
  far: Float64Array;
  /** Reach and strength of its corruption now, the strength it rests at, and when it calms. */
  strength: number;
  rest: number;
  calms: number;
  pulse: number;
  fall: number;
  /** How hard it broke out each time, by event. */
  surges: Map<number, number>;
}

/** A word true of what is named, and its weight. */
type Licensed = readonly [concept: ConceptId, weight: number];

class Log {
  private readonly years: number[] = [];
  private readonly regions: number[] = [];
  private readonly values: number[] = [];
  private readonly events: number[] = [];

  add(year: number, region: number, value: number, event: number): void {
    this.years.push(year);
    this.regions.push(region);
    this.values.push(value);
    this.events.push(event);
  }

  /** The event of a region's last change, −1 where it never changed. */
  lastOf(region: number): number {
    return this.events[this.regions.lastIndexOf(region)] ?? -1;
  }

  done(): ChangeLog {
    return {
      year: Int16Array.from(this.years),
      region: Int16Array.from(this.regions),
      value: Int16Array.from(this.values),
      event: Int32Array.from(this.events),
    };
  }
}

export interface EventExtras {
  who?: (readonly [role: string, ref: Participant['ref']])[];
  because: readonly Cause[];
  effects?: readonly Effect[];
  weight?: number;
  settlement?: number;
  war?: number;
  name?: NameId;
}

/**
 * What kind of world a history plays in, drawn once from its seed. Every rule reads its own share,
 * so one world has a few great realms and long peace, and another a hundred quarrels and a plague
 * a century.
 */
export interface Temper {
  /** How often wishes become wars, and how often a conqueror is born. */
  strife: number;
  /** What a realm holds together beyond its merits, in cohesion. */
  grip: number;
  sickness: number;
  weather: number;
  /** How restless the shards are. */
  stir: number;
  /** How fast faiths spread and split. */
  zeal: number;
  /** Most peoples and faiths alive at once. */
  peoples: number;
  faiths: number;
}

function drawTemper(r: Rng): Temper {
  return {
    strife: r.range(0.45, 1.7),
    grip: r.range(-0.07, 0.09),
    sickness: r.range(0.35, 1.8),
    weather: r.range(0.5, 1.6),
    stir: r.range(0.4, 1.7),
    zeal: r.range(0.45, 1.6),
    peoples: 10 + r.int(5),
    faiths: 6 + r.int(8),
  };
}

/** About how many live in a world today; the weights of disasters are set for so many. */
const WORLD = 2_000_000;

export class Sim {
  year = 0;
  /** The land as works have left it: ways, travel, capacity, harbors and goods are asked of it. */
  readonly ground: WorkedLand;
  readonly temper: Temper;

  // The record.
  readonly events: HistoryEvent[] = [];
  readonly shards: LiveShard[] = [];
  readonly cultures: LiveCulture[] = [];
  readonly faiths: LiveFaith[] = [];
  readonly settlements: LiveSettlement[] = [];
  /** Where each settlement is, xyz after xyz, and the year something is due to be told of it: read for all of them every year. */
  readonly spots: number[] = [];
  readonly wakes: number[] = [];
  readonly realms: LiveRealm[] = [];
  readonly dynasties: Dynasty[] = [];
  readonly persons: LivePerson[] = [];
  readonly wars: War[] = [];
  readonly treaties: Treaty[] = [];
  readonly deeds: Deed[] = [];
  readonly features: FeatureNames[] = [];
  /** Caves that someone has used, by the snapshot's number. */
  readonly caves = new Map<number, CaveHistory>();
  readonly ages: Age[] = [];
  readonly ownerLog = new Log();
  /** Since when each culture has a clan in another realm's cradle, by `culture/base`. */
  readonly abroad = new Map<string, number>();
  readonly cultureLog = new Log();
  readonly faithLog = new Log();
  /** The stratum below, where a people lives beneath others or has another lord than they: `below.ts`. */
  readonly belowLog = { owner: new Log(), culture: new Log(), faith: new Log() };
  readonly below: (Stratum | null)[];
  readonly tenancies: Tenancy[] = [];
  /** Halls that had troubles, by settlement; those something holds, by region; and the floor of the hoard of those that have one. */
  readonly halls = new Map<number, LiveHall>();
  readonly heldHalls = new Map<number, number>();
  readonly hoards = new Map<number, number>();
  readonly deepRoads: DeepRoad[] = [];
  god: NameId = 0;

  // The present, per region.
  readonly people: Float64Array;
  readonly owner: Int16Array;
  readonly culture: Int16Array;
  readonly faith: Int16Array;
  /** The event of each region's last change of owner, −1 before the first. */
  readonly lastOwnerEvent: Int32Array;
  /** The same for its people and its faith. */
  readonly lastCultureEvent: Int32Array;
  readonly lastFaithEvent: Int32Array;
  /** The strongest shard's corruption, 0..1, and which shard's it is. */
  readonly corruption: Float32Array;
  readonly corrupter: Int16Array;
  /** The largest minority and its share. */
  readonly minority: Int16Array;
  readonly minorityShare: Float32Array;
  /**
   * How far the people of a region have taken up their rulers' speech, 0..1, where the minority's
   * place is held by a people that lives under or over them; and which culture teaches them.
   */
  readonly taught: Float32Array;
  readonly teacher: Int16Array;
  /** How laid waste the land is, 0..1; it heals. */
  readonly waste: Float32Array;
  /** What the climate leaves of the harvest, 1 in a common year. */
  readonly harvest: Float32Array;
  /** People a region feeds beyond its fields: the court, the ships and the carts bring the bread. */
  readonly fed: Float32Array;
  /** What good terms with those beneath add to what a region feeds, as a share. */
  readonly gives: Float32Array;
  /** When a region last drove out those who lived beneath it. */
  readonly shut = new Map<number, number>();
  /** The realm whose cradle each region is part of, null for neutral land (P-073); empty before year 0. */
  cradle: readonly (Base | null)[] = [];
  /** What people under the ground live on beside the fields: `under.ts`. */
  readonly under: UnderLand;
  readonly blows: Blow[][];
  /** Blows since the towns were last asked what they were like from below. */
  readonly heard: { region: number; event: number; how: string }[] = [];
  /** Settlements that stand, and those that fell, by region. */
  readonly standing: number[][];
  readonly ruined: number[][];
  readonly relations = new Map<number, Relation>();
  readonly monuments: Monument[] = [];
  readonly roads: Road[] = [];
  /** Great works, begun, done and lost, and the pairs of realms that meet by a way one opened. */
  readonly works: LiveWork[] = [];
  readonly joined = new Map<number, number>();
  /** How much the rulers of this world build, against others. */
  readonly industry: number;
  /** Where each battle was fought: the name of the place, and the side the attacker came from. */
  readonly fields = new Map<number, { place: NameId; from: number; culture: number }>();
  /** Cults not yet broken. */
  cults: { region: number; settlement: number; shard: number; event: number; year: number }[] = [];
  /** Words plagues have been named by, so that no two share one while there are others. */
  readonly usedPlagues = new Set<string>();
  /** Realms that stand, in order of founding. */
  living: LiveRealm[] = [];

  private readonly streams = new Map<string, Rng>();
  private readonly usedNames = new Set<string>();

  constructor(
    readonly land: Land,
    readonly names: NamingService,
    readonly seed: string,
    readonly end: number,
  ) {
    const n = land.count;
    this.ground = new WorkedLand(land);
    this.under = new UnderLand(this);
    this.temper = drawTemper(this.rng('temper'));
    this.industry = this.rng('great works/temper').range(0.5, 1.6);
    this.people = new Float64Array(n);
    this.owner = new Int16Array(n).fill(-1);
    this.lastOwnerEvent = new Int32Array(n).fill(-1);
    this.lastCultureEvent = new Int32Array(n).fill(-1);
    this.lastFaithEvent = new Int32Array(n).fill(-1);
    this.culture = new Int16Array(n).fill(-1);
    this.faith = new Int16Array(n).fill(-1);
    this.corruption = new Float32Array(n);
    this.corrupter = new Int16Array(n).fill(-1);
    this.minority = new Int16Array(n).fill(-1);
    this.minorityShare = new Float32Array(n);
    this.taught = new Float32Array(n);
    this.teacher = new Int16Array(n).fill(-1);
    this.waste = new Float32Array(n);
    this.harvest = new Float32Array(n).fill(1);
    this.fed = new Float32Array(n);
    this.gives = new Float32Array(n);
    this.below = Array.from({ length: n }, () => null);
    this.blows = Array.from({ length: n }, () => []);
    this.standing = Array.from({ length: n }, () => []);
    this.ruined = Array.from({ length: n }, () => []);
  }

  /** One stream per stage, so that a stage's draws never move another's. */
  rng(stage: string): Rng {
    let r = this.streams.get(stage);
    if (!r) this.streams.set(stage, (r = rng(this.seed, `history/${stage}`)));
    return r;
  }

  // ---- Events ----

  emit(kind: EventKind, region: number, text: string, x: EventExtras): HistoryEvent {
    // Two events that give the same reason are told once, by the first of them.
    const because: Cause[] = [];
    for (const c of x.because)
      if (
        !('event' in c) ||
        !because.some((d) => 'event' in d && (d.event === c.event || d.how === c.how))
      )
        because.push(c);
    const e: HistoryEvent = {
      id: this.events.length,
      year: this.year,
      kind,
      region,
      who: (x.who ?? []).map(([role, ref]) => ({ role, ref })),
      because,
      effects: [...(x.effects ?? [])],
      led: [],
      weight: clamp01(x.weight ?? 0.1),
      text,
    };
    if (x.settlement !== undefined) e.settlement = x.settlement;
    if (x.war !== undefined) e.war = x.war;
    if (x.name !== undefined) e.name = x.name;
    for (const c of because) if ('event' in c) this.events[c.event].led.push(e.id);
    this.events.push(e);
    return e;
  }

  // ---- Memory: what befell a realm or a region, to be named as a cause ----

  /** Notes a blow to a region and the realm that holds it. */
  strike(region: number, event: number, how: string, force: number, dwelling?: Dwelling): void {
    const list = this.blows[region];
    list.push({ event, year: this.year, how, force, ...(dwelling ? { dwelling } : {}) });
    if (list.length > 6) list.shift();
    this.heard.push({ region, event, how });
  }

  /** The blows of a region that struck those who live in one way there. */
  blowsOn(region: number, dwelling: Dwelling): readonly Blow[] {
    const all = this.blows[region];
    const others = all.some((b) => b.dwelling && b.dwelling !== dwelling);
    return others ? all.filter((b) => !b.dwelling || b.dwelling === dwelling) : all;
  }

  strikeRealm(realm: LiveRealm, event: number, how: string, force: number): void {
    const same = realm.blows.find((b) => b.event === event);
    if (same) {
      if (force > same.force) [same.how, same.force] = [how, force];
      return;
    }
    realm.blows.push({ event, year: this.year, how, force });
    if (realm.blows.length > 12) realm.blows.shift();
  }

  /**
   * How heavy a number of dead is, for an event's weight: as many as they would be in a world of
   * `WORLD` people. 30,000 dead are one in twelve in the seventh century and one in seventy today.
   */
  toll(dead: number): number {
    let alive = dead;
    for (const p of this.people) alive += p;
    return dead * Math.max(1, WORLD / Math.max(1, alive));
  }

  /** How much of a blow is left to feel. */
  felt(b: Blow): number {
    return b.force * Math.max(0, 1 - (this.year - b.year) / 60);
  }

  /** The heaviest blows still felt, as causes; at most `most`. */
  causesOf(blows: readonly Blow[], most = 3, least = 0.08): Cause[] {
    return blows
      .map((b) => ({ b, f: this.felt(b) }))
      .filter((x) => x.f >= least)
      .sort((x, y) => y.f - x.f || x.b.event - y.b.event)
      .slice(0, most)
      .map((x) => ({ event: x.b.event, how: x.b.how }));
  }

  // ---- Regions ----

  setOwner(region: number, realm: number, event: number): void {
    const old = this.owner[region];
    if (old === realm) return;
    if (old >= 0) {
      const list = this.realms[old].regions;
      list.splice(list.indexOf(region), 1);
    }
    this.owner[region] = realm;
    this.lastOwnerEvent[region] = event;
    if (realm >= 0) {
      const live = this.realms[realm];
      live.regions.push(region);
      if (live.regions.length > live.rec.peakRegions) live.rec.peakRegions = live.regions.length;
    }
    this.ownerLog.add(this.year, region, realm, event);
  }

  setCulture(region: number, culture: number, event: number): void {
    const old = this.culture[region];
    if (old === culture) return;
    if (old >= 0) this.cultures[old].regions--;
    if (culture >= 0) this.cultures[culture].regions++;
    this.culture[region] = culture;
    this.lastCultureEvent[region] = event;
    this.cultureLog.add(this.year, region, culture, event);
  }

  setFaith(region: number, faith: number, event: number): void {
    const old = this.faith[region];
    if (old === faith) return;
    if (old >= 0 && --this.faiths[old].regions === 0) this.faiths[old].emptied = event;
    if (faith >= 0) this.faiths[faith].regions++;
    this.faith[region] = faith;
    this.lastFaithEvent[region] = event;
    this.faithLog.add(this.year, region, faith, event);
  }

  /** How much of what the land could give its people have learned to get from it, 0.5..1. */
  get skill(): number {
    return 0.5 + 0.5 * clamp01(this.year / (0.8 * this.end));
  }

  /** The kind of people most of a region are, or of the culture named; undefined where nobody lives. */
  kindIn(region: number): PeopleKind | undefined {
    const c = this.culture[region];
    return c >= 0 ? this.cultures[c].rec.people : undefined;
  }

  /** What the race of a culture is called where it belongs. */
  raceOf(culture: number): string {
    const { people, base } = this.cultures[culture].rec;
    return raceName(people, base);
  }

  /** The realm whose peoples most of a region are of; null for other peoples and where nobody lives. */
  baseIn(region: number): Base | null {
    const c = this.culture[region];
    return c >= 0 ? this.cultures[c].rec.base : null;
  }

  /** Whether a region lies in another realm's cradle than the one a culture comes from. */
  astray(region: number, culture: number): boolean {
    const land = this.cradle[region] ?? null;
    return land !== null && land !== this.cultures[culture].rec.base;
  }

  /** How most of a region's people live. */
  wayIn(region: number): Way | undefined {
    const kind = this.kindIn(region);
    return kind && wayOf(kind);
  }

  /**
   * What the region can carry this year, for the people who live there, or for a kind that thinks of
   * moving in.
   */
  carries(region: number, way = this.wayIn(region)): number {
    const fields = this.ground.capacity[region] * this.skill * this.harvest[region];
    return (
      (this.under.feeds(region, fields, way) + this.fed[region]) *
      (1 - 0.75 * this.corruption[region]) *
      (1 - 0.6 * this.waste[region]) *
      (1 + this.gives[region])
    );
  }

  /** The share of a region's people who live in this way: those of the most, and the minority. */
  shareOf(region: number, dwelling: Dwelling): number {
    const c = this.culture[region];
    if (c < 0 || this.under.can[dwelling][region] === 0) return 0;
    const m = this.minority[region];
    const less = m >= 0 ? this.minorityShare[region] : 0;
    return (
      (DWELLS[this.cultures[c].rec.people] === dwelling ? 1 - less : 0) +
      (less > 0 && DWELLS[this.cultures[m].rec.people] === dwelling ? less : 0)
    );
  }

  /** The settlements of a region where people live in this way. */
  standingOf(region: number, dwelling: Dwelling): readonly number[] {
    const all = this.standing[region];
    // In most districts all live in one way, and this is asked for every one of them at every step.
    const other = all.some((id) => this.settlements[id].site.dwelling !== dwelling);
    return other ? all.filter((id) => this.settlements[id].site.dwelling === dwelling) : all;
  }

  /** The largest settlement that stands in a region, −1 for none; of those that `fits` holds for. */
  seatOf(region: number, fits?: (s: LiveSettlement) => boolean): number {
    let best = -1;
    for (const s of this.standing[region]) {
      if (fits && !fits(this.settlements[s])) continue;
      if (best < 0 || this.settlements[s].people > this.settlements[best].people) best = s;
    }
    return best;
  }

  /** Where a court of a kind of people would sit in a region: in a home like its own, or else the largest. */
  courtIn(region: number, kind = this.kindIn(region)): number {
    const own = kind ? this.seatOf(region, (s) => s.site.dwelling === DWELLS[kind]) : -1;
    return own >= 0 ? own : this.seatOf(region);
  }

  /** The largest settlement of a region where ships land, −1 for none. */
  portIn(region: number): number {
    return this.seatOf(region, (s) => this.ground.isPort(s.site));
  }

  /** How to speak of a region in a sentence. */
  place(region: number): string {
    const seat = this.seatOf(region);
    return seat >= 0 ? `the country round {settlement/${seat}}` : `{region/${region}}`;
  }

  private readonly news = new Map<string, number>();
  /** Whether something is new: the first of its key in so many years. Notes it if so. */
  isNews(key: string, years: number): boolean {
    const last = this.news.get(key);
    if (last !== undefined && this.year - last < years) return false;
    this.news.set(key, this.year);
    return true;
  }

  // ---- Relations ----

  private static key(a: number, b: number): number {
    return a < b ? a * 32768 + b : b * 32768 + a;
  }

  relation(a: number, b: number): Relation {
    const key = Sim.key(a, b);
    let rel = this.relations.get(key);
    if (!rel) {
      const x = this.realms[a].rec.culture === this.realms[b].rec.culture ? 0.15 : -0.1;
      rel = {
        a: Math.min(a, b),
        b: Math.max(a, b),
        opinion: x,
        truce: -1,
        alliance: -1,
        trade: -1,
        claims: [],
      };
      this.relations.set(key, rel);
    }
    return rel;
  }

  known(a: number, b: number): Relation | undefined {
    return this.relations.get(Sim.key(a, b));
  }

  sour(a: number, b: number, by: number): void {
    const rel = this.relation(a, b);
    rel.opinion = clamp(rel.opinion + by, -1, 1);
  }

  isAlive(realm: number): boolean {
    return realm >= 0 && this.realms[realm].rec.died < 0;
  }

  alive(person: number): boolean {
    return person >= 0 && this.persons[person].rec.died < 0;
  }

  age(person: number): number {
    return this.year - this.persons[person].rec.born;
  }

  // ---- Names ----

  language(culture: number): number {
    return this.cultures[culture].rec.language;
  }

  /** A language that still has speakers, to name in: the culture's own or, once it is gone, a neighbor's. */
  tongue(culture: number): number {
    const own = this.language(culture);
    if (this.names.languages[own].died < 0) return own;
    let best = own;
    let most = -1;
    for (const c of this.cultures)
      if (c.rec.died < 0 && this.names.languages[c.rec.language].died < 0 && c.people > most)
        [best, most] = [c.rec.language, c.people];
    return best;
  }

  /** An English name made of parts. */
  compose(
    entity: string,
    type: NameType,
    culture: number,
    reason: NameReason,
    template: string,
    parts: Parameters<NamingService['compose']>[0]['parts'],
  ): NameId {
    return this.names.compose({
      entity,
      type,
      language: this.tongue(culture),
      year: this.year,
      reason,
      template,
      parts,
    }).id;
  }

  /** Whether an English name is still free; takes it if so. */
  claimText(text: string): boolean {
    if (this.usedNames.has(text)) return false;
    this.usedNames.add(text);
    return true;
  }

  /** Words for a name that is not to sound like others: what those are called by hardly counts. */
  unlike(others: readonly NameId[], words: readonly Licensed[]): Licensed[] {
    const worn = others.flatMap((id) => this.names.names[id].morphemes.map((m) => m.concept));
    return words.map(([c, w]) => [c, worn.reduce((x, y) => (y === c ? x * 0.1 : x), w)]);
  }

  settlementName(id: number): NameId {
    const names = this.settlements[id].rec.names;
    return names[names.length - 1].name;
  }

  realmName(id: number): NameId {
    const names = this.realms[id].rec.names;
    return names[names.length - 1].name;
  }
}

/** Index of a weighted draw, −1 when all weights are 0. */
export function draw(r: Rng, weights: readonly number[]): number {
  let sum = 0;
  for (const w of weights) if (w > 0) sum += w;
  if (sum <= 0) return -1;
  let at = r.nextFloat() * sum;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] <= 0) continue;
    at -= weights[i];
    if (at < 0) return i;
  }
  for (let i = weights.length - 1; i >= 0; i--) if (weights[i] > 0) return i;
  return -1;
}
