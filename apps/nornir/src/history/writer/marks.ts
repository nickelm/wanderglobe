/**
 * What an open world keeps of the history's ruins and mounds (P-079): for each trace that stands
 * above the ground, all the writer needs to put it there, without the record of three millennia.
 * Plain data, for the world database.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { HistoryRecord, ProposedEdit, Trace } from '../record/types';
import type { PlaceKind } from '../snapshot/format';
import { headingTo, offsetBy } from './site';
import { sine } from '../maths';

/** The edits the writer lays as a player comes near. */
export type SiteEdit = Extract<ProposedEdit, { call: 'addRuin' | 'addMound' }>;

export interface Mark {
  /** The trace's id: with the seed, what its dice are thrown from. */
  id: number;
  kind: Trace['kind'];
  name: string;
  /** Where the record has it, a unit direction, good to a cell of the history's map. */
  dir: [number, number, number];
  /** The kind of place it was built at. */
  place: PlaceKind | 'height';
  edit: SiteEdit;
  /** The headings in which the roads of the past left it (rad), the oldest first. */
  roads: number[];
}

export const MARK_TUNING = {
  /** Traces recorded nearer to each other than this (m) are spread round their place, so far (m). */
  same: 300,
  spread: 900,
} as const;

/** What `trace` leaves above the ground, or in words why nothing is laid there. */
export function markOf(record: HistoryRecord, trace: Trace): Mark | string {
  const { edit } = trace;
  if (edit.call !== 'addRuin' && edit.call !== 'addMound')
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
    place: ruin ? record.settlements[trace.settlement].kind : 'height',
    edit,
    roads: ruin ? roadsOf(record, trace) : [],
  };
}

/** Every ruin and mound of the record that the writer lays. */
export function marksOf(record: HistoryRecord): Mark[] {
  const out = record.traces.flatMap((t) => {
    const mark = markOf(record, t);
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
