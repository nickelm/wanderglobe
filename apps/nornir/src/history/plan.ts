/**
 * What the history asks of the world's builder: the settlements that stand at the present, with
 * their people, the roads between them that are still walked, and who lives where (D-1126). The
 * engine gives the history its geography; this is the answer. Plain data, no engine types, so that
 * the engine can take it as it takes the dams its peoples have built (P-059).
 */
import { settlementPeopleAt } from './record/timeline';
import type { HistoryRecord, WorkFate, WorkKind } from './record/types';
import { DWELLS } from './sim/under';
import type { HistorySnapshot, PlaceKind } from './snapshot/format';
import { PLACE_COAST, PLACE_PORT, PLACE_RIVER } from './snapshot/tables';

export interface PlannedSettlement {
  /** The settlement in the record: who founded it, its names, its past. */
  id: number;
  name: string;
  dir: [number, number, number];
  people: number;
  kind: PlaceKind;
  port: boolean;
  river: boolean;
  coast: boolean;
  /** Years since it was founded, however often it stood empty between. */
  age: number;
  /**
   * The people that lives there now, and the one that built it: the look of old and new streets. In a
   * district two peoples share, a hall or a dwelling has the one that lives so, and a village the other.
   */
  culture: number;
  builders: number;
  /** The realm it is the capital of, −1 for none. */
  capitalOf: number;
  /** Whether it lies under the ground, and how: levels, the depth of the lowest (m), and its cave (−1 for none). */
  under: boolean;
  levels: number;
  depth: number;
  cave: number;
  /** Of its people, those who live over it, by the gate or in the yard; 0 for a settlement above ground. */
  above: number;
}

export interface PlannedRoad {
  /** The trace in the record: who laid it, when and why. */
  trace: number;
  /** The settlements it joins, both standing. */
  ends: [number, number];
  /** Waypoints from town to town, xyz interleaved unit directions; the aligner finds the way between. */
  legs: number[][];
  width: number;
}

/** A great work the history says was made or begun: a proposal, which the engine may refuse (D-1142). */
export interface PlannedWork {
  /** The work and its trace in the record. */
  work: number;
  trace: number;
  kind: WorkKind;
  fate: WorkFate;
  /** The snapshot's neck a canal runs through and the site a dam stands on, −1 for none. */
  neck: number;
  dam: number;
  dir: [number, number, number];
  /** Points it runs along, xyz interleaved unit directions; empty for a work at one place. */
  line: number[];
  /** Meters, as in the record's work; `built` is the share of the labor that was done. */
  length: number;
  height: number;
  built: number;
}

export interface SettlementPlan {
  /** The largest first. */
  settlements: PlannedSettlement[];
  roads: PlannedRoad[];
  /** Those the ground still shows, one to a site: a later work at the same site stands for the earlier. */
  works: PlannedWork[];
}

export function settlementPlan(
  record: HistoryRecord,
  snapshot: Readonly<HistorySnapshot>,
): SettlementPlan {
  const { regions, endYear } = record;
  const culture = new Int32Array(regions.capacity.length).fill(-1);
  const log = regions.culture;
  for (let k = 0; k < log.region.length; k++) culture[log.region[k]] = log.value[k];
  /** Who lives in a settlement: those of its region who live as its builders did. */
  const livesIn = (s: HistoryRecord['settlements'][number]): number => {
    const way = DWELLS[record.cultures[s.culture].people];
    const here = [culture[s.region], regions.minority[s.region]];
    return here.find((c) => c >= 0 && DWELLS[record.cultures[c].people] === way) ?? s.culture;
  };
  const seats = new Map(
    record.realms
      .filter((r) => r.died < 0)
      .map((r) => [r.capitals[r.capitals.length - 1].settlement, r.id]),
  );
  /** Places where a work gave ships a landing that is still open. */
  const landings = new Set<number>();
  for (const c of record.regions.changes)
    if (c.what === 'port' && c.place >= 0)
      if (c.open) landings.add(c.place);
      else landings.delete(c.place);
  const settlements = record.settlements
    .filter((s) => s.states[s.states.length - 1].state !== 'ruined')
    .map((s): PlannedSettlement => {
      const flags = snapshot.places.flags[s.place];
      return {
        id: s.id,
        name: record.names[s.names[s.names.length - 1].name].text,
        dir: [...s.dir],
        people: settlementPeopleAt(s, endYear),
        kind: s.kind,
        port: (flags & PLACE_PORT) !== 0 || landings.has(s.place),
        river: (flags & PLACE_RIVER) !== 0,
        coast: (flags & PLACE_COAST) !== 0,
        age: endYear - s.founded,
        culture: livesIn(s),
        builders: s.culture,
        capitalOf: seats.get(s.id) ?? -1,
        under: s.under,
        levels: s.levels,
        depth: s.depth,
        cave: s.cave,
        above: s.above,
      };
    })
    .sort((a, b) => b.people - a.people || a.id - b.id);
  const roads = record.traces.flatMap((t): PlannedRoad[] =>
    t.edit.call === 'addRoad' && t.left < 0 && t.edit.legs.length > 0
      ? [{ trace: t.id, ends: t.edit.ends, legs: t.edit.legs, width: t.edit.width }]
      : [],
  );
  const works = record.works
    .filter((w) => w.trace >= 0)
    .map((w): PlannedWork => ({
      work: w.id,
      trace: w.trace,
      kind: w.kind,
      fate: w.fate,
      neck: w.neck,
      dam: w.dam,
      dir: [...w.dir],
      line: [...w.line],
      length: w.length,
      height: w.height,
      built: Math.min(1, w.done / w.need),
    }));
  return { settlements, roads, works };
}
