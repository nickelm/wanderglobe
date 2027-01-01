/**
 * What an open world keeps of the history's ruins and mounds (P-079): for each trace that stands
 * above the ground, all the writer needs to put it there, without the record of three millennia.
 * Plain data, for the world database.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { Base, HistoryRecord, ProposedEdit, Trace } from '../record/types';
import type { HistorySnapshot, PlaceKind } from '../snapshot/format';
import { BIOMES } from '../snapshot/tables';
import type { BiomeName } from '../snapshot/tables';
import { headingTo, offsetBy } from './site';
import { clamp, lerp, sine } from '../maths';
import { ARMY } from '../sim/estates';
import { BURNED } from '../sim/peoples';

/** The engine's kit has these two (`SiteTree`). */
export type DeadTree = 'oak-dead' | 'fir-dead';

/** The edits the writer lays as a player comes near. */
export type SiteEdit = Extract<ProposedEdit, { call: 'addRuin' | 'addMound' | 'addVilla' }>;

export interface Mark {
  /** The trace's id: with the seed, what its dice are thrown from. */
  id: number;
  kind: Trace['kind'];
  name: string;
  /** Where the record has it, a unit direction, good to a cell of the history's map. */
  dir: [number, number, number];
  /** The kind of place it was built at. */
  place: PlaceKind | 'height' | 'any';
  edit: SiteEdit;
  /** The headings in which the roads of the past left it (rad), the oldest first. */
  roads: number[];
  /** How long it has lain there (years). */
  years: number;
  /** What its people came from, which shows in how they buried their dead. */
  base: Base | null;
  /** The dead trees of the land round it, null where hardly any grow. */
  tree: DeadTree | null;
  look: MarkLook;
}

/** What its stones are, and what the years and a fire have done to them (`SiteLook` of the engine). */
export interface MarkLook {
  /** The stone's color, `#rrggbb`. */
  color: string;
  /** How much moss there is on them, and how much soot, 0 to 1. */
  moss: number;
  soot: number;
  /** How far the dust and earth of the land around have settled on them, 0 to 1. */
  dust: number;
}

export const MARK_TUNING = {
  /** Traces recorded nearer to each other than this (m) are spread round their place, so far (m). */
  same: 300,
  spread: 900,
  /** The colors of the stones its people built in; others are gray. */
  colors: {
    granite: '#928E89',
    gneiss: '#8A8078',
    shale: '#66666A',
    sandstone: '#B4895C',
    limestone: '#C2B89F',
    dolomite: '#B9AE98',
    basalt: '#55534F',
  } as Record<string, string>,
  gray: '#8C857A',
  /** Moss by the state of the ruin where the land is damp enough, and from which moisture to which it comes. */
  moss: { standing: 0.35, weathered: 0.6, broken: 0.8, overgrown: 1, buried: 0.9 },
  damp: [0.22, 0.6],
  /**
   * The land round a ruin goes wild: nothing but the ruin before the first of these years, and from
   * the second on so many times its radius, and so much more than it at least (m).
   */
  wild: { from: 50, to: 300, times: 3.5, least: 300 },
  /** Dust in damp land and in dry, and what share of it lies there from the first year; all of it after so many. */
  dust: { damp: 0.4, dry: 1, first: 0.45, years: 1200 },
  /** What is left of a fire's soot after so many years. */
  soot: { years: 2000, least: 0.55 },
} as const;

/** What `trace` leaves above the ground, or in words why nothing is laid there; without its `land` it is damp. */
export function markOf(
  record: HistoryRecord,
  trace: Trace,
  land?: Pick<HistorySnapshot, 'regions'>,
): Mark | string {
  const { edit } = trace;
  if (edit.call !== 'addRuin' && edit.call !== 'addMound' && edit.call !== 'addVilla')
    return `the writer has no hand for ${edit.call} yet`;
  // Great works stay in the simulation until the engine has accepted them (D-1142).
  if (record.works.some((w) => w.trace === trace.id))
    return 'the writer has no hand for a great mound yet';
  const ruin = edit.call === 'addRuin';
  return {
    id: trace.id,
    kind: trace.kind,
    name: record.names[trace.name].text,
    dir: trace.dir,
    place: ruin
      ? record.settlements[trace.settlement].kind
      : edit.call === 'addVilla'
        ? 'any'
        : 'height',
    edit,
    roads: ruin ? roadsOf(record, trace) : [],
    years: trace.age,
    base: ruin ? record.cultures[record.settlements[trace.settlement].culture].base : null,
    tree: land ? treeOf(land, trace.region) : 'oak-dead',
    look: lookOf(record, trace, land?.regions.moisture[trace.region] ?? MARK_TUNING.damp[1]),
  };
}

/** Land where hardly a tree grows, so that none has died there either. */
const BARE: readonly BiomeName[] = [
  ...(['ice sheet', 'tundra', 'cold desert', 'hot desert', 'rocky desert'] as const),
  ...(['red rock desert', 'fog desert', 'mangrove'] as const),
];
const FIRS: readonly BiomeName[] = ['taiga', 'alpine meadow'];

/** Which tree stands dead in a district. */
export function treeOf(
  { regions }: Pick<HistorySnapshot, 'regions'>,
  region: number,
): DeadTree | null {
  const biome = BIOMES[regions.biome[region]];
  if (BARE.includes(biome)) return null;
  return FIRS.includes(biome) || regions.temperature[region] < 4 ? 'fir-dead' : 'oak-dead';
}

/** The color of a stone by its name; gray for those without one of their own. */
export const colorOf = (stone: string): string => MARK_TUNING.colors[stone] ?? MARK_TUNING.gray;

/** How well moss grows in land of a moisture, 0 to 1. */
export function dampOf(moisture: number): number {
  const [from, to] = MARK_TUNING.damp;
  return clamp((moisture - from) / (to - from), 0, 1);
}

/** How far the land round a ruin of `radius` m has gone wild `years` after it was left (m); its last third fades. */
export function wildOf(radius: number, years: number): { reach: number; fade: number } {
  const W = MARK_TUNING.wild;
  const most = Math.max(W.times * radius, radius + W.least);
  const reach = lerp(radius, most, clamp((years - W.from) / (W.to - W.from), 0, 1));
  return { reach, fade: reach / 3 };
}

/** How much dust lies on stones left `age` years ago in land as damp as `dampOf` has it. */
export function dustOf(age: number, damp: number): number {
  const D = MARK_TUNING.dust;
  return lerp(D.dry, D.damp, damp) * lerp(D.first, 1, clamp(age / D.years, 0, 1));
}

/** What `trace`'s stones look like today, `damp` being the moisture of the land there (0 to 1). */
export function lookOf(record: HistoryRecord, trace: Trace, damp: number): MarkLook {
  const T = MARK_TUNING;
  return {
    color: colorOf(trace.stone),
    moss: T.moss[trace.state] * dampOf(damp),
    soot: burned(record, trace) ? lerp(1, T.soot.least, clamp(trace.age / T.soot.years, 0, 1)) : 0,
    dust: dustOf(trace.age, dampOf(damp)),
  };
}

/** Whether a town ended in fire: it burned down, an enemy sacked it, or its hall fell. */
function burned(record: HistoryRecord, { edit, cause }: Trace): boolean {
  if (cause < 0) return false;
  const end = record.events[cause];
  if (edit.call === 'addVilla') return end.because.some((b) => 'how' in b && b.how === ARMY);
  if (edit.call !== 'addRuin') return false;
  return (
    end.kind === 'settlement-sacked' ||
    end.kind === 'hall-falls' ||
    end.because.some((b) => ('fact' in b ? b.fact : b.how) === BURNED)
  );
}

/** Every ruin and mound of the record that the writer lays. */
export function marksOf(record: HistoryRecord, land: Pick<HistorySnapshot, 'regions'>): Mark[] {
  const out = record.traces.flatMap((t) => {
    const mark = markOf(record, t, land);
    return typeof mark === 'string' ? [] : [mark];
  });
  return out;
}

/**
 * Where each mark is looked for: its recorded place, but round it where several were recorded at
 * one, in the order of their ids. A mark takes only ground nearer to its own seat than to any
 * other's, so no two overlap and none has to be laid before another.
 */
export function seatsOf(marks: readonly Mark[], radius: number): Vec3d[] {
  const T = MARK_TUNING;
  const at = marks.map((m) => new Vec3d(...m.dir));
  const near = (i: number, j: number): boolean =>
    at[i].clone().sub(at[j]).length() * radius < T.same;
  const order = marks.map((_, i) => i).sort((a, b) => marks[a].id - marks[b].id);
  const seats = at.map((d) => d.clone());
  const done = new Set<number>();
  for (const i of order) {
    if (done.has(i)) continue;
    const group = order.filter((j) => !done.has(j) && (j === i || near(i, j)));
    for (const j of group) done.add(j);
    if (group.length < 2) continue;
    group.forEach((j, k) => {
      const a = (2 * Math.PI * k) / group.length;
      seats[j] = offsetBy(at[i], T.spread * sine(a), T.spread * sine(a + Math.PI / 2), radius);
    });
  }
  return seats;
}

/** The headings in which the roads of the past left a place, the oldest first. */
function roadsOf(record: HistoryRecord, place: Trace): number[] {
  const here = new Vec3d(...place.dir);
  // The record's directions are of 32-bit precision: a place is itself to within a few meters.
  const isHere = (d: Vec3d): boolean => d.sub(here).lengthSq() < 1e-10;
  const out: number[] = [];
  for (const { edit } of record.traces) {
    if (edit.call !== 'addRoad') continue;
    for (const way of [...edit.kept, ...edit.legs]) {
      const point = (k: number): Vec3d => new Vec3d(way[3 * k], way[3 * k + 1], way[3 * k + 2]);
      const last = way.length / 3 - 1;
      if (isHere(point(0))) out.push(headingTo(here, point(1)));
      else if (isHere(point(last))) out.push(headingTo(here, point(last - 1)));
    }
  }
  return out;
}
