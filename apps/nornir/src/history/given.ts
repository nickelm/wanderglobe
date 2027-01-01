/**
 * The history's answer to the engine (P-059, D-1141): its plan (`plan.ts`) and its names as the
 * `WorldGiven` the engine builds the world's graph on. The history keeps the reasons; what goes
 * over is what stands today.
 */
import type { StyleName, WorldGiven } from '@nickelm/wanderglobe/contract';
import { settlementPlan } from './plan';
import type { PlannedSettlement, SettlementPlan } from './plan';
import type { Base, HistoryRecord } from './record/types';
import { stockEntity } from './sim/gazetteer';
import type { HistorySnapshot } from './snapshot/format';

/** The engine's style nearest to how a people raises its houses (`buildingOf`, sim/culture.ts). */
const STYLE_OF: readonly (readonly [words: RegExp, style: StyleName])[] = [
  [/flat-roofed/, 'arid'],
  [/stilts/, 'tropical'],
  [/timber|turf|hill|rock|trees|unhewn/, 'nordic'],
  [/tower houses|terraces/, 'mediterranean'],
  [/gabled/, 'western'],
];
export const styleOf = (building: string): StyleName | undefined =>
  STYLE_OF.find(([words]) => words.test(building))?.[1];

/** The engine's houses for a people by its roots, wherever it lives (D-1469, D-1527, D-1530); others build by climate. */
const PACKS: Record<Base, string> = {
  norse: 'norse-longhouses',
  celtic: 'celtic-greens',
  english: 'medieval-north',
};

/** The fewest people over a hall or dwelling that a place is built for (the engine's smallest hamlet). */
const LEAST_ABOVE = 12;
/** Those of a settlement who live under the open sky. */
export const peopleAbove = (s: Pick<PlannedSettlement, 'people' | 'under' | 'above'>): number =>
  s.under ? s.above : s.people;

/** The settlements the engine builds, in the order it is given them, with the whole plan. */
export function settledOf(
  record: HistoryRecord,
  snapshot: Readonly<HistorySnapshot>,
): SettlementPlan {
  const plan = settlementPlan(record, snapshot);
  // Of a hall in the mountain the engine builds what stands over it: the gate village.
  // Of a village whose last people are leaving nothing is built.
  return {
    ...plan,
    settlements: plan.settlements.filter((s) => peopleAbove(s) >= (s.under ? LEAST_ABOVE : 1)),
  };
}

export function worldGiven(
  record: HistoryRecord,
  snapshot: Readonly<HistorySnapshot>,
): Required<WorldGiven> {
  const { settlements, roads } = settledOf(record, snapshot);
  const byEntity = new Map(record.names.map((n) => [n.entity, n.text]));
  const stock = (what: 'hamlet' | 'country', culture: number): string[] => {
    const out: string[] = [];
    for (;;) {
      const name = byEntity.get(stockEntity(what, culture, out.length));
      if (name === undefined) return out;
      out.push(name);
    }
  };
  const featureNames: string[] = [];
  for (const { feature, names } of record.features)
    featureNames[snapshot.features[feature].id] = record.names[names[names.length - 1].name].text;
  return {
    settlements: {
      points: Float64Array.from(settlements.flatMap((s) => s.dir)),
      population: Float32Array.from(settlements, peopleAbove),
      names: settlements.map((s) => s.name),
      culture: Int16Array.from(settlements, (s) => s.culture),
    },
    cultures: record.cultures.map((c) => ({
      style: styleOf(c.building),
      ...(c.base && PACKS[c.base] ? { pack: PACKS[c.base] } : {}),
      names: stock('hamlet', c.id),
      country: stock('country', c.id),
    })),
    links: roads.flatMap((r) => r.legs.map((leg) => Float64Array.from(leg))),
    featureNames,
  };
}
