/**
 * What the director needs of the history to lay the levels over the land (P-089): each realm's homeland,
 * its capital and the villages a hero of it could begin in, and where the shards lie. And what it needs to
 * say who camps where: which race lives in a place, and which tribes no realm rules (D-1015). Settlements are
 * named by their place in `WorldGiven`, which the world's graph keeps (`SettlementList.given`).
 */
import { settledOf } from './given';
import { PEOPLES } from './record/types';
import type { Base, HistoryRecord, PeopleKind } from './record/types';
import type { HistorySnapshot } from './snapshot/format';

export type Triple = [number, number, number];

export interface HomeStart {
  /** Index into the given settlements. */
  given: number;
  dir: Triple;
  /** The history's own judgment, 0 to 1. */
  score: number;
}

export interface Home {
  /** The faction in the record. */
  faction: number;
  base: Base;
  name: string;
  /** Index into the given settlements, −1 where no town of theirs stands. */
  capital: number;
  /** The best first. */
  starts: HomeStart[];
}

/** People no realm rules, in lands of their own. */
export interface FreeTribe {
  name: string;
  kind: PeopleKind;
  /** Whether a realm beside them calls them friends: they rob nobody then. */
  friendly: boolean;
}

export interface Homes {
  homes: Home[];
  /** Cells per face edge of the grid `land`, `folk` and `free` lie on (`CubeGrid`). */
  n: number;
  /** By cell: whose homeland it is, an index into `homes`, `NO_HOME` where nobody's or the sea. */
  land: Uint8Array;
  /** By cell: the race most of whose people live there, an index into `PEOPLES`, `NO_HOME` where nobody does. */
  folk: Uint8Array;
  tribes: FreeTribe[];
  /** By cell: the tribe whose land it is, an index into `tribes`, `NO_HOME` elsewhere. */
  free: Uint8Array;
  /** Where the shards lie. */
  shards: Triple[];
}

export const NO_HOME = 255;

export function homesOf(record: HistoryRecord, snapshot: Readonly<HistorySnapshot>): Homes {
  const { regions, grid } = snapshot;
  const given = new Map(settledOf(record, snapshot).settlements.map((s, i) => [s.id, i]));
  const homes: Home[] = [];
  const whose = new Uint8Array(regions.count).fill(NO_HOME);
  for (const f of record.factions) {
    if (f.base === null) continue;
    for (const r of f.regions) whose[r] = homes.length;
    homes.push({
      faction: f.id,
      base: f.base,
      name: record.names[f.name].text,
      capital: given.get(f.capital) ?? -1,
      starts: f.starts.flatMap((s) => {
        const at = given.get(s.settlement);
        return at === undefined
          ? []
          : [{ given: at, dir: record.settlements[s.settlement].dir, score: s.score }];
      }),
    });
  }
  // The last change of each region's culture is today's.
  const folk = new Uint8Array(regions.count).fill(NO_HOME);
  const { region, value } = record.regions.culture;
  for (let i = 0; i < region.length; i++)
    folk[region[i]] = value[i] < 0 ? NO_HOME : PEOPLES.indexOf(record.cultures[value[i]].people);
  const free = new Uint8Array(regions.count).fill(NO_HOME);
  const tribes = record.tribes.map((t, i): FreeTribe => {
    for (const r of t.regions) free[r] = i;
    return {
      name: record.names[t.name].text,
      kind: t.kind,
      friendly: t.stances.some((s) => s.stance === 'friendly'),
    };
  });
  const byCell = (of: Uint8Array): Uint8Array =>
    Uint8Array.from(grid.region, (r) => (r < 0 ? NO_HOME : of[r]));
  return {
    homes,
    n: grid.n,
    folk: byCell(folk),
    tribes,
    free: byCell(free),
    land: byCell(whose),
    shards: record.shards.map(({ region: r }) => [
      regions.dir[3 * r],
      regions.dir[3 * r + 1],
      regions.dir[3 * r + 2],
    ]),
  };
}
